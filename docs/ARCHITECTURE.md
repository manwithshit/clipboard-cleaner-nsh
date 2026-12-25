# Clipboard Cleaner (NSH Parallel Edition) — Architecture

> Parallel cross-platform native edition of [`manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner), built with [Native Shell (`longbridge/nsh`)](https://github.com/longbridge/nsh).

## Why a Parallel NSH Edition?

The original [`manwithshit/clipboard-cleaner`](https://github.com/manwithshit/clipboard-cleaner) is a mature, battle-tested Python + `curses` TUI panel for macOS / Ghostty users. Rather than overwriting that proven workflow, this parallel edition brings the exact same conservative cleaning engine to a zero-dependency cross-platform native app:

| Dimension | Original Edition (`clipboard-cleaner`) | Parallel NSH Edition (`clipboard-cleaner-nsh`) |
|---|---|---|
| Runtime | Python 3.9+ (`curses` + `pyperclip`) | Native Shell (`nsh` 0.11+, Rust core + QuickJS bytecode) |
| Platforms | macOS terminal pane (Ghostty / iTerm2) | macOS (AppKit), Windows (Win32), Linux (GTK 4), Web, Mobile, Terminal TUI |
| UI Surface | Terminal TUI list (`0–9` copy) | Native split-pane desktop UI + System Tray menu + `DiffView` + Manual Scratchpad |
| Inline Format Mode | Always IM mode (`「code」`, `【bold】`) | IM mode on by default (100% parity) + live toggle for inline Markdown & code-fence preservation (block-level hard-wrap, quote, and table cleanup always run) |
| Cleaning Engine | `clipboard_cleaner/cleaner/pipeline.py` | 1:1 behavioral parity port in `src/cleaner/pipeline.ts` (verified against all 9 Golden Fixtures + differential parity tests) |

## Module Structure

```text
clipboard-cleaner-nsh/
├── nsh.json                     # App metadata, theme tokens, capabilities (clipboard, application)
├── App.tsx                      # Entry point mounting CleanerApp
├── src/
│   ├── types.ts                 # Shared types (ClipboardEntry, ArtifactKind, CleanerSettings)
│   ├── cleaner/
│   │   ├── index.ts             # Public API: clean, detectArtifacts, hasFormatArtifacts
│   │   └── pipeline.ts          # Conservative cleaning pipeline (1:1 parity with Python pipeline.py)
│   ├── state/
│   │   ├── hash.ts              # Pure-TS deterministic UTF-8 SHA-256 hex digest
│   │   ├── history.ts           # Bounded 10-slot dedup store + 1.5s program-copy suppression
│   │   └── monitor.ts           # 200ms clipboard poller, baseline init, error resilience, manual capture
│   └── ui/
│       ├── CleanerApp.tsx       # Native UI, Tray, Application Menu, keymap (0-9/jk/d/m/p/c), DiffView
│       └── format.ts            # Display previews, artifact labels, line/char reduction stats
├── tests/
│   ├── fixtures/                        # Verbatim Golden Fixtures from manwithshit/clipboard-cleaner
│   ├── cleaner.test.ts                  # Core cleaning & Golden Fixture parity tests
│   ├── history.test.ts                  # HistoryStore & ClipboardMonitor tests
│   ├── app.test.tsx                     # Headless NSH UI integration tests
│   ├── independent-adversarial.test.tsx # Independent adversarial & race-condition tests
│   └── deepseek-cross.test.tsx          # Independent DeepSeek-V4.1 Flash QA cross-test suite
└── docs/
    ├── ARCHITECTURE.md
    ├── CLEANING_RULES.md
    └── TEST_REPORT_DEEPSEEK.md
```

## Key Design Decisions

1. **Pure TypeScript Core + Zero External JS Dependencies**: Both `src/cleaner/pipeline.ts` and `src/state/hash.ts` have zero npm dependencies, compile cleanly to ~86 KB QuickJS bytecode in milliseconds, and run identically across macOS, Windows, Linux, iOS, Android, Web, and Terminal TUI.
2. **Injectable Clock & Clipboard Adapter**: `HistoryStore` and `ClipboardMonitor` accept injectable `now()` and `ClipboardAdapter` interfaces, enabling deterministic headless testing with zero sleeps or OS clipboard flakiness.
3. **Feedback Loop Suppression & Pause Safety**: Programmatic copies mark a 1.5s content-hash suppression window AND sync `lastContent`, preventing cleaned text from bouncing back into history while still allowing immediate capture if the user copies different terminal output during that window. `ClipboardMonitor` uses a monotonic `runToken` epoch and deduplicated `baselinePromise` so rapid Pause/Resume transitions never leak orphan timers and in-flight slow polls resolving after Pause are safely discarded. Explicit manual `Clean Now` bypasses both the artifact filter and auto-poll suppression (while still deduplicating against active history).
4. **Desktop-First with Adaptive Layout**: Plain root + `currentWindow()` + `Tray.set()` keeps the app alive in the system tray on close (`keepInTrayOnClose`), while automatically switching to a single-column stacked layout on narrow viewports (< 680pt) or mobile targets.
5. **IM Format Toggle Scope**: Turning off `IM Format` (`imInline: false`) preserves inline Markdown markers (`**bold**`, `*italic*`, `` `code` ``, `[text](url)`, `## heading`) and code fences (` ``` ` / `~~~`), while block-level terminal cleanup (hard-wrap merging, quote decoration → `〔引〕`, Markdown/box tables → numbered items) continues to apply. History deduplication keys on both `rawHash` and `cleanedHash` computed at capture time.
