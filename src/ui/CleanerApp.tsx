import {
  Clipboard,
  Scroll,
  Storage,
  Text,
  View,
  cleanup,
  computed,
  effect,
  keymap,
  signal,
  windowSize,
} from "nsh";
import { Button, DiffView, Input, Switch, Tab, Tabs } from "nsh/base";
import {
  Application,
  Menu,
  Tray,
  currentWindow,
  isAvailable as isDesktopAvailable,
  type MenuItem,
  type WindowRef,
} from "nsh/desktop";
import { clean } from "../cleaner";
import {
  CLIPBOARD_POLL_INTERVAL_MS,
  ClipboardMonitor,
  MAX_HISTORY,
} from "../state";
import {
  DEFAULT_SETTINGS,
  type CleanerSettings,
  type ClipboardEntry,
  type InspectorTab,
} from "../types";
import {
  artifactLabel,
  formatStats,
  multiLinePreview,
  singleLinePreview,
} from "./format";

const SETTINGS_STORAGE_KEY = "clipboard_cleaner_nsh_settings_v1";
const STATUS_FLASH_MS = 3000;

export function CleanerApp() {
  const entries = signal<ClipboardEntry[]>([]);
  const selectedIndex = signal(0);
  const activeTab = signal<InspectorTab>("clean");
  const isMonitoring = signal(DEFAULT_SETTINGS.autoMonitor);
  const imInlineMode = signal(DEFAULT_SETTINGS.imInlineMode);
  const keepInTrayOnClose = signal(DEFAULT_SETTINGS.keepInTrayOnClose);
  const showScratchpad = signal(false);
  const scratchpadRaw = signal("");
  const statusFlash = signal<string | null>(null);

  let statusTimer: number | undefined;
  let mainWindow: WindowRef | null = null;

  if (isDesktopAvailable) {
    try {
      mainWindow = currentWindow();
    } catch {
      mainWindow = null;
    }
  }

  function flashStatus(msg: string) {
    statusFlash.set(msg);
    if (statusTimer !== undefined) {
      clearTimeout(statusTimer);
    }
    statusTimer = setTimeout(() => {
      statusFlash.set(null);
      statusTimer = undefined;
    }, STATUS_FLASH_MS);
  }

  function syncEntriesFromStore() {
    const snap = monitor.store.snapshot();
    entries.set(snap);
    const cur = selectedIndex();
    if (snap.length === 0) {
      selectedIndex.set(0);
    } else if (cur >= snap.length) {
      selectedIndex.set(snap.length - 1);
    }
  }

  function effectiveCleaned(entry: ClipboardEntry): string {
    return clean(entry.raw, { imInline: imInlineMode() });
  }

  const monitor = new ClipboardMonitor({
    adapter: Clipboard,
    pollIntervalMs: CLIPBOARD_POLL_INTERVAL_MS,
    getCleanOptions: () => ({ imInline: imInlineMode() }),
    onCapture: () => {
      syncEntriesFromStore();
      selectedIndex.set(0);
      flashStatus("Captured new terminal text");
    },
    onError: () => {
      // Clipboard temporarily unavailable; keep polling silently
    },
  });

  const selectedEntry = computed<ClipboardEntry | null>(() => {
    const list = entries();
    const idx = selectedIndex();
    return idx >= 0 && idx < list.length ? list[idx] : null;
  });

  const selectedCleanedText = computed<string>(() => {
    const entry = selectedEntry();
    return entry ? effectiveCleaned(entry) : "";
  });

  const scratchpadCleaned = computed<string>(() => {
    const raw = scratchpadRaw();
    return raw.trim() ? clean(raw, { imInline: imInlineMode() }) : "";
  });

  const isWide = computed(() => windowSize().width >= 680);

  async function persistSettings() {
    const payload: CleanerSettings = {
      autoMonitor: isMonitoring(),
      imInlineMode: imInlineMode(),
      keepInTrayOnClose: keepInTrayOnClose(),
    };
    try {
      await Storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage failures in restricted sandboxes
    }
  }

  async function loadSettings() {
    try {
      const raw = await Storage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<CleanerSettings>;
      if (typeof parsed.imInlineMode === "boolean") {
        imInlineMode.set(parsed.imInlineMode);
      }
      if (typeof parsed.keepInTrayOnClose === "boolean") {
        keepInTrayOnClose.set(parsed.keepInTrayOnClose);
      }
      if (typeof parsed.autoMonitor === "boolean") {
        isMonitoring.set(parsed.autoMonitor);
      }
    } catch {
      // Ignore malformed saved state
    }
  }

  async function copySlot(index: number) {
    const item = monitor.store.getItem(index);
    if (!item) {
      flashStatus(`No item [${index}]`);
      return;
    }
    const text = effectiveCleaned(item);
    try {
      await monitor.copyClean(text);
      selectedIndex.set(index);
      flashStatus(`Copied [${index}]`);
    } catch {
      flashStatus(`Failed to copy [${index}]`);
    }
  }

  async function copySelected(rawMode = false) {
    const entry = selectedEntry();
    if (!entry) {
      flashStatus("Nothing selected");
      return;
    }
    const text = rawMode ? entry.raw : effectiveCleaned(entry);
    try {
      await monitor.copyClean(text);
      flashStatus(
        rawMode
          ? `Copied raw [${selectedIndex()}]`
          : `Copied [${selectedIndex()}]`,
      );
    } catch {
      flashStatus("Copy failed");
    }
  }

  async function cleanCurrentClipboardNow() {
    const res = await monitor.captureCurrentNow();
    if (res.status === "captured") {
      syncEntriesFromStore();
      selectedIndex.set(0);
      flashStatus("Cleaned current clipboard");
    } else if (res.status === "duplicate") {
      flashStatus("Already in history");
    } else if (res.status === "empty_cleaned") {
      flashStatus("Cleaned output is empty");
    } else {
      flashStatus("Clipboard is empty");
    }
  }

  function clearHistory() {
    monitor.store.clear();
    syncEntriesFromStore();
    flashStatus("Cleared history");
  }

  function removeItem(index: number) {
    const prevSelected = selectedIndex();
    if (monitor.store.removeAt(index)) {
      if (index < prevSelected) {
        selectedIndex.set(Math.max(0, prevSelected - 1));
      }
      syncEntriesFromStore();
      flashStatus(`Removed [${index}]`);
    }
  }

  function toggleMonitoring() {
    const next = !isMonitoring();
    isMonitoring.set(next);
    void persistSettings();
    flashStatus(next ? "Monitoring resumed" : "Monitoring paused");
  }

  function setImMode(checked: boolean) {
    imInlineMode.set(checked);
    void persistSettings();
    flashStatus(checked ? "IM inline format: ON" : "IM inline format: OFF");
  }

  function moveSelection(delta: number) {
    const len = entries().length;
    if (len === 0) return;
    const next = Math.max(0, Math.min(len - 1, selectedIndex() + delta));
    selectedIndex.set(next);
  }

  function cycleInspectorTab() {
    const order: InspectorTab[] = ["clean", "diff", "raw"];
    const nextIdx = (order.indexOf(activeTab()) + 1) % order.length;
    activeTab.set(order[nextIdx]);
  }

  async function copyScratchpad() {
    const cleaned = scratchpadCleaned();
    if (!cleaned) {
      flashStatus("Scratchpad is empty");
      return;
    }
    try {
      await monitor.copyClean(cleaned);
      flashStatus("Copied cleaned scratchpad");
    } catch {
      flashStatus("Copy failed");
    }
  }

  function saveScratchpadToHistory() {
    const raw = scratchpadRaw();
    if (!raw.trim()) {
      flashStatus("Scratchpad is empty");
      return;
    }
    const res = monitor.ingest(raw, "manual", true);
    if (res.status === "captured") {
      syncEntriesFromStore();
      selectedIndex.set(0);
      flashStatus("Saved to history [0]");
    } else if (res.status === "duplicate") {
      flashStatus("Already in history");
    } else {
      flashStatus("Cleaned output is empty");
    }
  }

  // Load persisted preferences once on mount
  void loadSettings();

  // Start / stop clipboard poller reactively
  effect(() => {
    const enabled = isMonitoring();
    if (enabled) {
      void monitor.start();
    } else {
      monitor.stop();
    }
  });

  cleanup(() => {
    monitor.stop();
    if (statusTimer !== undefined) {
      clearTimeout(statusTimer);
    }
  });

  // Desktop window lifecycle, system tray, and application menu
  if (isDesktopAvailable) {
    effect(() => {
      Application.setQuitMode(keepInTrayOnClose() ? "explicit" : "platform");
    });

    if (mainWindow) {
      const win = mainWindow;
      win.set({
        title: "Clipboard Cleaner",
        minSize: { width: 520, height: 420 },
      });

      const stopCloseListener = win.on("closePress", () => {
        if (keepInTrayOnClose()) {
          win.hide();
        } else {
          win.close();
        }
      });

      effect(() => {
        win.set({ closeOnPress: !keepInTrayOnClose() });
      });

      const stopReopen = Application.on("reopen", () => {
        win.focus();
      });

      cleanup(() => {
        stopCloseListener();
        stopReopen();
      });
    }

    effect(() => {
      const list = entries();
      const monitoring = isMonitoring();
      const imMode = imInlineMode();
      const count = list.length;

      const historyMenuItems: MenuItem[] =
        count > 0
          ? list.map((item, idx) => ({
              label: `[${idx}] ${singleLinePreview(effectiveCleaned(item), 48)}`,
              onSelect: () => {
                void copySlot(idx);
              },
            }))
          : [{ label: "No captured items yet", disabled: true }];

      Tray.set({
        tooltip: monitoring
          ? `Clipboard Cleaner — Listening (${count}/${MAX_HISTORY})`
          : `Clipboard Cleaner — Paused (${count}/${MAX_HISTORY})`,
        title: [{ text: monitoring ? `CC ${count}` : "CC ⏸" }],
        onClick: () => {
          mainWindow?.focus();
        },
        menu: [
          {
            label: monitoring
              ? `Listening (${count}/${MAX_HISTORY})`
              : `Paused (${count}/${MAX_HISTORY})`,
            disabled: true,
          },
          { type: "separator" },
          ...historyMenuItems,
          { type: "separator" },
          {
            label: "Clean Current Clipboard Now",
            onSelect: () => {
              void cleanCurrentClipboardNow();
            },
          },
          {
            label: monitoring ? "Pause Monitoring" : "Resume Monitoring",
            onSelect: () => toggleMonitoring(),
          },
          {
            label: "IM Inline Format (「code」 / 【bold】)",
            checked: imMode,
            onSelect: () => setImMode(!imMode),
          },
          {
            label: "Show Window",
            onSelect: () => {
              mainWindow?.focus();
            },
          },
          {
            label: "Clear History",
            disabled: count === 0,
            onSelect: () => clearHistory(),
          },
          { type: "separator" },
          {
            label: "Quit Clipboard Cleaner",
            role: "quit",
          },
        ],
      });

      Menu.setApplicationMenu([
        {
          label: "Clipboard Cleaner",
          submenu: [
            { role: "about" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "showAll" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "Edit",
          submenu: [
            { role: "undo" },
            { role: "redo" },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ],
        },
        {
          label: "Cleaner",
          submenu: [
            {
              label: "Clean Current Clipboard Now",
              shortcut: "mod+shift+c",
              onSelect: () => {
                void cleanCurrentClipboardNow();
              },
            },
            {
              label: monitoring ? "Pause Monitoring" : "Resume Monitoring",
              shortcut: "mod+p",
              onSelect: () => toggleMonitoring(),
            },
            {
              label: "Toggle Scratchpad",
              shortcut: "mod+m",
              onSelect: () => showScratchpad.update((v) => !v),
            },
            {
              label: "Clear History",
              shortcut: "mod+backspace",
              disabled: count === 0,
              onSelect: () => clearHistory(),
            },
          ],
        },
      ]);
    });

    cleanup(() => {
      Tray.set(null);
    });
  }

  // Keyboard shortcuts (inactive while typing inside scratchpad input)
  const keyBindings: Record<string, () => void> = {
    j: () => moveSelection(1),
    down: () => moveSelection(1),
    k: () => moveSelection(-1),
    up: () => moveSelection(-1),
    enter: () => {
      void copySelected(false);
    },
    c: () => clearHistory(),
    p: () => toggleMonitoring(),
    d: () => cycleInspectorTab(),
    m: () => showScratchpad.update((v) => !v),
  };

  for (let i = 0; i <= 9; i++) {
    const slot = i;
    keyBindings[String(i)] = () => {
      void copySlot(slot);
    };
  }

  keymap.bind(keyBindings, { when: "notEditing" });

  return (
    <View
      testID="app-root"
      class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Top Toolbar */}
      <View class="flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-3">
        <View class="flex-row items-center gap-3">
          <Text class="text-base font-semibold text-foreground">
            Clipboard Cleaner
          </Text>
          <View
            testID="status-badge"
            class={
              isMonitoring()
                ? "rounded-full bg-accent px-2.5 py-0.5"
                : "rounded-full bg-muted px-2.5 py-0.5"
            }
          >
            <Text
              class={
                isMonitoring()
                  ? "text-xs font-medium text-accent-foreground"
                  : "text-xs font-medium text-muted-foreground"
              }
            >
              {isMonitoring()
                ? `Listening · ${entries().length}/${MAX_HISTORY}`
                : `Paused · ${entries().length}/${MAX_HISTORY}`}
            </Text>
          </View>
          <If when={statusFlash()}>
            {(msg) => (
              <View
                testID="status-flash"
                class="rounded-md bg-secondary px-2 py-0.5"
              >
                <Text class="text-xs font-medium text-secondary-foreground">
                  {msg()}
                </Text>
              </View>
            )}
          </If>
        </View>

        <View class="flex-row flex-wrap items-center gap-2">
          <Switch
            testID="switch-im-mode"
            checked={imInlineMode()}
            onChange={(e) => setImMode(e.checked)}
            accessibilityLabel="IM Inline Format"
            class="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1"
            trackClass="h-4 w-7 rounded-full bg-muted p-0.5 checked:bg-primary"
            thumbClass="h-3 w-3 rounded-full bg-card checked:translate-x-3"
          >
            <Text class="text-xs text-foreground">IM Format</Text>
          </Switch>

          <Button
            testID="btn-clean-now"
            onPress={() => {
              void cleanCurrentClipboardNow();
            }}
            class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary active:bg-muted"
          >
            <Text class="text-xs font-medium text-foreground">Clean Now</Text>
          </Button>

          <Button
            testID="btn-scratchpad"
            selected={showScratchpad()}
            onPress={() => showScratchpad.update((v) => !v)}
            class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary selected:border-primary selected:bg-accent"
          >
            <Text class="text-xs font-medium text-foreground">Scratchpad</Text>
          </Button>

          <Button
            testID="btn-toggle-monitor"
            onPress={() => toggleMonitoring()}
            class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary"
          >
            <Text class="text-xs font-medium text-foreground">
              {isMonitoring() ? "Pause" : "Resume"}
            </Text>
          </Button>

          <Button
            testID="btn-clear"
            disabled={entries().length === 0}
            onPress={() => clearHistory()}
            class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary disabled:opacity-40"
          >
            <Text class="text-xs font-medium text-destructive">Clear</Text>
          </Button>
        </View>
      </View>

      {/* Collapsible Manual Scratchpad */}
      <If when={showScratchpad()}>
        <View
          testID="scratchpad-panel"
          class="gap-2 border-b border-border bg-card/70 px-4 py-3"
        >
          <View class="flex-row items-center justify-between">
            <Text class="text-xs font-semibold text-foreground">
              Manual Clean Scratchpad (bypasses auto-capture artifact filter)
            </Text>
            <View class="flex-row items-center gap-2">
              <Button
                testID="btn-scratchpad-copy"
                disabled={!scratchpadCleaned()}
                onPress={() => {
                  void copyScratchpad();
                }}
                class="rounded-md bg-primary px-2.5 py-1 disabled:opacity-40"
              >
                <Text class="text-xs font-medium text-primary-foreground">
                  Copy Cleaned
                </Text>
              </Button>
              <Button
                testID="btn-scratchpad-save"
                disabled={!scratchpadCleaned()}
                onPress={() => saveScratchpadToHistory()}
                class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary disabled:opacity-40"
              >
                <Text class="text-xs font-medium text-foreground">
                  Save to History
                </Text>
              </Button>
              <Button
                testID="btn-scratchpad-clear"
                disabled={!scratchpadRaw()}
                onPress={() => scratchpadRaw.set("")}
                class="rounded-md border border-border bg-background px-2 py-1 hover:bg-secondary disabled:opacity-40"
              >
                <Text class="text-xs text-muted-foreground">Reset</Text>
              </Button>
            </View>
          </View>

          <View class={isWide() ? "flex-row gap-3" : "gap-2"}>
            <View class="flex-1 gap-1">
              <Text class="text-[11px] text-muted-foreground">Raw Input</Text>
              <Input
                testID="scratchpad-input"
                multiline
                value={scratchpadRaw()}
                onChange={(e) => scratchpadRaw.set(e.value)}
                placeholder="Paste any terminal or Markdown snippet here..."
                class="h-24 rounded-md border border-input bg-background p-2 text-xs text-foreground"
              />
            </View>
            <View class="flex-1 gap-1">
              <Text class="text-[11px] text-muted-foreground">
                Live Cleaned Preview
              </Text>
              <Scroll class="h-24 rounded-md border border-border bg-background p-2">
                <Text
                  testID="scratchpad-preview"
                  class="select-text text-xs text-foreground"
                >
                  {scratchpadCleaned() || "Cleaned text will appear here."}
                </Text>
              </Scroll>
            </View>
          </View>
        </View>
      </If>

      {/* Main Workspace */}
      <View class={isWide() ? "flex-1 flex-row" : "flex-1"}>
        {/* History Rail */}
        <View
          class={
            isWide()
              ? "w-80 border-r border-border bg-card/50"
              : "max-h-64 border-b border-border bg-card/50"
          }
        >
          <View class="flex-row items-center justify-between border-b border-border px-3 py-2">
            <Text class="text-xs font-semibold text-muted-foreground">
              HISTORY (KEYS 0–9)
            </Text>
            <Text class="text-xs text-muted-foreground">
              {entries().length}/{MAX_HISTORY}
            </Text>
          </View>

          <If
            when={entries().length > 0}
            else={
              <View
                testID="empty-state"
                class="flex-1 items-center justify-center gap-3 p-6"
              >
                <Text class="text-center text-sm font-medium text-foreground">
                  Waiting for terminal clipboard text
                </Text>
                <Text class="text-center text-xs text-muted-foreground">
                  Copy text from Claude Code, Ghostty, or any terminal. Clean
                  everyday copies are ignored automatically.
                </Text>
                <View class="flex-row gap-2 pt-1">
                  <Button
                    testID="btn-empty-clean-now"
                    onPress={() => {
                      void cleanCurrentClipboardNow();
                    }}
                    class="rounded-md bg-primary px-3 py-1.5"
                  >
                    <Text class="text-xs font-medium text-primary-foreground">
                      Clean Clipboard Now
                    </Text>
                  </Button>
                  <Button
                    testID="btn-empty-scratchpad"
                    onPress={() => showScratchpad.set(true)}
                    class="rounded-md border border-border bg-background px-3 py-1.5"
                  >
                    <Text class="text-xs font-medium text-foreground">
                      Scratchpad
                    </Text>
                  </Button>
                </View>
              </View>
            }
          >
            <Scroll testID="history-list" class="flex-1" contentClass="p-2 gap-1.5">
              <Each of={entries()} key={(item) => item.id}>
                {(item, index) => (
                  <View
                    testID={`history-item-${index()}`}
                    onPress={() => selectedIndex.set(index())}
                    role="button"
                    class={
                      selectedIndex() === index()
                        ? "gap-1.5 rounded-lg border border-primary bg-accent/60 p-2.5"
                        : "gap-1.5 rounded-lg border border-border bg-card p-2.5 hover:bg-secondary/60"
                    }
                  >
                    <View class="flex-row items-center justify-between gap-2">
                      <View class="flex-row items-center gap-1.5">
                        <View class="rounded bg-secondary px-1.5 py-0.5">
                          <Text class="font-mono text-[11px] font-semibold text-foreground">
                            [{index()}]
                          </Text>
                        </View>
                        <Text class="text-[11px] text-muted-foreground">
                          {formatStats(item().raw, effectiveCleaned(item()))}
                        </Text>
                      </View>

                      <View class="flex-row items-center gap-1">
                        <Button
                          testID={`copy-item-${index()}`}
                          onPress={() => {
                            void copySlot(index());
                          }}
                          class="rounded border border-border bg-background px-2 py-0.5 hover:bg-primary hover:border-primary"
                        >
                          <Text class="text-[11px] font-medium text-foreground">
                            Copy
                          </Text>
                        </Button>
                        <Button
                          testID={`remove-item-${index()}`}
                          accessibilityLabel={`Remove item ${index()}`}
                          onPress={() => removeItem(index())}
                          class="rounded px-1.5 py-0.5 hover:bg-secondary"
                        >
                          <Text class="text-xs text-muted-foreground">×</Text>
                        </Button>
                      </View>
                    </View>

                    <Text class="line-clamp-2 text-xs text-foreground">
                      {multiLinePreview(effectiveCleaned(item()))}
                    </Text>

                    <If when={item().artifacts.length > 0}>
                      <View class="flex-row flex-wrap gap-1">
                        <Each of={item().artifacts.slice(0, 3)}>
                          {(tag) => (
                            <View class="rounded bg-muted px-1.5 py-0.5">
                              <Text class="text-[10px] text-muted-foreground">
                                {artifactLabel(tag())}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                  </View>
                )}
              </Each>
            </Scroll>
          </If>
        </View>

        {/* Right Inspector Pane */}
        <View class="flex-1 bg-background">
          <If
            when={selectedEntry()}
            else={
              <View class="flex-1 items-center justify-center p-8">
                <Text class="text-sm text-muted-foreground">
                  Select a captured item to inspect cleaned text or view diff.
                </Text>
              </View>
            }
          >
            {(entry) => (
              <View class="flex-1">
                {/* Inspector Subheader */}
                <View class="flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2">
                  <Tabs
                    orientation="horizontal"
                    class="flex-row gap-1 rounded-md bg-muted p-0.5"
                    accessibilityLabel="Inspector view"
                  >
                    <Tab
                      testID="tab-clean"
                      selected={activeTab() === "clean"}
                      onPress={() => activeTab.set("clean")}
                      class="rounded px-2.5 py-1 selected:bg-card"
                    >
                      <Text class="text-xs font-medium text-foreground">
                        Cleaned
                      </Text>
                    </Tab>
                    <Tab
                      testID="tab-diff"
                      selected={activeTab() === "diff"}
                      onPress={() => activeTab.set("diff")}
                      class="rounded px-2.5 py-1 selected:bg-card"
                    >
                      <Text class="text-xs font-medium text-foreground">
                        Diff
                      </Text>
                    </Tab>
                    <Tab
                      testID="tab-raw"
                      selected={activeTab() === "raw"}
                      onPress={() => activeTab.set("raw")}
                      class="rounded px-2.5 py-1 selected:bg-card"
                    >
                      <Text class="text-xs font-medium text-foreground">
                        Raw
                      </Text>
                    </Tab>
                  </Tabs>

                  <View class="flex-row items-center gap-2">
                    <Text class="text-xs text-muted-foreground">
                      {formatStats(entry().raw, selectedCleanedText())}
                    </Text>
                    <Button
                      testID="btn-copy-raw"
                      onPress={() => {
                        void copySelected(true);
                      }}
                      class="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-secondary"
                    >
                      <Text class="text-xs font-medium text-foreground">
                        Copy Raw
                      </Text>
                    </Button>
                    <Button
                      testID="btn-copy-selected"
                      onPress={() => {
                        void copySelected(false);
                      }}
                      class="rounded-md bg-primary px-3 py-1 active:bg-primary/90"
                    >
                      <Text class="text-xs font-medium text-primary-foreground">
                        Copy Cleaned
                      </Text>
                    </Button>
                  </View>
                </View>

                {/* Inspector Content */}
                <If when={activeTab() === "clean"}>
                  <Scroll class="flex-1 p-4">
                    <View class="rounded-lg border border-border bg-card p-4">
                      <Text
                        testID="inspector-cleaned-text"
                        class="select-text text-sm leading-6 text-foreground"
                      >
                        {selectedCleanedText()}
                      </Text>
                    </View>
                  </Scroll>
                </If>

                <If when={activeTab() === "diff"}>
                  <View testID="inspector-diff" class="flex-1 p-3">
                    <DiffView
                      oldValue={entry().raw}
                      newValue={selectedCleanedText()}
                      layout={isWide() ? "split" : "unified"}
                      class="flex-1 rounded-lg border border-border bg-card"
                    />
                  </View>
                </If>

                <If when={activeTab() === "raw"}>
                  <Scroll class="flex-1 p-4">
                    <View class="rounded-lg border border-border bg-card p-4">
                      <Text
                        testID="inspector-raw-text"
                        class="select-text font-mono text-xs leading-5 text-foreground"
                      >
                        {entry().raw}
                      </Text>
                    </View>
                  </Scroll>
                </If>
              </View>
            )}
          </If>
        </View>
      </View>

      {/* Subtle Keyboard Shortcut Bar */}
      <If when={isWide()}>
        <View class="flex-row items-center justify-between border-t border-border bg-card px-4 py-1.5">
          <Text class="font-mono text-[11px] text-muted-foreground">
            0–9 Copy · ↑↓/jk Select · Enter Copy Selected · D Diff · M Scratchpad · P Pause · C Clear
          </Text>
          <Text class="font-mono text-[11px] text-muted-foreground">
            NSH Parallel Edition
          </Text>
        </View>
      </If>
    </View>
  );
}
