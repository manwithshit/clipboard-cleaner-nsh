/**
 * Headless NSH end-to-end UI integration tests for Clipboard Cleaner.
 */

import { describe, expect, open, test } from "nsh/test";

describe("Clipboard Cleaner NSH App (headless UI)", () => {
  test("launches with empty state on desktop viewport", async () => {
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
    });

    expect(app.shows("id:empty-state")).toBe(true);
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 0/10");
  });

  test("auto-captures Claude Code text on poll, skips plain text, and copies via key 0", async () => {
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
          "Clipboard.writeText": (text: string) => {
            fakeClipboard = text;
            writes.push(text);
            return "written";
          },
        },
      },
    });

    // Advance one cycle to ensure baseline initialized
    await app.clock!.runFor(250);
    expect(app.shows("id:empty-state")).toBe(true);

    // Plain text should be ignored by ghost-capture filter
    fakeClipboard = "regular clean text";
    await app.clock!.runFor(250);
    expect(app.shows("id:empty-state")).toBe(true);

    // Claude Code indented wrapped text should be captured
    fakeClipboard = "  请使用 `git status` 检查 **仓库**\n  状态。";
    await app.clock!.runFor(250);

    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "请使用 「git status」 检查 【仓库】状态。",
    );

    // Press "0" to copy item [0] back to clipboard
    await app.keyboard.press("0");
    expect(writes.length).toBe(1);
    expect(writes[0]).toBe("请使用 「git status」 检查 【仓库】状态。");
    expect(app.texts("id:status-flash").join("")).toContain("Copied [0]");

    // Advance several poll cycles — our own write must NOT bounce back as a duplicate entry
    await app.clock!.runFor(600);
    expect(app.shows("id:history-item-1")).toBe(false);
  });

  test("switches Clean / Diff / Raw inspector tabs and toggles IM Format", async () => {
    let fakeClipboard = "";
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => fakeClipboard,
          "Clipboard.writeText": (text: string) => {
            fakeClipboard = text;
            return "written";
          },
        },
      },
    });

    await app.clock!.runFor(250);
    fakeClipboard = "  ## 标题\n\n  请看 **重点** 和 `code`";
    await app.clock!.runFor(250);

    expect(app.texts("id:inspector-cleaned-text").join("")).toContain("【标题】");
    expect(app.texts("id:inspector-cleaned-text").join("")).toContain("「code」");

    // Toggle IM Format OFF -> preserves Markdown syntax while keeping indent/wrap cleanup
    await app.press("id:switch-im-mode");
    expect(app.texts("id:inspector-cleaned-text").join("")).toContain("## 标题");
    expect(app.texts("id:inspector-cleaned-text").join("")).toContain("**重点**");
    expect(app.texts("id:inspector-cleaned-text").join("")).toContain("`code`");

    // Switch to Diff tab via keyboard shortcut 'd'
    await app.keyboard.press("d");
    expect(app.shows("id:inspector-diff")).toBe(true);

    // Switch to Raw tab via 'd'
    await app.keyboard.press("d");
    expect(app.shows("id:inspector-raw-text")).toBe(true);
    expect(app.texts("id:inspector-raw-text").join("")).toContain("  ## 标题");
  });

  test("manual scratchpad cleans arbitrary text, copies, and saves to history", async () => {
    const writes: string[] = [];
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => "",
          "Clipboard.writeText": (text: string) => {
            writes.push(text);
            return "written";
          },
        },
      },
    });

    await app.press("id:btn-scratchpad");
    expect(app.shows("id:scratchpad-panel")).toBe(true);

    await app.type("id:scratchpad-input", "查看 **重要** 的 `README`");
    expect(app.texts("id:scratchpad-preview").join("")).toBe(
      "查看 【重要】 的 「README」",
    );

    await app.press("id:btn-scratchpad-copy");
    expect(writes[0]).toBe("查看 【重要】 的 「README」");

    await app.press("id:btn-scratchpad-save");
    expect(app.shows("id:history-item-0")).toBe(true);
  });

  test("pause/resume stops polling and clear empties history", async () => {
    let fakeClipboard = "";
    const app = await open("../App.tsx", {
      platform: "macos",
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
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Paused");

    fakeClipboard = "  paused should not capture";
    await app.clock!.runFor(500);
    expect(app.shows("id:empty-state")).toBe(true);

    // Resume monitoring -> captures next change
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Listening");
    fakeClipboard = "  resumed terminal copy";
    await app.clock!.runFor(250);
    expect(app.shows("id:history-item-0")).toBe(true);

    // Clear history
    await app.press("id:btn-clear");
    expect(app.shows("id:empty-state")).toBe(true);
  });

  test("renders cleanly on compact mobile viewport", async () => {
    const app = await open("../App.tsx", {
      platform: "ios",
      width: 390,
      height: 844,
      clock: {},
    });

    expect(app.shows("id:app-root")).toBe(true);
    expect(app.shows("id:empty-state")).toBe(true);
  });
});
