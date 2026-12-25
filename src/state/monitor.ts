import { clean, detectArtifacts } from "../cleaner";
import type { CleanOptions, ClipboardEntry } from "../types";
import { hashText } from "./hash";
import { CLIPBOARD_POLL_INTERVAL_MS, HistoryStore } from "./history";

export interface ClipboardAdapter {
  readText(): Promise<string>;
  writeText(text: string): Promise<unknown>;
}

export interface CaptureResult {
  status:
    | "empty"
    | "unchanged"
    | "suppressed"
    | "no_artifacts"
    | "empty_cleaned"
    | "duplicate"
    | "captured";
  entry?: ClipboardEntry;
}

export interface MonitorOptions {
  adapter: ClipboardAdapter;
  store?: HistoryStore;
  pollIntervalMs?: number;
  now?: () => number;
  getCleanOptions?: () => CleanOptions;
  onCapture?: (entry: ClipboardEntry) => void;
  onError?: (error: unknown) => void;
}

/**
 * Cross-platform clipboard polling controller with baseline capture,
 * ghost-capture filtering, feedback-loop suppression, and manual cleaning.
 */
export class ClipboardMonitor {
  readonly store: HistoryStore;
  private readonly adapter: ClipboardAdapter;
  private readonly pollIntervalMs: number;
  private readonly now: () => number;
  private readonly getCleanOptions: () => CleanOptions;
  private readonly onCapture?: (entry: ClipboardEntry) => void;
  private readonly onError?: (error: unknown) => void;

  private lastContent = "";
  private initialized = false;
  private baselinePromise: Promise<void> | null = null;
  private running = false;
  private runToken = 0;
  private inFlight = false;
  private timer: number | undefined;
  private seq = 0;

  constructor(options: MonitorOptions) {
    this.adapter = options.adapter;
    this.now = options.now ?? (() => Date.now());
    this.store = options.store ?? new HistoryStore({ now: this.now });
    this.pollIntervalMs = options.pollIntervalMs ?? CLIPBOARD_POLL_INTERVAL_MS;
    this.getCleanOptions = options.getCleanOptions ?? (() => ({ imInline: true }));
    this.onCapture = options.onCapture;
    this.onError = options.onError;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Initialize baseline clipboard text without capturing pre-existing content,
   * matching Python `ClipboardMonitor._poll_loop` startup semantics.
   */
  async initBaseline(): Promise<void> {
    if (this.initialized) return;
    if (this.baselinePromise) {
      await this.baselinePromise;
      return;
    }
    this.baselinePromise = (async () => {
      try {
        this.lastContent = (await this.adapter.readText()) ?? "";
      } catch {
        this.lastContent = "";
      } finally {
        this.initialized = true;
        this.baselinePromise = null;
      }
    })();
    await this.baselinePromise;
  }

  async start(): Promise<void> {
    if (this.running) return;
    const token = ++this.runToken;
    this.running = true;
    await this.initBaseline();
    if (!this.running || token !== this.runToken) return;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.timer = setInterval(() => {
      void this.pollOnce(token);
    }, this.pollIntervalMs);
  }

  stop(): void {
    this.running = false;
    this.runToken++;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /**
   * Perform a single poll cycle. Safe against concurrent overlaps and
   * stale resolutions after `stop()` / restart.
   */
  async pollOnce(expectedToken?: number): Promise<CaptureResult> {
    const token = expectedToken ?? this.runToken;
    if (expectedToken !== undefined && (!this.running || expectedToken !== this.runToken)) {
      return { status: "unchanged" };
    }
    if (this.inFlight) return { status: "unchanged" };
    this.inFlight = true;
    try {
      if (!this.initialized) {
        await this.initBaseline();
        return { status: "unchanged" };
      }

      let current = "";
      try {
        current = (await this.adapter.readText()) ?? "";
      } catch (err) {
        if (token !== this.runToken || (expectedToken !== undefined && !this.running)) {
          return { status: "unchanged" };
        }
        this.onError?.(err);
        return { status: "empty" };
      }

      // Discard stale in-flight poll if monitor was stopped or restarted while awaiting readText
      if (token !== this.runToken || (expectedToken !== undefined && !this.running)) {
        return { status: "unchanged" };
      }

      if (!current) {
        return { status: "empty" };
      }
      if (current === this.lastContent) {
        return { status: "unchanged" };
      }

      this.lastContent = current;

      if (this.store.isProgramCopy(current)) {
        return { status: "suppressed" };
      }

      return this.ingest(current, "auto", false);
    } finally {
      this.inFlight = false;
    }
  }

  /**
   * Explicitly capture/clean text (e.g. from scratchpad or "Clean Current Clipboard").
   * When `bypassArtifactFilter` is true, cleans even plain text without terminal artifacts.
   */
  ingest(
    raw: string,
    source: "auto" | "manual",
    bypassArtifactFilter: boolean,
  ): CaptureResult {
    const artifacts = detectArtifacts(raw);
    if (!bypassArtifactFilter && artifacts.length === 0) {
      return { status: "no_artifacts" };
    }

    const cleaned = clean(raw, this.getCleanOptions());
    if (!cleaned) {
      return { status: "empty_cleaned" };
    }

    const entry: ClipboardEntry = {
      id: `entry-${this.now()}-${++this.seq}`,
      raw,
      cleaned,
      rawHash: hashText(raw),
      cleanedHash: hashText(cleaned),
      createdAt: this.now(),
      artifacts,
      source,
    };

    if (!this.store.addItem(entry)) {
      return { status: "duplicate" };
    }

    this.onCapture?.(entry);
    return { status: "captured", entry };
  }

  /**
   * Copy text to system clipboard while marking program-copy suppression
   * so our own write never bounces back into history.
   */
  async copyClean(text: string): Promise<void> {
    this.store.markProgramCopy(text);
    this.lastContent = text;
    await this.adapter.writeText(text);
  }

  /**
   * Read whatever is on the system clipboard right now and clean it immediately,
   * bypassing the ghost-capture filter (useful for explicit "Clean Now" action).
   */
  async captureCurrentNow(): Promise<CaptureResult> {
    let current = "";
    try {
      current = (await this.adapter.readText()) ?? "";
    } catch (err) {
      this.onError?.(err);
      return { status: "empty" };
    }
    if (!current.trim()) return { status: "empty" };
    this.lastContent = current;
    return this.ingest(current, "manual", true);
  }
}
