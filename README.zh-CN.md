# Clipboard Cleaner（NSH 跨平台并行版）

[English](README.md) · **中文**

> **[`manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner)** 的跨平台原生并行开发版本，基于 [Native Shell（`longbridge/nsh`）](https://github.com/longbridge/nsh) 构建。自动清洗 Claude Code / Ghostty 等终端复制出来的格式伪影（硬换行、2 空格缩进、引用竖线、ASCII/Box 表格、YAML frontmatter），输出可直接粘贴到微信、飞书、Slack、笔记和 PR 评论的干净文本。

## 并行开发版本位置说明

本仓库（`manwithshit/clipboard-cleaner-nsh`）作为**独立平行的跨平台 NSH 原生版本**维护，完全不改动原版已成熟的 Python 终端仓库：

- **原版 Python 终端版（macOS / Ghostty，稳定版保持不动）**：[`https://github.com/manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner)
- **NSH 跨平台原生并行版（本仓库 — macOS / Windows / Linux / Web / Mobile / TUI）**：[`https://github.com/manwithshit/clipboard-cleaner-nsh`](https://github.com/manwithshit/clipboard-cleaner-nsh)

| 维度 | 原版（`clipboard-cleaner`） | NSH 并行版（`clipboard-cleaner-nsh`） |
|---|---|---|
| 运行环境 | Python 3.9+（`curses` + `pyperclip`） | Native Shell（`nsh` 0.11+，Rust 内核 + ~87 KB QuickJS 字节码） |
| 支持平台 | macOS 终端窗格（Ghostty / iTerm2） | macOS (AppKit)、Windows (Win32)、Linux (GTK 4)、Web、iOS/Android、Terminal TUI |
| 界面形态 | 终端 TUI 列表（`0–9` 复制） | 原生双栏桌面界面 + 系统托盘菜单 + `DiffView` 对比 + 手动清洗草稿箱 |
| 清洗引擎 | `clipboard_cleaner/cleaner/pipeline.py` | [`src/cleaner/pipeline.ts`](src/cleaner/pipeline.ts) 1:1 行为等价移植（已通过全部 9 组 Golden Fixtures 与跨语言差分验证） |
| IM 格式开关 | 固定开启（`「code」`、`【bold】`） | 默认开启（与原版 100% 一致）+ 实时切换保留行内 Markdown 与代码围栏 |

## 核心特性

- **与原版 1:1 清洗等价**：剥离 2 空格公共缩进、Claude Code 续行缩进、中英文硬换行、`⏺`/`⎿` 气泡前缀、任意层级嵌套引用竖线（`〔引〕`、`〔引²〕` … `〔引ⁿ〕`）、Obsidian Callout、YAML frontmatter（带非 YAML 误伤保护），并将 Markdown 表格与 Box-drawing 表格（`┌─┬─┐`）转为清晰的数字条目列表。
- **幽灵捕获过滤**：仅自动捕获带有终端格式痕迹的剪贴板文本，普通输入、语音输入与其他应用复制内容不会打扰历史列表。
- **防回弹抑制与暂停安全**：点击复制清洗结果不会回弹进历史；暂停/恢复使用单调代际令牌（`runToken`）与去重基线读取，杜绝孤儿定时器与暂停后在途慢读取误入队。
- **内置对比检查器与手动草稿箱**：支持 `Cleaned` / `Diff` / `Raw` 三视图切换、实时开关 `IM Format`，也可使用 `Clean Now` 或 `Scratchpad` 强制清洗无格式痕迹的普通文本。
- **系统托盘 + 完整键盘操作**：桌面端关闭窗口默认常驻系统托盘（`keepInTrayOnClose`），宽度低于 `680pt` 时自动切换为单栏紧凑布局。

## 清洗效果示例

**输入**（从 Claude Code 复制）：

```text
  ## 步骤

  请使用 `git commit` 提交，并 **不要** 跳过 hooks。
  详见 [文档](https://git-scm.com)。
```

**输出**（默认 `IM Format: ON`）：

```text
【步骤】

请使用 「git commit」 提交，并 【不要】 跳过 hooks。
详见 文档 (https://git-scm.com)。
```

> **关于 `IM Format: OFF` 的范围说明**：关闭 `IM Format` 后，行内 Markdown 标记（`` `code` ``、`**bold**`、`*italic*`、`[文字](url)`、`## 标题`）与代码围栏（` ``` ` / `~~~`）会原样保留；块级终端噪声清理（硬换行合并、引用装饰转 `〔引〕`、表格转数字条目）仍会执行。

完整清洗规则见 [`docs/CLEANING_RULES.md`](docs/CLEANING_RULES.md)。

## 快速开始

### 1. 安装 Native Shell（`nsh`）

```bash
curl -fsSL https://nsh.dev/install.sh | sh
```

### 2. 克隆并运行

```bash
git clone https://github.com/manwithshit/clipboard-cleaner-nsh.git
cd clipboard-cleaner-nsh
nsh dev
```

### 3. 类型检查、测试与构建

```bash
nsh check
nsh test
nsh build --release
```

## 快捷键一览

在未聚焦草稿箱输入框时全局生效（`when: "notEditing"`）：

| 按键 | 功能 |
|---|---|
| `0` – `9` | 复制历史槽位 `[0]`–`[9]` 到系统剪贴板 |
| `↑` / `k` | 选择上一条 |
| `↓` / `j` | 选择下一条 |
| `Enter` | 复制当前选中条目 |
| `d` | 循环切换检查器视图（`Cleaned` → `Diff` → `Raw`） |
| `m` | 展开 / 收起手动清洗草稿箱（Scratchpad） |
| `p` | 暂停 / 恢复后台剪贴板监听 |
| `c` | 清空历史记录 |

## 架构与交叉测试验证

- **架构设计**：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **清洗规则速查**：[`docs/CLEANING_RULES.md`](docs/CLEANING_RULES.md)
- **独立 QA 交叉测试报告**：[`docs/TEST_REPORT_DEEPSEEK.md`](docs/TEST_REPORT_DEEPSEEK.md)
- **自动化验证**：共 **163 条自动化测试**（核心单测 + 独立对抗测试 + DeepSeek-V4.1 Flash 独立交叉测试套件），以及 Python 原版 vs TypeScript NSH 实时差分对拍 **0 偏差**。

## License

[MIT](LICENSE)
