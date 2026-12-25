/**
 * Cleaning pipeline unit tests & Golden Fixture parity suite.
 * Covers every rule and regression case from `manwithshit/clipboard-cleaner`.
 */

import { describe, expect, test } from "nsh/test";
import { clean, detectArtifacts, hasFormatArtifacts } from "../src/cleaner";

describe("Line endings, indentation & artifact detection", () => {
  test("TC-CLEAN-001: normalizes CRLF and CR then merges hard wraps", () => {
    expect(clean("hello\r\nworld\ragain")).toBe("hello world again");
  });

  test("TC-CLEAN-002: removes common 2-space indent", () => {
    expect(clean("  这是一段被 Claude Code\n  复制出来的文本")).toBe(
      "这是一段被 Claude Code 复制出来的文本",
    );
  });

  test("detects Claude continuation indent artifact", () => {
    const raw = "Codex 改得不错。5\n  个发现都是真实问题\n  ，修复方案合理";
    expect(hasFormatArtifacts(raw)).toBe(true);
    expect(detectArtifacts(raw)).toContain("continuation_indent");
  });

  test("detects box-drawing table artifact", () => {
    const raw =
      "┌────────────────────┬────────────────────┐\n" +
      "│       武将          │       武力值        │\n" +
      "├────────────────────┼────────────────────┤\n" +
      "│       关羽          │         97          │\n" +
      "└────────────────────┴────────────────────┘";
    expect(hasFormatArtifacts(raw)).toBe(true);
    expect(detectArtifacts(raw)).toContain("box_drawing");
  });

  test("detects inline box-drawing run >= 3 chars", () => {
    expect(hasFormatArtifacts("正文内容里有 ─── 这种分隔线")).toBe(true);
  });

  test("detects Claude Code ⏺ and ⎿ markers", () => {
    const raw = "⏺ 已完成任务\n⎿ 详情见日志";
    expect(hasFormatArtifacts(raw)).toBe(true);
    expect(detectArtifacts(raw)).toContain("cc_marker");
  });

  test("detects >= 3 non-blank CJK lines fallback", () => {
    const raw =
      "曹操率领八十三万大军南下\n诸葛亮舌战群儒说服东吴抗曹\n周瑜定计火烧赤壁。";
    expect(hasFormatArtifacts(raw)).toBe(true);
    expect(detectArtifacts(raw)).toContain("cjk_multiline");
  });

  test("skips clean short plain English text (ghost capture filter)", () => {
    expect(hasFormatArtifacts("hello world")).toBe(false);
    expect(detectArtifacts("hello world")).toEqual([]);
  });

  test("removes Claude continuation indent when cleaning", () => {
    const raw = "Codex 改得不错。5\n  个发现都是真实问题\n  ，修复方案合理";
    expect(clean(raw)).toBe("Codex 改得不错。5个发现都是真实问题，修复方案合理");
  });
});

describe("YAML frontmatter handling & false positive protection", () => {
  test("non-YAML content between --- delimiters is preserved", () => {
    expect(clean("---\n正文\n---")).toBe("正文");
  });

  test("indented non-YAML --- block preserves content", () => {
    expect(clean("  ---\n  正文\n  ---")).toBe("正文");
  });

  test("Chinese paragraph between --- delimiters is preserved", () => {
    const raw = "---\n妹诗社雅集，黛玉才情出众。\n贾府繁华背后暗藏衰败。\n---";
    const result = clean(raw);
    expect(result).toContain("妹诗社雅集");
    expect(result).toContain("贾府繁华");
  });

  test("real YAML frontmatter is stripped", () => {
    expect(clean("---\ntitle: foo\ndate: 2026-05-05\n---\n正文")).toBe("正文");
  });

  test("YAML frontmatter with list values is stripped", () => {
    expect(clean("---\ntitle: foo\ntags:\n  - a\n  - b\n---\n正文")).toBe(
      "正文",
    );
  });

  test("YAML frontmatter with comments is stripped", () => {
    expect(clean("---\n# 注释\ntitle: foo\n---\n正文")).toBe("正文");
  });

  test("mixed YAML and prose inside --- is NOT stripped", () => {
    const raw = "---\ntitle: foo\n这是普通段落，不是 YAML\n---\n正文";
    expect(clean(raw)).toContain("这是普通段落");
  });

  test("pseudo frontmatter with prose preserves prose", () => {
    const raw = "---title: foo\n这是普通段落\n\n正文";
    const result = clean(raw);
    expect(result).toContain("这是普通段落");
    expect(result).toContain("正文");
  });

  test("pseudo frontmatter with real YAML is stripped", () => {
    expect(clean("---title: foo\nauthor: bar\n\n正文")).toBe("正文");
  });

  test("pseudo frontmatter with spaces after dashes is stripped", () => {
    const raw = '---  title: "示例"\n    date: 2026-05-01\n    tags: [a, b]\n\n正文';
    expect(clean(raw)).toBe("正文");
  });

  test("frontmatter only stripped at start of document", () => {
    const raw = "正文开始\n\n--- some text key: value\n后续内容";
    expect(clean(raw)).toContain("正文开始");
  });

  test("unclosed frontmatter is kept", () => {
    expect(clean("---\nincomplete\nstill incomplete")).toContain("incomplete");
  });

  test("Claude prefix + tightly attached pseudo frontmatter stripped", () => {
    expect(clean("⏺ ---title: 测试\n  date: 2026-05-01\n\n正文内容")).toBe(
      "正文内容",
    );
  });

  test("leading whitespace before pseudo or standard frontmatter stripped", () => {
    expect(clean(" ---title: 文档\n  date: 2026-05-01\n\n正文")).toBe("正文");
    expect(clean("  ---\n  title: foo\n  ---\n正文")).toBe("正文");
  });

  test("non-standard AI YAML empty-value key with unindented value stripped", () => {
    const raw =
      "---\n" +
      "title: 赤壁之战\n" +
      "summary:\n" +
      "孙刘联军大破曹军\n" +
      "---\n" +
      "正文";
    expect(clean(raw)).toBe("正文");
  });
});

describe("Box-drawing & Markdown tables", () => {
  test("wrapped single-cell box table joins cleanly", () => {
    const raw = "┌────\n────┐\n│ 林黛\n玉 │\n└────\n────┘";
    expect(clean(raw)).toBe("林黛玉");
  });

  test("wrapped multi-column box table converts to narrative items", () => {
    const raw =
      "  ┌────────────────────┬────────────\n" +
      "  ────────┐\n" +
      "  │       人物          │       性格\n" +
      "            │\n" +
      "  ├────────────────────┼────────────\n" +
      "  ────────┤\n" +
      "  │       林黛玉        │\n" +
      "  多愁善感      │\n" +
      "  └────────────────────┴────────────\n" +
      "  ────────┘";
    const result = clean(raw);
    expect(result).toContain("1. 人物：林黛玉");
    expect(result).toContain("性格：多愁善感");
  });

  test("orphan pipe continuation does not become quote", () => {
    const raw = "│ 人物 │ 性格\n            │";
    expect(clean(raw)).not.toContain("〔引〕");
  });

  test("unwrapped box-drawing table converts to narrative items", () => {
    const raw =
      "┌────────────────────┬────────────────────┐\n" +
      "│       武将          │       武力值        │\n" +
      "├────────────────────┼────────────────────┤\n" +
      "│       关羽          │         97          │\n" +
      "│       张飞          │         94          │\n" +
      "└────────────────────┴────────────────────┘";
    const result = clean(raw);
    expect(result).toContain("1. 武将：关羽");
    expect(result).toContain("武力值：97");
    expect(result).toContain("2. 武将：张飞");
  });

  test("multiline box-table cells merge into logical rows", () => {
    const raw = `┌────────────┬────────────────────┬────────────────────────────┐
│    模式    │        现状        │            评价            │
├────────────┼────────────────────┼────────────────────────────┤
│            │ 有隐式三层：入口 → │                            │
│ 分层架构   │  Monitor → Cleaner │ ✅ 合理                    │
│            │  → TUI             │                            │
├────────────┼────────────────────┼────────────────────────────┤
│ 依赖注入   │ 无显式 DI，直接    │ ⚠️                         │
│            │ import             │ 可接受（工具类项目不需要） │
├────────────┼────────────────────┼────────────────────────────┤
│            │ 主线程 TUI +       │                            │
│ 线程模型   │ 后台线程轮询，通过 │ ✅ 线程安全，有锁保护      │
│            │  queue.Queue 通信  │                            │
├────────────┼────────────────────┼────────────────────────────┤
│ 防反馈循环 │ 程序复制后 1.5s    │ ✅ 设计巧妙                │
│            │ 窗口抑制           │                            │
└────────────┴────────────────────┴────────────────────────────┘`;
    const result = clean(raw);
    expect(result.split("\n\n").length - 1).toBe(3);
    expect(result).toContain("1. 模式：分层架构");
    expect(result).toContain("现状：有隐式三层：入口 → Monitor → Cleaner → TUI");
    expect(result).toContain("评价：✅ 合理");
    expect(result).toContain("2. 模式：依赖注入");
    expect(result).toContain("评价：⚠️ 可接受（工具类项目不需要）");
    expect(result).toContain("3. 模式：线程模型");
    expect(result).toContain("4. 模式：防反馈循环");
    expect(result).not.toContain("5. ");
  });

  test("split filename cells within separator groups merge into single row", () => {
    const raw = `┌────────────┬───────────────────────────┬────────────────────┐
│   原文件   │          新位置           │       新名称       │
├────────────┼───────────────────────────┼────────────────────┤
│ IMG_2795.J │ ~/Desktop/个人/01_证件与  │ 护照_测试员.JPG    │
│ PG         │ 身份/                     │                    │
├────────────┼───────────────────────────┼────────────────────┤
│ IMG_2283.J │ ~/Desktop/个人/01_证件与  │ 英国签证_测试员.JP │
│ PG         │ 身份/                     │ G                  │
├────────────┼───────────────────────────┼────────────────────┤
│ IMG_2282.J │ ~/Desktop/个人/02_签证_出 │ 集体户口_余杭五常. │
│ PG         │ 入境/                     │ JPG                │
└────────────┴───────────────────────────┴────────────────────┘`;
    const result = clean(raw);
    expect(result).toContain("1. 原文件：IMG_2795.J PG");
    expect(result).toContain("新位置：~/Desktop/个人/01_证件与 身份/");
    expect(result).toContain("新名称：护照_测试员.JPG");
    expect(result).toContain("2. 原文件：IMG_2283.J PG");
    expect(result).toContain("新名称：英国签证_测试员.JP G");
    expect(result).toContain("3. 原文件：IMG_2282.J PG");
    expect(result).toContain("新位置：~/Desktop/个人/02_签证_出 入境/");
    expect(result).toContain("新名称：集体户口_余杭五常. JPG");
    expect(result).not.toContain("4. ");
  });

  test("markdown pipe table converts to narrative items", () => {
    const raw = "| 列 A | 列 B |\n|------|------|\n| 值 1 | 值 2 |";
    expect(clean(raw)).toBe("1. 列 A：值 1\n   列 B：值 2");
  });

  test("markdown table with uneven cells & empty cells", () => {
    const raw =
      "| 功能 | 状态 | 说明 |\n" +
      "|---|---|---|\n" +
      "| 清洗 | 完成 | 支持硬换行 | 额外备注 |\n" +
      "| 监听 |  | 支持反馈抑制 |";
    expect(clean(raw)).toBe(
      "1. 功能：清洗\n" +
        "   状态：完成\n" +
        "   说明：支持硬换行 额外备注\n\n" +
        "2. 功能：监听\n" +
        "   说明：支持反馈抑制",
    );
  });

  test("single-row decorative box strips border and keeps content", () => {
    const result = clean("┌─────────┐\n│ 仅一行  │\n└─────────┘");
    expect(result).toContain("仅一行");
    expect(result).not.toContain("┌");
    expect(result).not.toContain("│");
  });

  test("quoted box table classified as table across decoration characters", () => {
    for (const decor of [">", "▎", "|", "｜"]) {
      const raw = `${decor} │ A │ B │\n${decor} │ x │ y │`;
      const result = clean(raw);
      expect(result).not.toContain("〔引");
      expect(result).toContain("1. A：x");
      expect(result).toContain("B：y");
    }
  });
});

describe("Code blocks, quotes & callouts", () => {
  test("box chars inside fenced code block are preserved verbatim", () => {
    const raw = "```\n│ foo\nbar\n```";
    const result = clean(raw);
    expect(result).toContain("│ foo");
    expect(result).toContain("bar");
    expect(result).not.toContain("│ foobar");
  });

  test("code fence closing is not swallowed by table merger", () => {
    const raw = "```\n│ data │ value │\n│ a │ b │\n```\n正文";
    const result = clean(raw);
    expect(result).toContain("│ data │ value │");
    expect(result).toContain("│ a │ b │");
    expect(result).toContain("正文");
  });

  test("table outside code block still merges", () => {
    const raw = "```\nplain code\n```\n┌────\n────┐\n│ 林黛\n玉 │\n└────\n────┘";
    const result = clean(raw);
    expect(result).toContain("plain code");
    expect(result).toContain("林黛玉");
  });

  test("decorated fenced code block preserves body", () => {
    const raw = "│ ```\n│ │ foo\n│ bar\n│ ```";
    const result = clean(raw);
    expect(result).toContain("foo");
    expect(result).toContain("bar");

    for (const decor of ["▎", "|", "｜", ">"]) {
      const r = clean(`${decor} \`\`\`\n${decor} foo\n${decor} \`\`\``);
      expect(r).toContain("foo");
    }
  });

  test("decorated code block keeps internal indentation", () => {
    const raw = "| ```python\n| def f():\n|     return 1\n| ```";
    expect(clean(raw)).toBe("def f():\n    return 1");
  });

  test("code fence strips language line and keeps inline markers literal", () => {
    expect(clean("```javascript\nconst x = 1;\n```")).toBe("const x = 1;");
    const raw = "```\n* item in code\n**not bold**\n[link](url) literal\n```";
    const result = clean(raw);
    expect(result).toContain("* item in code");
    expect(result).toContain("**not bold**");
    expect(result).toContain("[link](url) literal");
  });

  test("wrapped single-level │ quote merges continuation lines", () => {
    const raw =
      '   │ "木石前盟"指林黛玉前世为绛珠\n' +
      "  仙草，贾宝玉前世为神瑛侍\n" +
      "    │ 者，侍者曾以甘露灌溉仙草，仙\n" +
      "  草发誓下凡以泪偿还灌溉之\n" +
      "    │ 恩。";
    const result = clean(raw);
    expect(result).not.toContain("│");
    expect(result.split("〔引〕").length - 1).toBe(1);
    expect(result).toContain("神瑛侍者");
    expect(result).toContain("泪偿还灌溉之恩");
  });

  test("wrapped nested │ │ quote merges into single 〔引²〕", () => {
    const raw =
      '    │ │ "金玉良缘"指薛宝钗佩戴的金\n' +
      '  锁上刻有"不离不弃"，与\n' +
      '    │ │ 贾宝玉的通灵宝玉上的"莫失莫\n' +
      '  忘"恰好配对，被视为天作\n' +
      "    │ │ 之合。";
    const result = clean(raw);
    expect(result).not.toContain("│");
    expect(result.split("〔引²〕").length - 1).toBe(1);
    expect(result).toContain("莫失莫忘");
    expect(result).toContain("天作之合");
  });

  test("nested quotes 1..4 levels use superscript markers", () => {
    expect(clean("> 第一行，\n> 第二行。")).toBe("〔引〕第一行，第二行。");
    expect(clean("> > 第一行，\n> > 第二行。")).toBe("〔引²〕第一行，第二行。");
    expect(clean("> > > 三层第一行，\n> > > 三层第二行。")).toBe(
      "〔引³〕三层第一行，三层第二行。",
    );
    expect(clean("> > > > 第一，\n> > > > 第二。")).toBe("〔引⁴〕第一，第二。");
  });

  test("quote preserves inner code indentation", () => {
    const raw = '▎ def strategy():\n▎     return "空城计"';
    const lines = clean(raw).split("\n");
    expect(lines[0]).toBe("〔引〕def strategy():");
    expect(lines[1]).toBe('〔引〕    return "空城计"');
    expect(clean("> >     有 4 空格缩进的内容")).toBe(
      "〔引²〕    有 4 空格缩进的内容",
    );
  });

  test("consecutive pipe quotes keep level 1 and level 2 separated", () => {
    const raw =
      '  │ "吾乃常山赵子龙也！"\n' +
      "  │  ——赵云长坂坡七进七出\n" +
      "  │ │ 此战斩敌五十余，救出幼主阿斗\n" +
      '  │ │  被曹操赞叹"真虎将也"';
    const result = clean(raw);
    expect(result).not.toContain("│");
    expect(result).toContain("〔引〕");
    expect(result).toContain("〔引²〕");
    for (const line of result.split("\n")) {
      expect(line.includes("〔引〕") && line.includes("〔引²〕")).toBe(false);
    }
  });

  test("quote followed by list does not swallow list item", () => {
    expect(clean("│ 这是引用文本\n- 这是独立列表项")).toContain(
      "- 这是独立列表项",
    );
  });

  test("Obsidian callout transforms label to heading and drops bare marker", () => {
    expect(clean("[!tip] 这是一个提示")).toBe("【这是一个提示】");
    expect(clean("[!warning] 危险操作")).toBe("【危险操作】");
    expect(clean("[!info]\n正文内容")).toBe("正文内容");
    expect(clean("[!tip] 使用 `git` 命令")).toBe("【使用 「git」 命令】");

    const calloutWithContent = clean("> [!tip] 小贴士\n> 使用 `clean()` 前先备份");
    const lines = calloutWithContent.split("\n");
    expect(lines).toContain("【小贴士】");
    expect(lines.some((l) => l.includes("「clean()」") && !l.includes("小贴士"))).toBe(
      true,
    );
  });
});

describe("Lists, headings, hard wraps & IM inline transforms", () => {
  test("preserves unordered & ordered lists and merges continuations", () => {
    expect(clean("  - 第一步：读取剪贴板\n  - 第二步：清洗文本")).toBe(
      "- 第一步：读取剪贴板\n- 第二步：清洗文本",
    );
    expect(clean("  1. 打开 Ghostty\n  2. 运行工具")).toBe(
      "1. 打开 Ghostty\n2. 运行工具",
    );
    expect(
      clean("  - 这是一个很长的列表项，\n    因为终端宽度被折行了"),
    ).toBe("- 这是一个很长的列表项， 因为终端宽度被折行了");
  });

  test("preserves inline pipe, real breaks, and compresses blank lines", () => {
    expect(clean("字段 A | 字段 B | 字段 C")).toBe("字段 A | 字段 B | 字段 C");
    expect(clean("这是第一段。\n\n这是第二段。")).toBe(
      "这是第一段。\n\n这是第二段。",
    );
    expect(clean("第一段。\n\n\n\n第二段。")).toBe("第一段。\n\n第二段。");
    expect(clean("太好了！\n我们成功了。")).toBe("太好了！\n我们成功了。");
  });

  test("CJK suffix before uppercase English proper noun merges", () => {
    expect(clean("详见这个\nGitHub Issue。")).toBe("详见这个 GitHub Issue。");
    expect(clean("请调用我们的\nAPI 接口")).toBe("请调用我们的 API 接口");
    expect(clean("这是一段。\nGitHub is great.")).toBe(
      "这是一段。\nGitHub is great.",
    );
    expect(clean("end of sentence\nNew sentence starts")).toBe(
      "end of sentence\nNew sentence starts",
    );
  });

  test("IM inline transforms: code, bold, italic, link, heading", () => {
    expect(clean("使用 `useState` hook 来管理状态")).toBe(
      "使用 「useState」 hook 来管理状态",
    );
    expect(clean("正则是 `\\*\\*([^*]+)\\*\\*` 这样的")).toContain(
      "「\\*\\*([^*]+)\\*\\*」",
    );
    expect(clean("**注意**：这一步不能省")).toBe("【注意】：这一步不能省");
    expect(clean("__重要__内容")).toContain("【重要】");
    expect(clean("这是 *斜体* 文字")).toBe("这是 斜体 文字");
    expect(clean("这是 _斜体_ 文字")).toBe("这是 斜体 文字");
    expect(clean("**粗体** 与 *斜体* 共存")).toBe("【粗体】 与 斜体 共存");
    expect(clean("a * b * c 是数学表达式")).toContain("*");
    expect(
      clean("参考 [官方文档](https://example.com/docs) 了解详情"),
    ).toBe("参考 官方文档 (https://example.com/docs) 了解详情");
    expect(clean("## 标题 ##")).toBe("【标题】");
    expect(clean("## 这是 **重点** 标题")).toBe("【这是 【重点】 标题】");
    expect(
      clean("使用 `npm install` 安装 **依赖**，参考 [官方文档](https://npmjs.com)"),
    ).toBe(
      "使用 「npm install」 安装 【依赖】，参考 官方文档 (https://npmjs.com)",
    );
  });

  test("imInline: false preserves Markdown formatting while fixing wraps & indent", () => {
    const raw = "  ## 标题\n\n  使用 `git commit` 和 **粗体**，\n  继续这一行。\n\n  ```ts\n  const a = 1;\n  ```";
    const result = clean(raw, { imInline: false });
    expect(result).toContain("## 标题");
    expect(result).toContain("`git commit`");
    expect(result).toContain("**粗体**");
    expect(result).toContain("```ts");
    expect(result).toContain("继续这一行。");
  });

  test("empty / whitespace-only input returns empty string", () => {
    expect(clean("")).toBe("");
    expect(clean("   ")).toBe("");
    expect(clean("\n\n\n")).toBe("");
  });
});

describe("Golden Fixtures parity (all 9 fixtures from manwithshit/clipboard-cleaner)", () => {
  const GOLDEN_CASES: Array<{ name: string; input: string; expected: string }> = [
    {
      name: "chinese_wrap",
      input: "这是一段因为终端宽度太窄而被\n强行折断的中文句子",
      expected: "这是一段因为终端宽度太窄而被强行折断的中文句子",
    },
    {
      name: "claude_code_block",
      input:
        '  下面是命令：\n\n  ```python\n  def hello():\n      print("hello")\n  ```',
      expected: '下面是命令：\n\ndef hello():\n    print("hello")',
    },
    {
      name: "claude_list",
      input: "  - 第一步：读取剪贴板\n  - 第二步：清洗文本\n  - 第三步：复制结果",
      expected: "- 第一步：读取剪贴板\n- 第二步：清洗文本\n- 第三步：复制结果",
    },
    {
      name: "claude_paragraph",
      input:
        "  这是一段被 Claude Code\n  复制出来的文本，带有 2 空格缩进\n  和硬换行问题",
      expected:
        "这是一段被 Claude Code 复制出来的文本，带有 2 空格缩进和硬换行问题",
    },
    {
      name: "english_wrap",
      input:
        "This sentence was wrapped by the\nterminal renderer and needs to be\njoined back into a single line.",
      expected:
        "This sentence was wrapped by the terminal renderer and needs to be joined back into a single line.",
    },
    {
      name: "frontmatter_false_positive",
      input: "---\n正文\n---\n",
      expected: "正文",
    },
    {
      name: "quote_bar",
      input: "| 这是一段引用样式文本\n| 第二行继续",
      expected: "〔引〕这是一段引用样式文本第二行继续",
    },
    {
      name: "wrapped_box_table",
      input: "┌────\n────┐\n│ 林黛\n玉 │\n└────\n────┘\n",
      expected: "林黛玉",
    },
    {
      name: "wrapped_box_table_multicol",
      input:
        "  ┌────────────────────┬────────────\n" +
        "  ────────┐\n" +
        "  │       人物          │       性格\n" +
        "            │\n" +
        "  ├────────────────────┼────────────\n" +
        "  ────────┤\n" +
        "  │       林黛玉        │\n" +
        "  多愁善感      │\n" +
        "  │       薛宝钗        │\n" +
        "  温婉端庄      │\n" +
        "  └────────────────────┴────────────\n" +
        "  ────────┘\n",
      expected: "1. 人物：林黛玉\n   性格：多愁善感\n\n2. 人物：薛宝钗\n   性格：温婉端庄",
    },
  ];

  for (const tc of GOLDEN_CASES) {
    test(`golden fixture: ${tc.name}`, () => {
      expect(clean(tc.input).trim()).toBe(tc.expected);
    });
  }
});
