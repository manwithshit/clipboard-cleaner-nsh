/**
 * Independent cross-test suite (DeepSeek-V4.1 flash QA).
 *
 * Cleaner expectations were computed by running the original Python
 * `clipboard_cleaner.cleaner.clean` / `has_format_artifacts` (read-only) on the
 * exact same inputs, so every literal assertion below is a real differential
 * check against the Python reference implementation.
 *
 * Tests named `FINDING-*` intentionally assert the CORRECT / Python-parity
 * expectation and are kept failing when `src/` exposes a real bug or behavior
 * divergence. Do not weaken them to make the suite green.
 */

import { describe, expect, open, test } from "nsh/test";
import { clean, detectArtifacts, hasFormatArtifacts } from "../src/cleaner";
import {
  ClipboardMonitor,
  HistoryStore,
  hashText,
  type ClipboardAdapter,
} from "../src/state";
import type { ClipboardEntry } from "../src/types";

let entrySeq = 0;
function makeEntry(raw: string, cleaned = clean(raw)): ClipboardEntry {
  return {
    id: `deepseek-${++entrySeq}`,
    raw,
    cleaned,
    rawHash: hashText(raw),
    cleanedHash: hashText(cleaned),
    createdAt: 1000,
    artifacts: detectArtifacts(raw),
    source: "auto",
  };
}

// ===========================================================================
// 1. Differential cleaning parity against Python reference
// ===========================================================================

describe("Deep differential: emoji / surrogate pairs + CJK + English wraps", () => {
  test("surrogate-pair emoji and ZWJ family sequence survive inline transforms and wraps", () => {
    const raw = "  😀🚀 中文**粗体**和 `code`\n  👨‍👩‍👧‍👦 续行";
    expect(clean(raw)).toBe("😀🚀 中文【粗体】和 「code」 👨‍👩‍👧‍👦 续行");
  });

  test("emoji boundaries follow Python code-point rules (no split surrogate corruption)", () => {
    expect(clean("中文😀\n续行")).toBe("中文😀续行");
    expect(clean("中文\n😀续行")).toBe("中文 😀续行");
    expect(clean("调用 API\n接口")).toBe("调用 API 接口");
    expect(clean("这是 *斜体😀* 文字")).toBe("这是 斜体😀 文字");
    expect(clean("😀*x*🚀")).toBe("😀x🚀");
    expect(hasFormatArtifacts("😀*x*🚀")).toBe(false);
  });
});

describe("Deep differential: inline Markdown marker interactions", () => {
  test("code spans protect bold, link and italic markers inside them", () => {
    expect(clean("`**bold**` and `[link](url)` and `*italic*`")).toBe(
      "「**bold**」 and 「[link](url)」 and 「*italic*」",
    );
  });

  test("nested and unclosed emphasis markers stay literal like Python", () => {
    expect(clean("***bold italic*** 和 **a *b* c** 和 *a **b** c*")).toBe(
      "【bold italic】 和 **a b c** 和 a 【b】 c",
    );
    expect(clean("**unclosed and *open and __under and _under foo_bar_baz")).toBe(
      "**unclosed and *open and __under and _under foo_bar_baz",
    );
  });

  test("underscore identifiers are never mistaken for italics", () => {
    expect(
      clean("foo_bar_baz _leading trailing_ __init__ a_b_c `snake_case` __dunder__"),
    ).toBe("foo_bar_baz leading trailing 【init】 a_b_c 「snake_case」 【dunder】");
  });

  test("bold star / bold underscore / italic star / italic underscore all transform", () => {
    expect(clean("__bold__ and **bold** and _it_ and *it*")).toBe(
      "【bold】 and 【bold】 and it and it",
    );
  });

  test("links keep balanced parentheses in URL and transform to 'text (url)'", () => {
    expect(clean("see [doc](https://x.com/(1)) end")).toBe(
      "see doc (https://x.com/(1)) end",
    );
  });
});

describe("Deep differential: Markdown & box table boundaries", () => {
  test("table cells handle <br>, <br/> and alignment colons with empty header", () => {
    expect(
      clean("| | 描述 |\n|:---|---:|\n| 项A | 第一行<br>第二行<br/>第三行 |"),
    ).toBe("1. 列1：项A\n   描述：第一行；第二行；第三行");
    expect(clean("| A | B | C |\n|:---|:---:|---:|\n| 1 | 2 | 3 |")).toBe(
      "1. A：1\n   B：2\n   C：3",
    );
  });

  test("empty header cells fall back to 列N and header-only / bad separator tables survive", () => {
    expect(clean("|  |  |\n|---|---|\n| a | b |")).toBe("1. 列1：a\n   列2：b");
    expect(clean("| A | B |\n|---|---|")).toBe("| A | B |\n|---|---|");
    expect(clean("| A | B |\n|--|--|\n| 1 | 2 |")).toBe(
      "| A | B |\n|--|--|\n| 1 | 2 |",
    );
  });

  test("missing columns are padded, extra columns fold into the last header", () => {
    expect(clean("| A | B | C |\n|---|---|---|\n| 1 | 2 |")).toBe(
      "1. A：1\n   B：2",
    );
    expect(clean("| A | B |\n|---|---|\n| 1 | 2 | 3 | 4 |")).toBe(
      "1. A：1\n   B：2 3 4",
    );
    expect(clean("| A |\n|---|\n| 1 | 2 |")).toBe("1. A：1 2");
  });

  test("FINDING-P2: <br /> (with whitespace) diverges from Python exact <br>/<br/> normalization", () => {
    // Python only replaces literal '<br>' and '<br/>'. TS uses /<br\s*\/?>/g
    // and also rewrites '<br />' and '<br   >'. This assertion holds TS to the
    // Python parity contract; it is expected to FAIL until aligned (or the
    // divergence is explicitly accepted and documented).
    expect(clean("| A | B |\n|---|---|\n| x | a<br />b |")).toBe(
      "1. A：x\n   B：a<br />b",
    );
    // Both implementations leave uppercase <BR> untouched.
    expect(clean("| A | B |\n|---|---|\n| x | a<BR>b |")).toBe(
      "1. A：x\n   B：a<BR>b",
    );
  });

  test("mixed │/┃ box borders and unseparated multi-row cells convert to narrative", () => {
    expect(clean("┌───┬───┐\n│ A │ B │\n┃ x ┃ y ┃\n└───┴───┘")).toBe(
      "1. A：x\n   B：y",
    );
    expect(
      clean("┌───┬───┐\n│ A │ B │\n│ k │ v │\n│   │ cont │\n│ k2 │ v2 │\n└───┴───┘"),
    ).toBe("1. A：k\n   B：v cont\n\n2. A：k2\n   B：v2");
  });

  test("box table fragments nested in a quote block strip decoration and still parse", () => {
    expect(clean("> ┌───┬───┐\n> │ A │ B │\n> │ x │ y │\n> └───┴───┘")).toBe(
      "〔引〕┌───┬───┐\n1. A：x\n   B：y\n〔引〕└───┴───┘",
    );
  });

  test("two-line quoted box table without borders is treated as table, not quote", () => {
    expect(clean("> │ A │ B │\n> │ x │ y │")).toBe("1. A：x\n   B：y");
  });
});

describe("Deep differential: YAML frontmatter boundaries", () => {
  test("CRLF frontmatter with URL colons and quoted colon-key is stripped", () => {
    expect(
      clean("---\r\ntitle: x\r\nurl: https://example.com:8080/a\r\n---\r\n正文"),
    ).toBe("正文");
    expect(clean('---\n"a:b": c\n---\n正文')).toBe("正文");
  });

  test("empty frontmatter block, Chinese keys, and AI empty-value key are stripped", () => {
    expect(clean("---\n---\n正文")).toBe("正文");
    expect(clean("---\n标题: 你好\n作者: 张三\n---\n正文")).toBe("正文");
    expect(
      clean("---\ntitle: 赤壁之战\nsummary:\n孙刘联军大破曹军\n---\n正文"),
    ).toBe("正文");
  });

  test("pseudo frontmatter to EOF without blank line is removed; non-YAML pseudo keeps body", () => {
    expect(clean("---title: foo\nauthor: bar")).toBe("");
    expect(hasFormatArtifacts("---title: foo\nauthor: bar")).toBe(false);
    expect(clean("---title: foo\n这是普通段落\n正文")).toBe(
      "title: foo 这是普通段落正文",
    );
    expect(clean("---foo bar")).toBe("---foo bar");
  });

  test("unclosed frontmatter is kept as body and Claude prefix + pseudo frontmatter is stripped", () => {
    expect(clean("---\ntitle: foo\n正文")).toBe("title: foo 正文");
    expect(clean("⏺ ---title: 测试\n  date: 2026-05-01\n\n正文内容")).toBe(
      "正文内容",
    );
  });
});

describe("Deep differential: quotes, callouts & nested structures", () => {
  test("5-level and 6-level nested quotes merge with superscript markers", () => {
    expect(clean("> > > > > 第五层\n> > > > > 续行")).toBe("〔引⁵〕第五层续行");
    expect(clean("> > > > > > 第六层")).toBe("〔引⁶〕第六层");
  });

  test("quote level switching keeps distinct lines for each level", () => {
    expect(clean("> a\n> > b\n> c\n> > > d\n> > e")).toBe(
      "〔引〕a\n〔引²〕b\n〔引〕c\n〔引³〕d\n〔引²〕e",
    );
  });

  test("quote containing code fence, list, and callout follows Python block rules", () => {
    expect(clean("> ```\n> const a = 1;\n> ```\n> after")).toBe(
      "const a = 1;\n〔引〕after",
    );
    expect(clean("> - item 1\n> - item 2")).toBe("- item 1\n- item 2");
    expect(clean("> [!note] 标题\n> 正文\n> [!warning]\n> 危险")).toBe(
      "【标题】\n〔引〕正文\n\n〔引〕危险",
    );
  });

  test("quoted Markdown pipe table collapses like Python (known conservative path)", () => {
    expect(clean("> | A | B |\n> |---|---|\n> | x | y |")).toBe(
      "> | A | B | > |---|---| > | x | y |",
    );
  });

  test("callout label with inline code gets heading + inline transform", () => {
    expect(clean("[!tip] 使用 `git` 命令")).toBe("【使用 「git」 命令】");
  });
});

describe("Deep differential: hasFormatArtifacts / detectArtifacts exact boundaries", () => {
  test("space/tab indentation boundary: 1 space, 2 spaces, single-line tab indent, multi-line tab first line", () => {
    expect(hasFormatArtifacts(" one")).toBe(false);
    expect(detectArtifacts(" one")).toEqual([]);
    expect(hasFormatArtifacts("  two")).toBe(true);
    expect(detectArtifacts("  two")).toEqual(["common_indent"]);
    expect(hasFormatArtifacts("\tindented")).toBe(false);
    expect(hasFormatArtifacts("a\tb")).toBe(false);
    expect(hasFormatArtifacts("\tfirst\n  second")).toBe(true);
  });

  test("2-line vs 3-line CJK fallback boundary", () => {
    expect(hasFormatArtifacts("第一行\n第二行")).toBe(false);
    expect(hasFormatArtifacts("第一行\n第二行\n第三行")).toBe(true);
    expect(detectArtifacts("第一行\n第二行\n第三行")).toEqual(["cjk_multiline"]);
    expect(hasFormatArtifacts("a\nb\n中文")).toBe(true);
  });

  test("trailing whitespace boundary: single space, double space, tab, tab+space, CRLF", () => {
    expect(hasFormatArtifacts("a \nb")).toBe(false);
    expect(hasFormatArtifacts("a  \nb")).toBe(true);
    expect(detectArtifacts("a  \nb")).toEqual(["trailing_whitespace"]);
    expect(hasFormatArtifacts("a\t\nb")).toBe(true);
    expect(hasFormatArtifacts("a\t \nb")).toBe(false);
    expect(hasFormatArtifacts("a \t\nb")).toBe(true);
    expect(hasFormatArtifacts("a\u00a0\u00a0\nb")).toBe(false);
    // CRLF leaves '\r' at the end of each split('\n') line in BOTH Python and TS,
    // so trailing double spaces before \r\n are NOT detected (parity, not a TS bug).
    expect(hasFormatArtifacts("hello  \r\nworld")).toBe(false);
    expect(detectArtifacts("hello  \r\nworld")).toEqual([]);
  });

  test("quote_decor prefix boundary: '>x' triggers via '>', '｜x'/'▎x' do not trigger without space", () => {
    expect(hasFormatArtifacts(">x")).toBe(true);
    expect(hasFormatArtifacts("> ")).toBe(true);
    expect(hasFormatArtifacts("│")).toBe(true);
    expect(hasFormatArtifacts("｜x")).toBe(false);
    expect(hasFormatArtifacts("▎x")).toBe(false);
    expect(hasFormatArtifacts("   > quoted")).toBe(true);
  });

  test("box drawing run boundary (2 vs 3), code fence variants, CC markers", () => {
    expect(hasFormatArtifacts("a ── b")).toBe(false);
    expect(hasFormatArtifacts("a ─── b")).toBe(true);
    expect(hasFormatArtifacts("~~~\ncode\n~~~")).toBe(true);
    expect(hasFormatArtifacts("````\ncode\n````")).toBe(true);
    expect(hasFormatArtifacts("  ```")).toBe(true);
    expect(hasFormatArtifacts("⏺ hi")).toBe(true);
    expect(detectArtifacts("⏺ hi")).toContain("cc_marker");
    expect(hasFormatArtifacts("   \n  ")).toBe(false);
    expect(hasFormatArtifacts("")).toBe(false);
  });
});

describe("Deep differential: empty cleanup & large input determinism", () => {
  test("pure border and pure frontmatter clean to empty string", () => {
    expect(clean("┌──────────┐\n└──────────┘")).toBe("");
    expect(hasFormatArtifacts("┌──────────┐\n└──────────┘")).toBe(true);
    expect(clean("---\ntitle: only-meta\n---")).toBe("");
    expect(hasFormatArtifacts("---\ntitle: only-meta\n---")).toBe(false);
    expect(clean("   \n  ")).toBe("");
    expect(clean("a\tb")).toBe("a\tb");
  });

  test("660-line mixed terminal output matches Python SHA-256 exactly", () => {
    const parts: string[] = [];
    for (let i = 0; i < 110; i++) {
      parts.push(
        `  ## Section ${i}\n\n  Paragraph line A for item ${i}\n  wrapped continuation ${i}.\n  - bullet ${i} with **bold**\n  - second \`code ${i}\``,
      );
    }
    const raw = parts.join("\n");
    expect(raw.split("\n").length).toBe(660);
    const started = Date.now();
    const out = clean(raw);
    const elapsed = Date.now() - started;
    expect(out.split("\n").length).toBe(550);
    expect(out.length).toBe(12209);
    // Precomputed with python3 hashlib.sha256(clean(raw).encode('utf-8')).hexdigest()
    expect(hashText(out)).toBe(
      "26db974acebc0df6abed947a82f8f1c200d530234005c5151acadd90a5221c93",
    );
    expect(elapsed).toBeLessThan(5000);
  });
});

// ===========================================================================
// 2. imInline: false completeness
// ===========================================================================

describe("imInline:false mode integrity", () => {
  test("preserves code fences with language, headings, bold, italic, links, inline code", () => {
    const raw =
      "  ## 标题\n\n  使用 `git` 和 **粗体** 及 *斜体* 与 [文档](https://example.com)\n  续行。\n\n  ```ts\n  const a = 1;\n  ```";
    const out = clean(raw, { imInline: false });
    // Line 1 ends in ')' (ASCII) and line 2 starts with CJK '续': Python/TS merge
    // rule concatenates without a space because the previous char is not a letter.
    expect(out).toBe(
      "## 标题\n\n使用 `git` 和 **粗体** 及 *斜体* 与 [文档](https://example.com)续行。\n\n```ts\nconst a = 1;\n```",
    );
  });

  test("tilde fences and nested code markers remain literal in both modes", () => {
    const raw = "~~~\n**not bold** `not code`\n~~~";
    expect(clean(raw, { imInline: false })).toBe("~~~\n**not bold** `not code`\n~~~");
    expect(clean(raw, { imInline: true })).toBe("**not bold** `not code`");
  });

  test("documented behavior gap: imInline:false still rewrites quotes/tables (block rules are not gated)", () => {
    // types.ts documents imInline as only gating inline markers; block-level
    // table->narrative and quote->〔引〕 still run. Asserting observed behavior
    // so a future change to make imInline:false truly Markdown-preserving is noticed.
    expect(clean("> 引用第一行\n> 引用第二行", { imInline: false })).toBe(
      "〔引〕引用第一行引用第二行",
    );
    expect(clean("| A | B |\n|---|---|\n| 1 | 2 |", { imInline: false })).toBe(
      "1. A：1\n   B：2",
    );
  });
});

// ===========================================================================
// 3. HistoryStore & ClipboardMonitor state machine edges
// ===========================================================================

describe("Deep state: HistoryStore burst, eviction, suppression boundaries", () => {
  test("15 rapid inserts keep newest 10; evicted entries can re-enter; order stable", () => {
    const store = new HistoryStore();
    for (let i = 0; i < 15; i++) {
      expect(store.addItem(makeEntry(`  burst ${i}`))).toBe(true);
    }
    expect(store.length).toBe(10);
    expect(store.snapshot().map((e) => e.cleaned)).toEqual([
      "burst 14", "burst 13", "burst 12", "burst 11", "burst 10",
      "burst 9", "burst 8", "burst 7", "burst 6", "burst 5",
    ]);
    // Item 5 (still in window) is rejected; evicted item 4 can re-enter and
    // pushing 4 in evicts 5, after which 5 can re-enter too.
    expect(store.addItem(makeEntry("  burst 5"))).toBe(false);
    expect(store.addItem(makeEntry("  burst 4"))).toBe(true);
    expect(store.getItem(0)?.cleaned).toBe("burst 4");
    expect(store.getItem(9)?.cleaned).toBe("burst 6");
    expect(store.addItem(makeEntry("  burst 5"))).toBe(true);
    expect(store.length).toBe(10);
  });

  test("markProgramCopy without args suppresses every text; with text matches exact hash only", () => {
    let clock = 10_000;
    const store = new HistoryStore({ now: () => clock });
    expect(store.isProgramCopy("anything")).toBe(false);
    store.markProgramCopy();
    expect(store.isProgramCopy("anything")).toBe(true);
    expect(store.isProgramCopy("")).toBe(true);
    expect(store.isProgramCopy()).toBe(true);
    clock = 11_499;
    expect(store.isProgramCopy("anything")).toBe(true);
    clock = 11_500; // exact 1500ms boundary -> expired
    expect(store.isProgramCopy("anything")).toBe(false);

    store.markProgramCopy("exact");
    expect(store.isProgramCopy("exact")).toBe(true);
    expect(store.isProgramCopy("exact ")).toBe(false);
    expect(store.isProgramCopy("Exact")).toBe(false);
    expect(store.isProgramCopy()).toBe(true);
  });

  test("backwards clock (elapsed < 0) is treated as expired, zero elapsed suppressed", () => {
    let clock = 5000;
    const store = new HistoryStore({ now: () => clock });
    store.markProgramCopy("abc");
    expect(store.isProgramCopy("abc")).toBe(true);
    clock = 4999;
    expect(store.isProgramCopy("abc")).toBe(false);
    clock = 5000;
    store.markProgramCopy("abc");
    expect(store.isProgramCopy("abc")).toBe(true);
  });

  test("custom maxHistory and removeAt bounds", () => {
    const store = new HistoryStore({ maxHistory: 3 });
    for (let i = 0; i < 5; i++) store.addItem(makeEntry(`  m${i}`));
    expect(store.length).toBe(3);
    expect(store.removeAt(-1)).toBe(false);
    expect(store.removeAt(3)).toBe(false);
    expect(store.removeAt(0)).toBe(true);
    expect(store.snapshot().map((e) => e.cleaned)).toEqual(["m3", "m2"]);
  });
});

describe("Deep state: ClipboardMonitor concurrency, errors, whitespace, mode switch", () => {
  function fakeClipboard(initial = "") {
    let text = initial;
    let fail = false;
    const writes: string[] = [];
    const adapter: ClipboardAdapter = {
      async readText() {
        if (fail) throw new Error("busy");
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
      setText(t: string) { text = t; },
      setFail(v: boolean) { fail = v; },
      writes,
    };
  }

  test("slow async readText: concurrent pollOnce returns unchanged without second read; pending poll still captures once", async () => {
    let reads = 0;
    let release: ((v: string) => void) | null = null;
    const adapter: ClipboardAdapter = {
      readText() {
        reads++;
        if (reads === 1) return Promise.resolve("");
        if (reads === 2) {
          return new Promise<string>((resolve) => { release = resolve; });
        }
        return Promise.resolve("");
      },
      async writeText() { return "written"; },
    };
    const monitor = new ClipboardMonitor({ adapter });
    await monitor.initBaseline();

    const p1 = monitor.pollOnce();
    const p2 = monitor.pollOnce();
    const p3 = monitor.pollOnce();
    expect(await p2).toEqual({ status: "unchanged" });
    expect(await p3).toEqual({ status: "unchanged" });
    expect(reads).toBe(2);
    release!("  slow captured text");
    const r1 = await p1;
    expect(r1.status).toBe("captured");
    expect(monitor.store.length).toBe(1);
    // After completion inFlight resets and polling works again (clipboard now
    // reads back empty, which differs from the captured lastContent).
    expect((await monitor.pollOnce()).status).toBe("empty");
  });

  test("pollOnce before initBaseline initializes baseline and returns unchanged", async () => {
    const fake = fakeClipboard("  pre-existing");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter });
    const first = await monitor.pollOnce();
    expect(first).toEqual({ status: "unchanged" });
    expect(monitor.store.length).toBe(0);
    expect((await monitor.pollOnce()).status).toBe("unchanged");
  });

  test("read errors recover; baseline read failure resets baseline to empty", async () => {
    const fake = fakeClipboard("");
    const errors: unknown[] = [];
    fake.setFail(true);
    const monitor = new ClipboardMonitor({ adapter: fake.adapter, onError: (e) => errors.push(e) });
    await monitor.initBaseline(); // fails silently, baseline ""
    expect(errors.length).toBe(0);
    fake.setFail(false);
    fake.setText("  after failed baseline");
    expect((await monitor.pollOnce()).status).toBe("captured");

    fake.setFail(true);
    expect((await monitor.pollOnce()).status).toBe("empty");
    fake.setFail(false);
    fake.setText("  recovered after error");
    expect((await monitor.pollOnce()).status).toBe("captured");
    expect(monitor.store.length).toBe(2);
  });

  test("whitespace-only clipboard: pollOnce records lastContent then no_artifacts; captureCurrentNow returns empty", async () => {
    const fake = fakeClipboard("");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter });
    await monitor.initBaseline();
    fake.setText("   \n  ");
    expect((await monitor.pollOnce()).status).toBe("no_artifacts");
    fake.setText("");
    expect((await monitor.pollOnce()).status).toBe("empty");
    // captureCurrentNow trims and rejects whitespace as empty
    fake.setText("   ");
    expect((await monitor.captureCurrentNow()).status).toBe("empty");
    expect(monitor.store.length).toBe(0);
  });

  test("captureCurrentNow dedup, error handling, and suppression bypass observation", async () => {
    let fake = fakeClipboard("  manual **text**");
    const errors: unknown[] = [];
    const monitor = new ClipboardMonitor({ adapter: fake.adapter, onError: (e) => errors.push(e) });
    await monitor.initBaseline();

    const a = await monitor.captureCurrentNow();
    expect(a.status).toBe("captured");
    expect(a.entry?.cleaned).toBe("manual 【text】");
    expect(a.entry?.source).toBe("manual");

    const b = await monitor.captureCurrentNow();
    expect(b.status).toBe("duplicate");
    expect(monitor.store.length).toBe(1);

    fake.setFail(true);
    expect((await monitor.captureCurrentNow()).status).toBe("empty");
    expect(errors.length).toBe(1);
    fake.setFail(false);

    // Observation: captureCurrentNow does not consult isProgramCopy (it bypasses
    // the feedback window as well as the artifact filter). Documented as P2.
    await monitor.copyClean("scratchpad cleaned **output**");
    const res = await monitor.captureCurrentNow();
    expect(res.status).toBe("captured");
    expect(monitor.store.length).toBe(2);
  });

  test("copyClean suppression window: same content suppressed, other content captured, expiry allows recapture", async () => {
    let clock = 20_000;
    const fake = fakeClipboard("");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter, now: () => clock });
    await monitor.initBaseline();

    // Program copy text carries a terminal artifact so it could pass the ghost
    // filter if suppression failed (auto capture requires detectArtifacts != []).
    await monitor.copyClean("  cleaned result");
    expect(fake.writes[0]).toBe("  cleaned result");
    expect((await monitor.pollOnce()).status).toBe("unchanged");

    // External different text during window is still captured
    fake.setText("  external **terminal** copy");
    expect((await monitor.pollOnce()).status).toBe("captured");

    // Clipboard returns to our own program-copy text inside window -> suppressed
    fake.setText("  cleaned result");
    expect((await monitor.pollOnce()).status).toBe("suppressed");

    // After window expires, external change away and back captures again
    clock += 1500;
    fake.setText("  other");
    expect((await monitor.pollOnce()).status).toBe("captured");
    fake.setText("  cleaned result");
    const after = await monitor.pollOnce();
    expect(after.status).toBe("captured");
    expect(after.entry?.cleaned).toBe("cleaned result");
    expect(monitor.store.length).toBe(3);
  });

  test("observation (P2 latent, parity with Python): empty clipboard does not reset lastContent", async () => {
    const fake = fakeClipboard("");
    const monitor = new ClipboardMonitor({ adapter: fake.adapter });
    await monitor.initBaseline();

    fake.setText("  repeat me");
    expect((await monitor.pollOnce()).status).toBe("captured");
    monitor.store.clear();

    // Clipboard becomes empty, then the exact same raw text is copied again.
    fake.setText("");
    expect((await monitor.pollOnce()).status).toBe("empty");
    fake.setText("  repeat me");
    // lastContent was not cleared by the empty poll, so auto-capture skips it
    // even though history is now empty (manual captureCurrentNow still works).
    expect((await monitor.pollOnce()).status).toBe("unchanged");
    expect(monitor.store.length).toBe(0);
    expect((await monitor.captureCurrentNow()).status).toBe("captured");
  });

  test("imInline mode switch: identical raw stays deduped; differently-indented same semantics is new", async () => {
    let inline = true;
    const fake = fakeClipboard("");
    const monitor = new ClipboardMonitor({
      adapter: fake.adapter,
      getCleanOptions: () => ({ imInline: inline }),
    });
    await monitor.initBaseline();

    fake.setText("  **same**");
    const first = await monitor.pollOnce();
    expect(first.status).toBe("captured");
    expect(first.entry?.cleaned).toBe("【same】");

    // Capture another text in between so the same raw counts as a fresh change.
    fake.setText("  **other**");
    expect((await monitor.pollOnce()).status).toBe("captured");
    fake.setText("  **same**");
    expect((await monitor.pollOnce()).status).toBe("duplicate");

    // Switch imInline OFF; different raw indentation -> different rawHash and
    // different cleanedHash under the new mode => accepted as a new entry.
    inline = false;
    fake.setText("   **same**");
    const second = await monitor.pollOnce();
    expect(second.status).toBe("captured");
    expect(second.entry?.cleaned).toBe("**same**");
    expect(monitor.store.length).toBe(3);

    // captureCurrentNow on the original raw is still deduped by rawHash.
    fake.setText("  **same**");
    expect((await monitor.captureCurrentNow()).status).toBe("duplicate");
  });
});

// ===========================================================================
// 4. Headless NSH UI multi-scenario interaction & cross-platform
// ===========================================================================

function clipboardModules(state: { text: string; writes?: string[] }) {
  return {
    nsh: {
      "Clipboard.readText": () => state.text,
      "Clipboard.writeText": (text: string) => {
        state.text = text;
        state.writes?.push(text);
        return "written";
      },
    },
  };
}

describe("Deep UI: keyboard navigation, slots, and deletion boundaries", () => {
  test("j/k/up/down clamp at bounds; enter copies selected (non-zero); 0-9 slots valid & out-of-range", async () => {
    const clip = { text: "", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    clip.text = "  alpha item";
    await app.clock!.runFor(250);
    clip.text = "  beta item";
    await app.clock!.runFor(250);
    clip.text = "  gamma item";
    await app.clock!.runFor(250);

    // entries: [0]=gamma, [1]=beta, [2]=alpha; selected starts at 0
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("gamma item");

    // Clamp at top
    await app.keyboard.press("k");
    await app.keyboard.press("up");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("gamma item");

    // Move to bottom and clamp
    await app.keyboard.press("j");
    await app.keyboard.press("down");
    await app.keyboard.press("j");
    await app.keyboard.press("down");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("alpha item");

    // Enter copies currently selected [2], not [0]
    await app.keyboard.press("enter");
    expect(clip.writes[0]).toBe("alpha item");
    expect(app.texts("id:status-flash").join("")).toContain("Copied [2]");

    // Move back up to [1] and press digit 1
    await app.keyboard.press("k");
    await app.keyboard.press("up");
    await app.keyboard.press("1");
    expect(clip.writes[1]).toBe("beta item");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("beta item");

    // Out-of-range slot 5 & 9 must not write and must flash "No item [n]"
    await app.keyboard.press("5");
    expect(clip.writes.length).toBe(2);
    expect(app.texts("id:status-flash").join("")).toContain("No item [5]");
    await app.keyboard.press("9");
    expect(clip.writes.length).toBe(2);
    expect(app.texts("id:status-flash").join("")).toContain("No item [9]");

    // Digit 0 copies slot [0]
    await app.keyboard.press("0");
    expect(clip.writes[2]).toBe("gamma item");
  });

  test("deleting tail, middle, then last item clamps selection cleanly to empty state", async () => {
    const clip = { text: "", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    clip.text = "  alpha item";
    await app.clock!.runFor(250);
    clip.text = "  beta item";
    await app.clock!.runFor(250);
    clip.text = "  gamma item";
    await app.clock!.runFor(250);

    // Select tail [2] = alpha, delete tail -> clamps to [1] beta
    await app.keyboard.press("j");
    await app.keyboard.press("j");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("alpha item");
    await app.press("id:remove-item-2");
    expect(app.shows("id:history-item-2")).toBe(false);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("beta item");

    // Delete middle [1] (selected) -> clamps to [0] gamma
    await app.press("id:remove-item-1");
    expect(app.shows("id:history-item-1")).toBe(false);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("gamma item");

    // Delete last remaining item -> empty state, no inspector selection text
    await app.press("id:remove-item-0");
    expect(app.shows("id:empty-state")).toBe(true);
    expect(app.shows("id:inspector-cleaned-text")).toBe(false);
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 0/10");

    // Shortcut on empty history is safe
    await app.keyboard.press("5");
    expect(app.texts("id:status-flash").join("")).toContain("No item [5]");
    await app.keyboard.press("j");
    await app.keyboard.press("enter");
    expect(app.texts("id:status-flash").join("")).not.toContain("Copied");
  });

  test("FINDING-P2: deleting an item above the selected row keeps the selected entry, not a shifted index", async () => {
    const clip = { text: "", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    clip.text = "  alpha item";
    await app.clock!.runFor(250);
    clip.text = "  beta item";
    await app.clock!.runFor(250);
    clip.text = "  gamma item";
    await app.clock!.runFor(250);

    // entries [0]=gamma, [1]=beta, [2]=alpha; select beta at [1]
    await app.keyboard.press("j");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("beta item");

    // Delete head [0] (gamma). beta shifts to [0] and should remain selected.
    // Actual implementation keeps selectedIndex=1, so inspector jumps to alpha.
    await app.press("id:remove-item-0");
    expect(app.shows("id:history-item-1")).toBe(true);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("beta item");
  });
});

describe("Deep UI: scratchpad shortcut isolation (when: notEditing)", () => {
  test("typing 0 c p d m 9 and pressing Enter inside scratchpad never triggers global shortcuts", async () => {
    const clip = { text: "", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    clip.text = "  keep this item in history";
    await app.clock!.runFor(250);
    expect(app.shows("id:history-item-0")).toBe(true);

    await app.press("id:btn-scratchpad");
    await app.type("id:scratchpad-input", "0 c p d m 9 **bold**");
    expect(app.texts("id:scratchpad-preview").join("")).toBe("0 c p d m 9 【bold】");
    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 1/10");
    expect(app.shows("id:scratchpad-panel")).toBe(true);
    expect(app.shows("id:inspector-cleaned-text")).toBe(true);

    // Hardware Enter while editing must not copy the selected history item
    await app.keyboard.press("enter");
    expect(clip.writes.length).toBe(0);
    expect(app.shows("id:scratchpad-panel")).toBe(true);

    // Digit 0 typed into input must not copy slot [0] either
    await app.keyboard.press("0");
    expect(clip.writes.length).toBe(0);

    // After closing scratchpad, shortcuts work again
    await app.press("id:btn-scratchpad");
    expect(app.shows("id:scratchpad-panel")).toBe(false);
    await app.keyboard.press("0");
    expect(clip.writes[0]).toBe("keep this item in history");
  });
});

describe("Deep UI: Storage persistence, Clean Now, and monitoring pause race", () => {
  test("restores saved imInlineMode:false & autoMonitor:false; toggles persist to Storage and re-clean live", async () => {
    const clip = { text: "  **bold** and `code`", writes: [] as string[] };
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
      modules: clipboardModules(clip),
    });

    await app.clock!.runFor(500);
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 0/10");
    // Monitoring restored as paused: pre-existing artifact must not be captured.
    expect(app.shows("id:empty-state")).toBe(true);

    // Clean Now uses restored imInlineMode=false
    await app.press("id:btn-clean-now");
    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("**bold** and `code`");

    // Toggle IM mode ON -> live re-clean + persisted alongside autoMonitor:false
    await app.press("id:switch-im-mode");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe("【bold】 and 「code」");
    const saved1 = JSON.parse(app.storage().clipboard_cleaner_nsh_settings_v1);
    expect(saved1).toEqual({ autoMonitor: false, imInlineMode: true, keepInTrayOnClose: true });

    // Resume monitoring -> persisted autoMonitor:true
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 1/10");
    const saved2 = JSON.parse(app.storage().clipboard_cleaner_nsh_settings_v1);
    expect(saved2.autoMonitor).toBe(true);
    expect(saved2.imInlineMode).toBe(true);
  });

  test("Clean Now: plain text forced clean, whitespace/empty hints, duplicate hint", async () => {
    const clip = { text: "plain **bold** single line", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "linux",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    expect(app.shows("id:empty-state")).toBe(true);

    await app.press("id:btn-clean-now");
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "plain 【bold】 single line",
    );
    expect(app.texts("id:status-flash").join("")).toContain("Cleaned current clipboard");

    await app.press("id:btn-clean-now");
    expect(app.shows("id:history-item-1")).toBe(false);
    expect(app.texts("id:status-flash").join("")).toContain("Already in history");

    clip.text = "   \n   ";
    await app.press("id:btn-clean-now");
    expect(app.texts("id:status-flash").join("")).toContain("Clipboard is empty");
    expect(app.shows("id:history-item-1")).toBe(false);

    clip.text = "";
    await app.press("id:btn-clean-now");
    expect(app.texts("id:status-flash").join("")).toContain("Clipboard is empty");
  });

  test("FINDING-P2: Clean Now on non-empty clipboard that cleans to empty must not say 'Clipboard is empty'", async () => {
    const clip = { text: "---\ntitle: only-meta\n---", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "linux",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    await app.press("id:btn-clean-now");
    // Status from monitor is "empty_cleaned"; CleanerApp maps every non-captured,
    // non-duplicate status to "Clipboard is empty". Expected message should match
    // the scratchpad path: "Cleaned output is empty".
    expect(app.shows("id:empty-state")).toBe(true);
    expect(app.texts("id:status-flash").join("")).toBe("Cleaned output is empty");
  });

  test("FINDING-P1: Pause -> Resume while baseline read is pending must not leave an orphan poll timer capturing while Paused", async () => {
    const pending: { resolve?: (v: string) => void } = {};
    let readCalls = 0;
    let clipboard = "";

    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => {
            readCalls++;
            if (readCalls === 1) {
              return new Promise<string>((resolve) => {
                pending.resolve = resolve;
              });
            }
            return clipboard;
          },
          "Clipboard.writeText": (text: string) => {
            clipboard = text;
            return "written";
          },
        },
      },
    });

    // While the first baseline read is still pending, Pause then Resume quickly.
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Paused");
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Listening");

    // Complete the first (stale) baseline read.
    pending.resolve?.("");
    await app.clock!.runFor(0);
    await app.clock!.runFor(10);

    // Now Pause for real, then put terminal-formatted text on the clipboard.
    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 0/10");

    clipboard = "  must not capture while paused";
    await app.clock!.runFor(600);
    expect(app.shows("id:empty-state")).toBe(true);
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 0/10");
  });

  test("global shortcuts m/p/c toggle scratchpad, pause monitoring (persisted), and clear history", async () => {
    const clip = { text: "", writes: [] as string[] };
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: clipboardModules(clip),
    });
    await app.clock!.runFor(250);
    clip.text = "  shortcut **item**";
    await app.clock!.runFor(250);
    expect(app.shows("id:history-item-0")).toBe(true);

    await app.keyboard.press("m");
    expect(app.shows("id:scratchpad-panel")).toBe(true);
    await app.keyboard.press("m");
    expect(app.shows("id:scratchpad-panel")).toBe(false);

    await app.keyboard.press("p");
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 1/10");
    expect(JSON.parse(app.storage().clipboard_cleaner_nsh_settings_v1).autoMonitor).toBe(false);
    await app.keyboard.press("p");
    expect(app.texts("id:status-badge").join("")).toContain("Listening · 1/10");

    await app.keyboard.press("c");
    expect(app.shows("id:empty-state")).toBe(true);
    expect(app.texts("id:status-flash").join("")).toContain("Cleared history");
  });

  test("clipboard read failures are swallowed and polling recovers after transient errors", async () => {
    let fail = true;
    let clipboard = "";
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => {
            if (fail) throw new Error("clipboard unavailable");
            return clipboard;
          },
          "Clipboard.writeText": () => "written",
        },
      },
    });
    await app.clock!.runFor(300);
    expect(app.shows("id:empty-state")).toBe(true);
    fail = false;
    clipboard = "  recovered **terminal** text";
    await app.clock!.runFor(250);
    expect(app.shows("id:history-item-0")).toBe(true);
    expect(app.texts("id:inspector-cleaned-text").join("")).toBe(
      "recovered 【terminal】 text",
    );
  });

  test("FINDING-P1b: an in-flight slow poll that resolves after Pause must be discarded (paused means paused)", async () => {
    let mode: "sync" | "pending" = "sync";
    let clipboard = "";
    const pending: Array<(v: string) => void> = [];

    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
      modules: {
        nsh: {
          "Clipboard.readText": () => {
            if (mode === "pending") {
              return new Promise<string>((resolve) => {
                pending.push(resolve);
              });
            }
            return clipboard;
          },
          "Clipboard.writeText": (text: string) => {
            clipboard = text;
            return "written";
          },
        },
      },
    });

    await app.clock!.runFor(50); // baseline read done
    mode = "pending";
    clipboard = "  slow poll text";
    await app.clock!.runFor(200); // timer poll starts and blocks on pending read
    expect(pending.length).toBe(1);

    await app.press("id:btn-toggle-monitor");
    expect(app.texts("id:status-badge").join("")).toContain("Paused");

    // Clipboard read resolves only AFTER stop() has run.
    pending[0]("  late capture while paused");
    await app.clock!.runFor(50);
    expect(app.shows("id:history-item-0")).toBe(false);
    expect(app.texts("id:status-badge").join("")).toContain("Paused · 0/10");
  });
});

describe("Deep UI: cross-platform viewport smoke", () => {
  const platforms: Array<{ name: string; width: number; height: number; wide: boolean }> = [
    { name: "macos", width: 960, height: 640, wide: true },
    { name: "windows", width: 960, height: 640, wide: true },
    { name: "linux", width: 960, height: 640, wide: true },
    { name: "ios", width: 390, height: 844, wide: false },
    { name: "android", width: 412, height: 915, wide: false },
  ];

  for (const p of platforms) {
    test(`smoke: ${p.name} ${p.width}x${p.height}`, async () => {
      const app = await open("../App.tsx", {
        platform: p.name as "macos" | "windows" | "linux" | "ios" | "android",
        width: p.width,
        height: p.height,
        clock: {},
      });
      expect(app.shows("id:app-root")).toBe(true);
      expect(app.shows("id:empty-state")).toBe(true);
      expect(app.texts("id:status-badge").join("")).toContain("Listening · 0/10");
      const footer = app.texts().join("\n").includes("NSH Parallel Edition");
      expect(footer).toBe(p.wide);
      // Scratchpad can open and preview on every platform
      await app.press("id:btn-scratchpad");
      await app.type("id:scratchpad-input", "**跨平台**");
      expect(app.texts("id:scratchpad-preview").join("")).toBe("【跨平台】");
    });
  }

  test("responsive breakpoint at 680pt toggles footer/shortcut bar on resize", async () => {
    const app = await open("../App.tsx", {
      platform: "macos",
      width: 960,
      height: 640,
      clock: {},
    });
    expect(app.texts().join("\n").includes("NSH Parallel Edition")).toBe(true);
    await app.setViewport(679, 640);
    expect(app.texts().join("\n").includes("NSH Parallel Edition")).toBe(false);
    await app.setViewport(680, 640);
    expect(app.texts().join("\n").includes("NSH Parallel Edition")).toBe(true);
  });
});
