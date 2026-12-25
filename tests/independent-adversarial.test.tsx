/**
 * Independent adversarial & boundary test suite authored separately from
 * DeepSeek-V4.1 flash's cross-test suite for parallel double-checking.
 */

import { describe, expect, open, test } from "nsh/test";
import { clean, detectArtifacts, hasFormatArtifacts } from "../src/cleaner";
import { ClipboardMonitor, HistoryStore, hashText } from "../src/state";
import {
  artifactLabel,
  countLines,
  formatRelativeTime,
  formatStats,
  multiLinePreview,
  singleLinePreview,
} from "../src/ui/format";

describe("Independent adversarial cleaning edge cases", () => {
  test("identifiers with underscores are never mangled as italics", () => {
    expect(clean("调用 `my_func_name` 和 foo_bar_baz 变量")).toBe(
      "调用 「my_func_name」 和 foo_bar_baz 变量",
    );
    expect(clean("snake_case_identifier_here and _real italic_")).toBe(
      "snake_case_identifier_here and real italic",
    );
  });

  test("CRLF trailing spaces match Python exact split('\\n') artifact detection parity", () => {
    // Subtle cross-platform case: Windows CRLF with trailing spaces before \r\n.
    // Both Python pipeline.py and TS pipeline.ts split on '\n', leaving '\r' at line end,
    // so trailing double spaces before \r\n return false (verified 1:1 parity).
    const crlfTrailing = "hello  \r\nworld";
    expect(hasFormatArtifacts(crlfTrailing)).toBe(false);
    expect(detectArtifacts(crlfTrailing)).toEqual([]);
  });

  test("pure border or pure frontmatter cleans to empty string", () => {
    expect(clean("┌──────────┐\n└──────────┘")).toBe("");
    expect(clean("---\ntitle: only-meta\nauthor: test\n---")).toBe("");
  });

  test("deep nested quotes (level 10+) render multi-digit superscripts", () => {
    const tenQuotes = "> ".repeat(10) + "deep text";
    expect(clean(tenQuotes)).toBe("〔引¹⁰〕deep text");
  });

  test("quote level switching keeps separate lines per level", () => {
    const raw = "> level1 a\n> level1 b\n> > level2 a\n> > level2 b\n> level1 c";
    const out = clean(raw);
    expect(out).toBe("〔引〕level1 a level1 b\n〔引²〕level2 a level2 b\n〔引〕level1 c");
  });

  test("markdown table with <br> and empty header cell", () => {
    const raw =
      "|  | 描述 |\n" +
      "|:---|---:|\n" +
      "| 项A | 第一行<br>第二行<br/>第三行 |";
    expect(clean(raw)).toBe("1. 列1：项A\n   描述：第一行；第二行；第三行");
  });

  test("YAML frontmatter containing URL colons and quoted keys is stripped", () => {
    const raw =
      '---\n"title": "Demo"\nurl: https://example.com/a:b\n---\nActual body';
    expect(clean(raw)).toBe("Actual body");
  });

  test("emoji and surrogate pairs survive cleaning and SHA-256 hashing cleanly", () => {
    const raw = "  🚀 启动测试\n  包含表情 👨‍👩‍👧‍👦 和中文续行";
    const cleaned = clean(raw);
    expect(cleaned).toBe("🚀 启动测试包含表情 👨‍👩‍👧‍👦 和中文续行");
    expect(hashText(cleaned)).toHaveLength(64);
    expect(hashText("😀")).not.toBe(hashText("🚀"));
  });

  test("large 600-line mixed terminal output cleans deterministically", () => {
    const blocks: string[] = [];
    for (let i = 0; i < 150; i++) {
      blocks.push(`  ## Section ${i}\n\n  Paragraph line A for item ${i}\n  wrapped continuation ${i}.\n`);
    }
    const raw = blocks.join("\n");
    const result = clean(raw);
    expect(result).toContain("【Section 0】");
    expect(result).toContain("【Section 149】");
    expect(result).toContain("Paragraph line A for item 149 wrapped continuation 149.");
  });

  test("detectArtifacts distinguishes 1-space vs 2-space indent and 2-line vs 3-line CJK", () => {
    expect(hasFormatArtifacts(" single space")).toBe(false);
    expect(hasFormatArtifacts("  two spaces")).toBe(true);
    expect(hasFormatArtifacts("第一行中文\n第二行中文")).toBe(false);
    expect(hasFormatArtifacts("第一行中文\n第二行中文\n第三行中文")).toBe(true);
    expect(detectArtifacts("a \nb")).toEqual([]);
    expect(detectArtifacts("a  \nb")).toContain("trailing_whitespace");
    expect(detectArtifacts("a\t\nb")).toContain("trailing_whitespace");
  });
});

describe("Independent ClipboardMonitor & HistoryStore race/edge checks", () => {
  test("concurrent pollOnce calls are serialized by inFlight guard", async () => {
    let readCalls = 0;
    let releaseRead: (() => void) | null = null;

    const adapter = {
      readText() {
        readCalls++;
        if (readCalls === 1) return Promise.resolve("");
        return new Promise<string>((resolve) => {
          releaseRead = () => resolve("  captured once");
        });
      },
      async writeText() {
        return "written";
      },
    };

    const monitor = new ClipboardMonitor({ adapter });
    await monitor.initBaseline();

    const p1 = monitor.pollOnce();
    const p2 = monitor.pollOnce(); // should immediately return unchanged without calling readText
    expect(await p2).toEqual({ status: "unchanged" });
    expect(readCalls).toBe(2);

    releaseRead!();
    const r1 = await p1;
    expect(r1.status).toBe("captured");
    expect(monitor.store.length).toBe(1);
  });

  test("ingest returns empty_cleaned for pure border or pure frontmatter", () => {
    const adapter = {
      async readText() {
        return "";
      },
      async writeText() {
        return "written";
      },
    };
    const monitor = new ClipboardMonitor({ adapter });
    expect(monitor.ingest("┌──────┐\n└──────┘", "auto", false).status).toBe(
      "empty_cleaned",
    );
    expect(
      monitor.ingest("---\ntitle: x\n---", "manual", true).status,
    ).toBe("empty_cleaned");
  });

  test("HistoryStore handles negative clock delta safely", () => {
    let clock = 5000;
    const store = new HistoryStore({ now: () => clock });
    store.markProgramCopy("abc");
    clock = 4000; // clock moved backwards
    expect(store.isProgramCopy("abc")).toBe(false);
  });

  test("UI formatting helpers behave cleanly across edge inputs", () => {
    expect(singleLinePreview("  a\n\nb   c  ", 10)).toBe("a b c");
    expect(singleLinePreview("abcdefghijk", 5)).toBe("abcd…");
    expect(singleLinePreview("abcdefghijk", 1)).toBe("…");
    expect(singleLinePreview("abcdefghijk", 0)).toBe("");
    expect(multiLinePreview("line1\n\nline2\nline3", 2, 50)).toBe("line1 / line2");
    expect(multiLinePreview("line1\nline2", 2, 0)).toBe("");
    expect(multiLinePreview("line1\nline2", 0, 50)).toBe("");
    expect(countLines("")).toBe(0);
    expect(countLines("a\r\nb\rc")).toBe(3);
    expect(formatStats("  abc\n  def", "abc def")).toBe("2→1 lines · -4 chars");
    expect(formatRelativeTime(1000, 3000)).toBe("just now");
    expect(formatRelativeTime(1000, 31000)).toBe("30s ago");
    expect(formatRelativeTime(1000, 121000)).toBe("2m ago");
    expect(formatRelativeTime(1000, 7201000)).toBe("2h ago");
    expect(artifactLabel("box_drawing")).toBe("Box Table");
  });

  test("multi-cycle start/stop/start during pending baseline and slow poll never leaks timers and resumes cleanly", async () => {
    let clock = 1000;
    let reads = 0;
    let releaseBaseline: ((v: string) => void) | null = null;
    let releaseSlowPoll: ((v: string) => void) | null = null;
    let current = "";
    const captured: string[] = [];

    const adapter = {
      readText() {
        reads++;
        if (reads === 1) {
          return new Promise<string>((resolve) => {
            releaseBaseline = resolve;
          });
        }
        if (reads === 2) {
          return new Promise<string>((resolve) => {
            releaseSlowPoll = resolve;
          });
        }
        return Promise.resolve(current);
      },
      async writeText(text: string) {
        current = text;
        return "written";
      },
    };

    const monitor = new ClipboardMonitor({
      adapter,
      now: () => clock,
      pollIntervalMs: 50,
      onCapture: (entry) => captured.push(entry.cleaned),
    });

    const s1 = monitor.start();
    monitor.stop();
    const s2 = monitor.start();
    monitor.stop();
    const s3 = monitor.start();

    releaseBaseline!("initial baseline");
    await Promise.all([s1, s2, s3]);
    expect(monitor.isRunning).toBe(true);

    // Trigger one slow poll, then pause before it resolves
    const slowPoll = monitor.pollOnce();
    monitor.stop();
    releaseSlowPoll!("  must be discarded after stop");
    expect(await slowPoll).toEqual({ status: "unchanged" });
    expect(captured).toEqual([]);

    // Resume and verify polling works cleanly afterwards
    await monitor.start();
    current = "  fresh after clean resume";
    const res = await monitor.pollOnce();
    expect(res.status).toBe("captured");
    expect(captured).toEqual(["fresh after clean resume"]);
    monitor.stop();
  });
});

describe("Independent headless UI & interaction edge cases", () => {
  test("typing shortcut keys inside scratchpad input does NOT trigger global shortcuts", async () => {
    let fakeClipboard = "";
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => fakeClipboard,
          "Clipboard.writeText": (t: string) => {
            fakeClipboard = t;
            return "written";
          },
        },
      },
    });

    await app.clock!.runFor(250);
    fakeClipboard = "  keep this item in history";
    await app.clock!.runFor(250);
    expect(app.shows("id:history-item-0")).toBe(true);

    // Open scratchpad and type characters that are bound as global shortcuts: c, p, d, m, 0
    await app.press("id:btn-scratchpad");
    await app.type("id:scratchpad-input", "cpdm0 test **bold**");

    // History MUST NOT be cleared (c), monitoring MUST NOT pause (p), scratchpad MUST stay open (m)
    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 1/10");
    expect(app.shows("id:scratchpad-panel")).toBe(true);
    expect(app.texts("id:scratchpad-preview").join("")).toBe("cpdm0 test 【bold】");
  });

  test("keyboard j/k navigation, Enter copy selected, and removing items clamps selection", async () => {
    let fakeClipboard = "";
    const writes: string[] = [];
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => fakeClipboard,
          "Clipboard.writeText": (t: string) => {
            fakeClipboard = t;
            writes.push(t);
            return "written";
          },
        },
      },
    });

    await app.clock!.runFor(250);
    fakeClipboard = "  first captured item";
    await app.clock!.runFor(250);
    fakeClipboard = "  second captured item";
    await app.clock!.runFor(250);
    fakeClipboard = "  third captured item";
    await app.clock!.runFor(250);

    // Index 0 = third, Index 1 = second, Index 2 = first
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "third captured item",
    );

    // Move down twice -> index 2 ("first captured item")
    await app.keyboard.press("j");
    await app.keyboard.press("j");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "first captured item",
    );

    // Enter copies currently selected item [2]
    await app.keyboard.press("enter");
    expect(writes[0]).toBe("first captured item");

    // Press out-of-range key "9" -> flashes "No item [9]" and does not write
    await app.keyboard.press("9");
    expect(writes.length).toBe(1);
    expect(app.texts("id:status-flash").join("")).toContain("No item [9]");

    // Remove tail item [2] while it is selected -> selection clamps to [1] ("second captured item")
    await app.press("id:remove-item-2");
    expect(app.shows("id:history-item-2")).toBe(false);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "second captured item",
    );
  });

  test("restores persisted settings from Storage on startup and saves changes", async () => {
    const app = await open("../App.tsx", {
      platform: "windows",
      width: 960,
      height: 640,
      clock: {},
      storage: {
        clipboard_cleaner_nsh_settings_v1: JSON.stringify({
          autoMonitor: false,
          imInlineMode: false,
          keepInTrayOnClose: true,
        }),
      },
    });

    await app.clock!.runFor(50);
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 0/10");

    // Toggle IM mode ON -> persisted to Storage
    await app.press("id:switch-im-mode");
    const saved = JSON.parse(app.storage().clipboard_cleaner_nsh_settings_v1);
    expect(saved.imInlineMode).toBe(true);
    expect(saved.autoMonitor).toBe(false);
  });

  test("Clean Now captures plain text without artifacts and avoids duplicate", async () => {
    let fakeClipboard = "plain text with **bold** only";
    const app = await open("../App.tsx", {
      platform: "linux",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => fakeClipboard,
          "Clipboard.writeText": () => "written",
        },
      },
    });

    await app.clock!.runFor(250);
    expect(app.shows("id:empty-state")).toBe(true);

    await app.press("id:btn-clean-now");
    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "plain text with 【bold】 only",
    );

    // Pressing Clean Now again on same content reports Already in history
    await app.press("id:btn-clean-now");
    expect(app.shows("id:history-item-1")).toBe(false);
    expect(app.texts("id:status-flash").join("")).toContain("Already in history");
  });

  test("deleting below selected keeps index; deleting above shifts selection; Diff tab cycles via d", async () => {
    let fakeClipboard = "";
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => fakeClipboard,
          "Clipboard.writeText": (t: string) => {
            fakeClipboard = t;
            return "written";
          },
        },
      },
    });

    await app.clock!.runFor(250);
    fakeClipboard = "  one **item**";
    await app.clock!.runFor(250);
    fakeClipboard = "  two **item**";
    await app.clock!.runFor(250);
    fakeClipboard = "  three **item**";
    await app.clock!.runFor(250);

    // [0]=three, [1]=two, [2]=one -> select [1] (two)
    await app.keyboard.press("j");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("two 【item】");

    // Delete below selected ([2]=one) -> selection stays on [1] (two)
    await app.press("id:remove-item-2");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("two 【item】");

    // Delete above selected ([0]=three) -> selection shifts to [0] (two)
    await app.press("id:remove-item-0");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("two 【item】");

    // Press d to cycle Clean -> Diff -> Raw -> Clean
    await app.keyboard.press("d");
    expect(app.shows("id:inspector-diff")).toBe(true);
    await app.keyboard.press("d");
    expect(app.shows("id:inspector-raw-text")).toBe(true);
    await app.keyboard.press("d");
    expect(app.shows("id:inspector-cleaned-text")).toBe(true);
  });
});
