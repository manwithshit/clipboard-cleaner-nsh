/**
 * HistoryStore & ClipboardMonitor unit tests.
 * Covers bounded history, deduplication, feedback-loop suppression,
 * ghost-capture filtering, error resilience, and manual capture.
 */

import { describe, expect, test } from "nsh/test";
import { clean } from "../src/cleaner";
import {
  ClipboardMonitor,
  HistoryStore,
  MAX_HISTORY,
  hashText,
  type ClipboardAdapter,
} from "../src/state";
import type { ClipboardEntry } from "../src/types";

let seq = 0;
function makeEntry(raw: string, now = 1000): ClipboardEntry {
  const cleaned = clean(raw);
  return {
    id: `test-${++seq}`,
    raw,
    cleaned,
    rawHash: hashText(raw),
    cleanedHash: hashText(cleaned),
    createdAt: now,
    artifacts: [],
    source: "auto",
  };
}

describe("HistoryStore (parity with AppState)", () => {
  test("TC-CLIP-001: adds new entry at index 0", () => {
    const store = new HistoryStore();
    const item = makeEntry("  hello world");
    expect(store.addItem(item)).toBe(true);
    expect(store.length).toBe(1);
    expect(store.getItem(0)?.raw).toBe("  hello world");
  });

  test("TC-CLIP-002: rejects duplicate raw content", () => {
    const store = new HistoryStore();
    expect(store.addItem(makeEntry("  hello world"))).toBe(true);
    expect(store.addItem(makeEntry("  hello world"))).toBe(false);
    expect(store.length).toBe(1);
  });

  test("TC-CLIP-003: rejects duplicate cleaned content even when raw differs", () => {
    const store = new HistoryStore();
    expect(store.addItem(makeEntry("  hello\n  world"))).toBe(true);
    expect(store.addItem(makeEntry("    hello  \n    world  "))).toBe(false);
    expect(store.length).toBe(1);
  });

  test("TC-CLIP-004: program-copy suppression window & exact text matching", () => {
    let clock = 10_000;
    const store = new HistoryStore({ now: () => clock });
    store.markProgramCopy("copied text");

    expect(store.isProgramCopy("copied text")).toBe(true);
    expect(store.isProgramCopy("other text")).toBe(false);

    clock += 1499;
    expect(store.isProgramCopy("copied text")).toBe(true);

    clock += 1;
    expect(store.isProgramCopy("copied text")).toBe(false);
  });

  test("TC-CLIP-005: caps history at MAX_HISTORY (10) newest-first", () => {
    const store = new HistoryStore();
    for (let i = 0; i < 15; i++) {
      store.addItem(makeEntry(`  content ${i}`));
    }
    expect(store.length).toBe(MAX_HISTORY);
    expect(store.getItem(0)?.raw).toBe("  content 14");
    expect(store.getItem(9)?.raw).toBe("  content 5");
    expect(store.getItem(-1)).toBeNull();
    expect(store.getItem(10)).toBeNull();
  });

  test("dedup window is bounded by active history; evicted items can re-enter", () => {
    const store = new HistoryStore();
    for (let i = 0; i < 10; i++) {
      expect(store.addItem(makeEntry(`  content ${i}`))).toBe(true);
    }
    expect(store.addItem(makeEntry("  content 0"))).toBe(false);
    expect(store.addItem(makeEntry("  content 9"))).toBe(false);

    for (let i = 10; i < 15; i++) {
      expect(store.addItem(makeEntry(`  content ${i}`))).toBe(true);
    }
    // content 0 was evicted and can now be captured again
    expect(store.addItem(makeEntry("  content 0"))).toBe(true);
  });

  test("clear resets dedup window and snapshot returns defensive copy", () => {
    const store = new HistoryStore();
    store.addItem(makeEntry("  first"));
    store.addItem(makeEntry("  second"));

    const snap = store.snapshot();
    expect(snap.map((x) => x.raw)).toEqual(["  second", "  first"]);
    snap.pop();
    expect(store.length).toBe(2);

    store.clear();
    expect(store.length).toBe(0);
    expect(store.addItem(makeEntry("  first"))).toBe(true);
  });

  test("removeAt removes exact slot and shifts subsequent slots", () => {
    const store = new HistoryStore();
    store.addItem(makeEntry("  a"));
    store.addItem(makeEntry("  b"));
    store.addItem(makeEntry("  c"));
    expect(store.removeAt(1)).toBe(true);
    expect(store.snapshot().map((x) => x.cleaned)).toEqual(["c", "a"]);
    expect(store.removeAt(99)).toBe(false);
  });
});

describe("ClipboardMonitor polling & suppression", () => {
  function createFakeClipboard(initial = "") {
    let text = initial;
    let shouldFailRead = false;
    const writes: string[] = [];

    const adapter: ClipboardAdapter = {
      async readText() {
        if (shouldFailRead) throw new Error("clipboard busy");
        return text;
      },
      async writeText(next: string) {
        text = next;
        writes.push(next);
        return "written";
      },
    };

    return {
      adapter,
      setText(next: string) {
        text = next;
      },
      setFailRead(fail: boolean) {
        shouldFailRead = fail;
      },
      writes,
    };
  }

  test("initBaseline ignores pre-existing clipboard text on launch", async () => {
    const fake = createFakeClipboard("  pre-existing terminal text");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter });
    await monitor.initBaseline();

    const res = await monitor.pollOnce();
    expect(res.status).toBe("unchanged");
    expect(monitor.store.length).toBe(0);
  });

  test("captures terminal text, filters clean text, and suppresses own copy", async () => {
    let clock = 5000;
    const fake = createFakeClipboard("");
    const monitor = new ClipboardMonitor({
      adapter: fake.adapter,
      now: () => clock,
    });
    await monitor.initBaseline();

    // Clean single-line text -> ghost-capture filtered
    fake.setText("just a normal search query");
    expect((await monitor.pollOnce()).status).toBe("no_artifacts");
    expect(monitor.store.length).toBe(0);

    // Claude Code 2-space indented wrapped text -> captured
    fake.setText("  使用 `git commit`\n  提交 **变更**");
    const cap = await monitor.pollOnce();
    expect(cap.status).toBe("captured");
    expect(cap.entry?.cleaned).toBe("使用 「git commit」提交 【变更】");

    // Copy cleaned result back -> suppressed (no bounce loop)
    await monitor.copyClean(cap.entry!.cleaned);
    expect(fake.writes[0]).toBe("使用 「git commit」提交 【变更】");

    // Even if clipboard still has cleaned text or another poll sees it
    expect((await monitor.pollOnce()).status).toBe("unchanged");

    // If user explicitly copies a different terminal text during window, still captured
    fake.setText("| 引用一\n| 引用二");
    const cap2 = await monitor.pollOnce();
    expect(cap2.status).toBe("captured");
    expect(cap2.entry?.cleaned).toBe("〔引〕引用一引用二");
    expect(monitor.store.length).toBe(2);
  });

  test("captureCurrentNow bypasses ghost filter for explicit user action", async () => {
    const fake = createFakeClipboard("plain **bold** single line");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter });
    await monitor.initBaseline();

    const res = await monitor.captureCurrentNow();
    expect(res.status).toBe("captured");
    expect(res.entry?.cleaned).toBe("plain 【bold】 single line");
    expect(res.entry?.source).toBe("manual");
  });

  test("survives transient clipboard read errors without crashing", async () => {
    const fake = createFakeClipboard("");
    const errors: unknown[] = [];
    const monitor = new ClipboardMonitor({
      adapter: fake.adapter,
      onError: (e) => errors.push(e),
    });
    await monitor.initBaseline();

    fake.setFailRead(true);
    expect((await monitor.pollOnce()).status).toBe("empty");
    expect(errors.length).toBe(1);

    fake.setFailRead(false);
    fake.setText("  recovered text");
    expect((await monitor.pollOnce()).status).toBe("captured");
  });

  test("hashText produces deterministic SHA-256 hex digest", () => {
    const h1 = hashText("hello");
    const h2 = hashText("hello");
    const h3 = hashText("world");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
  });
});
