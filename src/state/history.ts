import type { ClipboardEntry } from "../types";
import { hashText } from "./hash";

export const MAX_HISTORY = 10;
export const CLIPBOARD_POLL_INTERVAL_MS = 200;
export const PROGRAM_COPY_SUPPRESS_MS = 1500;

export interface HistoryStoreOptions {
  maxHistory?: number;
  suppressMs?: number;
  now?: () => number;
}

/**
 * Bounded clipboard history with deduplication and program-copy feedback suppression.
 * Mirrors `AppState` from `manwithshit/clipboard-cleaner`.
 */
export class HistoryStore {
  private readonly maxHistory: number;
  private readonly suppressMs: number;
  private readonly now: () => number;
  private items: ClipboardEntry[] = [];
  private programCopyTime = -Infinity;
  private programCopyHash: string | null = null;

  constructor(options: HistoryStoreOptions = {}) {
    this.maxHistory = options.maxHistory ?? MAX_HISTORY;
    this.suppressMs = options.suppressMs ?? PROGRAM_COPY_SUPPRESS_MS;
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Add a new entry at index 0. Returns `false` if duplicate of any entry
   * currently in the bounded history window (matching rawHash or cleanedHash).
   */
  addItem(item: ClipboardEntry): boolean {
    for (const existing of this.items) {
      if (existing.rawHash === item.rawHash) return false;
      if (existing.cleanedHash === item.cleanedHash) return false;
    }

    this.items = [item, ...this.items].slice(0, this.maxHistory);
    return true;
  }

  snapshot(): ClipboardEntry[] {
    return [...this.items];
  }

  getItem(index: number): ClipboardEntry | null {
    if (index < 0 || index >= this.items.length) return null;
    return this.items[index];
  }

  removeAt(index: number): boolean {
    if (index < 0 || index >= this.items.length) return false;
    this.items = [
      ...this.items.slice(0, index),
      ...this.items.slice(index + 1),
    ];
    return true;
  }

  clear(): void {
    this.items = [];
  }

  markProgramCopy(text?: string): void {
    this.programCopyTime = this.now();
    this.programCopyHash = text !== undefined ? hashText(text) : null;
  }

  isProgramCopy(text?: string): boolean {
    const elapsed = this.now() - this.programCopyTime;
    if (elapsed >= this.suppressMs || elapsed < 0) {
      return false;
    }
    if (this.programCopyHash === null || text === undefined) {
      return true;
    }
    return hashText(text) === this.programCopyHash;
  }

  get length(): number {
    return this.items.length;
  }
}
