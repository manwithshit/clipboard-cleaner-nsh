# Clipboard Cleaner (NSH Parallel Edition)

**English** · [中文](README.zh-CN.md)

> Cross-platform native edition of **[`manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner)** built with [Native Shell (`longbridge/nsh`)](https://github.com/longbridge/nsh). Auto-cleans Claude Code / Ghostty / terminal copy-paste formatting artifacts (hard wraps, 2-space indents, quote bars, ASCII/box tables, YAML frontmatter) into paste-ready text for IMs, notes, and PRs.

## Parallel Development Repository Notice

This repository (`manwithshit/clipboard-cleaner-nsh`) is the **parallel cross-platform NSH native edition**, developed independently so the mature original Python TUI repository stays completely untouched:

- **Original Python TUI Edition (macOS / Ghostty, stable & untouched)**: [`https://github.com/manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner)
- **Parallel NSH Native Edition (this repo — macOS / Windows / Linux / Web / Mobile / TUI)**: [`https://github.com/manwithshit/clipboard-cleaner-nsh`](https://github.com/manwithshit/clipboard-cleaner-nsh)

| Dimension | Original Edition (`clipboard-cleaner`) | Parallel NSH Edition (`clipboard-cleaner-nsh`) |
|---|---|---|
| Runtime | Python 3.9+ (`curses` + `pyperclip`) | Native Shell (`nsh` 0.11+, Rust core + ~87 KB QuickJS bytecode) |
| Platforms | macOS terminal pane (Ghostty / iTerm2) | macOS (AppKit), Windows (Win32), Linux (GTK 4), Web, iOS/Android, Terminal TUI |
| UI Surface | Terminal TUI list (`0–9` copy) | Native split-pane UI + System Tray menu + `DiffView` + Manual Scratchpad |
| Cleaning Engine | `clipboard_cleaner/cleaner/pipeline.py` | 1:1 behavioral parity in [`src/cleaner/pipeline.ts`](src/cleaner/pipeline.ts) (verified against all 9 Golden Fixtures + differential parity tests) |
| IM Format Toggle | Always on (`「code」`, `【bold】`) | On by default (100% parity) + live toggle to keep inline Markdown & code fences |

## Highlights

- **1:1 Conservative Cleaning Parity**: Strips terminal 2-space common indents, Claude Code continuation indents, CJK/English hard line wraps, `⏺`/`⎿` output markers, quote bars (supporting arbitrary nesting depth `〔引〕`, `〔引²〕` … `〔引ⁿ〕`), Obsidian callouts, YAML frontmatter (with non-YAML false-positive protection), and converts Markdown & box-drawing tables (`┌─┬─┐`) into clean numbered items.
- **Ghost-Capture Filter**: Automatically ignores clean everyday clipboard copies (e.g., voice input or normal chat snippets) and only captures text with terminal formatting fingerprints.
- **Zero-Bounce Feedback Suppression & Pause Safety**: Copying cleaned items back to the clipboard never bounces back into history; pause/resume transitions use epoch-token cancellation so no stale polls or orphan timers ever capture while paused.
- **Built-in Diff Inspector & Manual Scratchpad**: Compare **Cleaned / Diff / Raw** side by side, toggle `IM Format` live, or paste any plain text into the Scratchpad / click **Clean Now** to force-clean without artifact filtering.
- **Desktop Tray + Full Keyboard Control**: Runs cleanly in the system tray when closed (`keepInTrayOnClose`), with adaptive single-column layout below `680pt` for compact windows and mobile viewports.

## Cleaning Example

**Input** (copied from Claude Code):

```text
  ## Steps

  Use `git commit` to commit, and **don't** skip the hooks.
  See the [docs](https://git-scm.com).
```

**Output** (`IM Format: ON`, default):

```text
【Steps】

Use 「git commit」 to commit, and 【don't】 skip the hooks.
See the docs (https://git-scm.com).
```

> **Note on `IM Format: OFF`**: Preserves inline Markdown markers (`` `code` ``, `**bold**`, `*italic*`, `[text](url)`, `## heading`) and code fences (` ``` ` / `~~~`), while block-level terminal cleanup (hard-wrap merging, quote decoration → `〔引〕`, Markdown/box tables → numbered items) continues to apply.

Full rule specification: [`docs/CLEANING_RULES.md`](docs/CLEANING_RULES.md).

## Quick Start

### 1. Install Native Shell (`nsh`)

```bash
curl -fsSL https://nsh.dev/install.sh | sh
```

### 2. Clone & Run

```bash
git clone https://github.com/manwithshit/clipboard-cleaner-nsh.git
cd clipboard-cleaner-nsh
nsh dev
```

### 3. Type Check, Test & Release Build

```bash
nsh check
nsh test
nsh build --release
```

## Keyboard Shortcuts

Active whenever the Scratchpad text input is not focused (`when: "notEditing"`):

| Key | Action |
|---|---|
| `0` – `9` | Copy history slot `[0]`–`[9]` to clipboard |
| `↑` / `k` | Select previous item |
| `↓` / `j` | Select next item |
| `Enter` | Copy currently selected item |
| `d` | Cycle inspector tab (`Cleaned` → `Diff` → `Raw`) |
| `m` | Toggle manual Scratchpad |
| `p` | Pause / resume background clipboard monitoring |
| `c` | Clear history |

## Architecture & Verification

- **Architecture overview**: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Cleaning rules reference**: [`docs/CLEANING_RULES.md`](docs/CLEANING_RULES.md)
- **Independent QA cross-test report**: [`docs/TEST_REPORT_DEEPSEEK.md`](docs/TEST_REPORT_DEEPSEEK.md)
- **Test coverage**: **163 automated tests** (`tests/cleaner.test.ts`, `tests/history.test.ts`, `tests/app.test.tsx`, `tests/independent-adversarial.test.tsx`, and independent cross-test suite `tests/deepseek-cross.test.tsx`), plus live Python-vs-TypeScript differential parity checks with **0 mismatches**.

## License

[MIT](LICENSE)
