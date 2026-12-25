# 独立交叉测试与评审报告（DeepSeek-V4.1 flash QA）

- 测试日期：2026-12-25
- 被测仓库：`/Users/earonwong/重要但不同步icloud/02_项目/clipboard-cleaner-nsh`
- 参考原版（只读）：`/Users/earonwong/重要但不同步icloud/02_项目/clipboard-cleaner`
- 新增独立测试套件：`tests/deepseek-cross.test.tsx`（62 条测试）
- 边界声明：原版 Python 仓库零修改；NSH 仓库的 `src/`、`App.tsx`、`nsh.json` 与已有测试文件均未修改，仅新增本测试文件与本报告。

---

## 一、运行结果（精确数字与耗时）

运行前设置：`export PATH="$HOME/.local/bin:$HOME/.nsh/bin:$HOME/.cargo/bin:$PATH"`

| 命令 | 结果 | 耗时 |
|---|---|---|
| `nsh check` | ✓ No type errors in . | — |
| `nsh test tests/deepseek-cross.test.tsx` | **62 tests: 57 passed, 5 failed** | **4.6s**（其中 2 条 P1 复现各约 2.1–2.2s，其余 < 150ms） |
| `nsh test`（全量） | **161 tests: 156 passed, 5 failed** | **4.6s** |

- 既有 99 条测试（`cleaner.test.ts` / `history.test.ts` / `app.test.tsx` / `independent-adversarial.test.tsx`）全部通过；新增套件带入 5 条**故意保留的真实失败用例**（见下），没有为了全绿而放宽断言。
- 5 条失败用例（均为真实发现）：
  1. `FINDING-P2: <br /> (with whitespace) diverges from Python exact <br>/<br/> normalization`
     - 输入：`| A | B |\n|---|---|\n| x | a<br />b |`
     - 期望（Python 实测）：`1. A：x\n   B：a<br />b`
     - 实际（TS）：`1. A：x\n   B：a；b`
  2. `FINDING-P1: Pause -> Resume while baseline read is pending must not leave an orphan poll timer capturing while Paused`
     - 状态徽章显示 `Paused · 1/10`，但剪贴板中的 `  must not capture while paused` 仍被自动捕获入历史（屏幕同时出现 `Paused · 1/10`、`Captured new terminal text`、`[0] must not capture while paused`）。
  3. `FINDING-P1b: an in-flight slow poll that resolves after Pause must be discarded (paused means paused)`
     - 暂停后才 resolve 的慢读取 `  late capture while paused` 仍被写入历史，徽章为 `Paused · 1/10`。
  4. `FINDING-P2: deleting an item above the selected row keeps the selected entry, not a shifted index`
     - 历史 `[0]=gamma, [1]=beta, [2]=alpha`，选中 `[1] beta` 后删除 `[0]`：期望仍选中 `beta`（新 `[0]`），实际 `selectedIndex` 留在 `1`，检查器跳到 `alpha`。
  5. `FINDING-P2: Clean Now on non-empty clipboard that cleans to empty must not say 'Clipboard is empty'`
     - 剪贴板为 `---\ntitle: only-meta\n---`（非空，但清洗后为空）：期望提示 `Cleaned output is empty`（与 Scratchpad 保存路径一致），实际提示 `Clipboard is empty`。

---

## 二、独立测试场景清单（`tests/deepseek-cross.test.tsx`，62 条）

### 1. 清洗管线与 Python 原版深度差分（30 条，期望值均由 Python `clean` / `has_format_artifacts` 实测生成）

| 要求域 | 覆盖场景 |
|---|---|
| Emoji / 代理对 + CJK + 英文 | `😀🚀` 与 ZWJ 家庭 emoji `👨‍👩‍👧‍👦` 混排硬换行；`中文😀\n续行` → 无空格拼接、`中文\n😀续行` → 有空格；`*斜体😀*`、`😀*x*🚀`；`API\n接口` |
| 行内标记复杂交互 | 反引号保护 `` `**bold**` `` / `` `[link](url)` `` / `` `*italic*` ``；`***bold italic***`、`**a *b* c**`、`*a **b** c*`；未闭合 `**`/`*`/`__`/`_`；`foo_bar_baz`、`_leading`、`trailing_`、`__init__`、`a_b_c`、`__dunder__`；URL 含括号 `[doc](https://x.com/(1))`；四种粗斜体组合 |
| 表格边界 | `<br>`/`<br/>` 混合、空表头回退 `列N`、`:---:`/`---:` 对齐冒号、表头行空表体、`|--|--|` 非分隔行保留、缺列补空、多列合并进末列、单列表格、`<br />` 与 `<BR>` 差分、混合 `│`/`┃`、无分隔线多行续行、引用块内 box 表格碎片、两行引用 box 表格 |
| YAML frontmatter | CRLF 换行、URL 含多个冒号、带引号含冒号 key、空 `---\n---`、中文 key、AI 空值 key + 无缩进值、伪 frontmatter 到 EOF 无空行、伪 frontmatter 非 YAML 保留正文、未闭合 frontmatter、Claude `⏺` 前缀 + 伪 frontmatter |
| 引用与 Callout | 5 层/6 层嵌套引用与上标 `〔引⁵〕`/`〔引⁶〕`；1→2→1→3→2 层级切换；引用内代码块、列表、callout；引用内 Markdown 表格（记录 Python 同款保守路径）；callout 标签含行内代码 |
| `hasFormatArtifacts`/`detectArtifacts` 边界 | 1 空格 vs 2 空格；单行 Tab 缩进（false）；首行 Tab + 续行 2 空格（true）；2 行 vs 3 行中文；单尾空格/双尾空格/Tab/Tab+空格/空格+Tab/NBSP；CRLF 下双尾空格（Python 同款 false）；`>x`、`>`、`│`、`｜x`、`▎x`；2 连 vs 3 连 box 字符；`~~~`/` ```` `/缩进 fence；`⏺`；纯空白 |
| 清空 & 超大文本 | 纯边框、纯 frontmatter、纯空白清洗为空；660 行混合终端文本输出行数 550、长度 12209、SHA-256 与 Python 完全一致（13ms） |

### 2. `imInline: false` 完整性（3 条）

- 围栏（含语言标记）、标题、粗体、斜体、链接、行内代码全部保留；
- `~~~` 围栏与代码内 `**`/`` ` `` 在两种模式下正确字面保留；
- 记录实际行为：`imInline: false` 下引用仍转 `〔引〕`、Markdown 表格仍转数字条目（块级规则未受该开关控制）。

### 3. HistoryStore / ClipboardMonitor 状态机边界（14 条）

- 15 条突发写入只保留最新 10 条、淘汰边界精确顺序、在窗内拒绝重复、被淘汰后可重新入队、再次入队挤出旧项；
- `markProgramCopy` 无参数全抑制、带文本精确哈希匹配（大小写/尾空格不等）、1499ms 抑制 / 1500ms 过期、时钟倒流 `elapsed < 0` 过期、零耗时抑制、初始未标记不抑制；
- 自定义 `maxHistory`、`removeAt` 越界；
- 慢异步 `readText` 期间并发 3 次 `pollOnce`：后 2 次立即返回 `unchanged` 且不二次读剪贴板，首个完成后仅捕获 1 次且 `inFlight` 复位；
- 未初始化时 `pollOnce` 自动建立基线并返回 `unchanged`；
- 读取异常恢复；基线读取异常使基线退化为空串后能捕获新内容；读取报错后恢复；
- 纯空白剪贴板：`pollOnce` 先记入 `lastContent` 再返回 `no_artifacts`；`captureCurrentNow` 对空白返回 `empty`；
- `captureCurrentNow` 去重、读异常 `onError`、绕过程序复制抑制（观察记录）；
- `copyClean` 抑制窗：同内容 `unchanged` / `suppressed`、窗口内外部不同内容仍捕获、过期后可重新捕获；
- 空剪贴板不重置 `lastContent`（观察记录）；
- `imInline` 切换后的去重边界：同一原文仍按 `rawHash` 去重；切换模式后缩进不同的同语义文本按新 `cleanedHash` 作为新条目入队。

### 4. NSH Headless UI 多场景交互与跨平台（15 条）

- `j`/`k`/`up`/`down` 上下边界钳制；`enter` 复制当前选中项（`[2]` 而非 `[0]`）；数字键 `0`/`1` 有效槽位；越界槽位 `5`/`9` 提示 `No item [n]` 且不写入；空历史按 `5`/`j`/`enter` 安全；
- 删尾部、删中部、删到空时 `selectedIndex` 收敛与空状态；删上方条目时的选中项漂移（失败用例）；
- Scratchpad 内输入 `0 c p d m 9` 与按 `Enter`/`0` 均不触发全局快捷键，关闭后快捷键恢复；
- 全局快捷键 `m`/`p`/`c`：切换 Scratchpad、暂停（写入 Storage `autoMonitor:false`）再恢复、清空历史；
- `Storage` 启动恢复 `imInlineMode:false` + `autoMonitor:false`：暂停期间不自动捕获预置 artifact 剪贴板；`Clean Now` 使用恢复的 IM 关闭模式；切开关后实时重清洗并写回 Storage（含 `autoMonitor:false` 保持）；
- `Clean Now`：纯文本强制清洗、重复提示 `Already in history`、纯空白/空剪贴板提示、清洗后为空文案错误（失败用例）；
- 剪贴板读取异常被吞掉且恢复后继续轮询捕获；
- 暂停/恢复与慢基线读取竞态导致暂停后仍捕获（P1 失败用例）；暂停后慢轮询 resolve 仍捕获（P1b 失败用例）；
- 五平台视口冒烟：`macos`/`windows`/`linux` 960×640（宽屏含底部快捷键栏）、`ios` 390×844、`android` 412×915（窄屏隐藏底栏，Scratchpad 可打开并预览）；
- 680pt 响应式断点：`setViewport(679)` 隐藏底栏、`680` 显示。

---

## 三、独立代码与测试评审

### P0（严重 / 数据损坏或崩溃）
- 未发现 P0。清洗管线与 Python 在 30 组差分用例 + 660 行 SHA-256 对拍下无不一致（`<br />` 差异除外，见 P2）。

### P1（核心状态机 / 用户可感知功能错误）

1. **暂停/恢复与异步基线读取竞态：遗留孤儿定时器，暂停后仍自动捕获剪贴板**
   - 位置：`src/state/monitor.ts:81-97`（`start`/`stop`）、`src/state/monitor.ts:102-136`（`pollOnce` 无 `running` 守卫）。
   - 根因：`start()` 在 `await this.initBaseline()` 后只检查 `if (!this.running) return;` 并直接 `this.timer = setInterval(...)`。若第一次 `start()` 的基线读取挂起期间发生 Pause→Resume，`running` 重新变为 `true`；第二次 `start()` 先建定时器 `T2`，随后第一次 `start()` 恢复并建定时器 `T1` 覆盖 `this.timer`（未清除 `T2`）。之后 `stop()` 只清除 `T1`，`T2` 成为孤儿继续调用 `pollOnce()`；且 `pollOnce` 不检查 `running`，暂停状态下仍自动捕获。
   - 复现：测试 `FINDING-P1`（慢 `Clipboard.readText` 基线 → 立刻 Pause→Resume → resolve 基线 → Pause → 写入 `  must not capture while paused` → `runFor(600)`）。屏幕确认徽章 `Paused · 1/10` 但历史出现 `[0] must not capture while paused`。
   - 建议：`start()` 建定时器前先 `clearInterval(this.timer)`；用 generation token/取消标志区分每次 start；`pollOnce` 在 `await readText()` 后与 `ingest` 前检查 `this.running` 与 generation；`stop()` 中使令牌失效。

2. **暂停后仍在途的慢 `pollOnce` 完成并写入历史**
   - 位置：`src/state/monitor.ts:113-132`。
   - 根因：`pollOnce` 在 `await this.adapter.readText()` 期间用户点击暂停，`stop()` 只清定时器，不取消已在途的异步轮询；resolve 后继续 `this.lastContent = current; ... return this.ingest(current, "auto", false)`，触发 `onCapture` 与 UI 列表更新。
   - 复现：测试 `FINDING-P1b`：时钟到 200ms 触发慢读取挂起 → 按 Pause（徽章 `Paused`）→ resolve `  late capture while paused` → 历史出现 `[0] late capture while paused`，徽章 `Paused · 1/10`。
   - 建议：记录 `running`/epoch，在 `await` 恢复后若已停止则直接丢弃本次结果（返回 `empty` 或 `unchanged`），不更新 `lastContent`、不 `ingest`、不回调 `onCapture`。

### P2（行为差异、边缘缺陷、文档不一致、潜在隐患）

3. **`<br />` 处理与 Python 原版不一致（严格 parity 破口）**
   - 位置：`src/cleaner/pipeline.ts:550-555` 使用 `/<br\s*\/?>/g`；Python `clipboard_cleaner/cleaner/pipeline.py:629-631` 仅做 `.replace('<br>', '；').replace('<br/>', '；')`。
   - 复现：`| A | B |\n|---|---|\n| x | a<br />b |` → TS `1. A：x\n   B：a；b`，Python `1. A：x\n   B：a<br />b`。同理 `<br   >` 在 TS 被替换、Python 保留。
   - 影响：`ARCHITECTURE.md:15` 宣称 “100% parity”；代码型表格单元格中的字面 HTML `<br />` 会被误改。
   - 建议：改为仅匹配 `/<br>|<br\/>/g`（大小写敏感，与 Python 一致），或明确记录为有意增强并同步文档与 parity 预期。测试 `FINDING-P2: <br />` 保留失败。

4. **删除选中项上方的条目后，选中索引未跟随原条目，检查器跳到相邻条目**
   - 位置：`src/ui/CleanerApp.tsx:79-88`（`syncEntriesFromStore` 只做 `cur >= snap.length` 钳制）、`src/ui/CleanerApp.tsx:212-217`（`removeItem` 按删除前 index 传显式索引）。
   - 复现：`[0]=gamma, [1]=beta, [2]=alpha`，选中 `[1] beta`，点 `remove-item-0`：期望仍选中 `beta`（新索引 0），实际 `selectedIndex` 保持 `1` → 检查器显示 `alpha`。
   - 建议：`removeItem(index)` 时若 `index < selectedIndex()` 则先 `selectedIndex.set(selectedIndex() - 1)`；或按 `entry.id` 追踪选中项。测试 `FINDING-P2: deleting an item above...` 保留失败。

5. **`Clean Now` 将 `empty_cleaned` 误报为 `Clipboard is empty`**
   - 位置：`src/ui/CleanerApp.tsx:193-204`（`else` 分支统一 flash `Clipboard is empty`）；`src/state/monitor.ts:152-155` 返回 `empty_cleaned`。
   - 复现：剪贴板 `---\ntitle: only-meta\n---`（非空）→ 点 `Clean Now`：实际 `Clipboard is empty`，期望 `Cleaned output is empty`（与 `saveScratchpadToHistory` 的 `CleanerApp.tsx:270-274` 一致）。剪贴板读取抛错时也被映射为 `Clipboard is empty`，同样有误导性。
   - 建议：区分 `empty_cleaned` → `Cleaned output is empty`、读取失败/`empty` → `Clipboard is empty`。测试 `FINDING-P2` 保留失败。

6. **`captureCurrentNow` 同时绕过 ghost 过滤与程序复制反馈抑制**
   - 位置：`src/state/monitor.ts:190-201`（未调用 `isProgramCopy`），对比 `pollOnce` 的 `monitor.ts:128-130`。
   - 复现（测试 `captureCurrentNow dedup...` 已记录观察行为）：`await monitor.copyClean("scratchpad cleaned **output**")` 后立即在 1.5s 内 `captureCurrentNow()` → 状态 `captured`，程序自己写入的 Scratchpad 输出被写入历史。UI 路径：Scratchpad 点 `Copy Cleaned` 后 1.5s 内点 `Clean Now`。由于 `copyClean` 同时设置 `lastContent`，正常轮询不会回弹，但显式 `Clean Now` 会。
   - 建议：明确产品语义；如遵循反馈回路抑制，在 `captureCurrentNow` 读后检查 `isProgramCopy(current)` 并返回 `suppressed`（UI 提示 `Just copied by app`）。

7. **`imInline: false` 并非“保留 Markdown”：引用/表格仍被块级改写**
   - 位置：`src/cleaner/pipeline.ts:1026`（`stripDecorations` 无条件转 `〔引〕`）、`1117-1180`（表格无条件转数字条目，引用合并）；`src/types.ts:11-18` 注释仅称 inline；`docs/ARCHITECTURE.md:14` 写 “live toggle for preserving Markdown”。
   - 复现：`clean("> 引用第一行\n> 引用第二行", { imInline: false })` → `〔引〕引用第一行引用第二行`；`clean("| A | B |\n|---|---|\n| 1 | 2 |", { imInline: false })` → `1. A：1\n   B：2`。
   - 影响：用户关闭 IM Format 想让输出保持 Markdown 可粘贴时，引用和表格结构仍被破坏；文档承诺与实现不完全一致。测试已按实际行为断言并在注释标注该差异；建议要么 gating 块级转换，要么修正文档/选项命名。

8. **`imInline` 模式切换后的语义去重边界**
   - 位置：`src/state/monitor.ts:152-166`（`cleanedHash` 用捕获时模式计算）、`src/state/history.ts:36-44`（仅比对 `rawHash`/`cleanedHash`）。
   - 复现（测试 `imInline mode switch...`）：IM ON 下捕获 `"  **same**"` → cleaned `"【same】"`；切 IM OFF 后复制缩进不同的 `"   **same**"` → rawHash 不同、cleaned 为 `"**same**"` → 作为新条目入队，历史出现语义重复的两条。同一原文重复复制仍由 `rawHash` 正确拦截，`captureCurrentNow` 同原文也返回 `duplicate`。
   - 建议：接受为模式切换的产品行为或额外维护“跨模式 cleaned 归一化”去重键；至少在文档中说明。

9. **空剪贴板不重置 `lastContent`（Python 同款潜在缺陷）：清空历史后重抄相同文本不会自动捕获**
   - 位置：`src/state/monitor.ts:119-121`（`if (!current) return { status: "empty" }` 早退，未更新 `lastContent`）；Python `clipboard_cleaner/clipboard/monitor.py:80-83` 同语义。
   - 复现（测试 `observation (P2 latent...)`）：捕获 `"  repeat me"` → `store.clear()` → 剪贴板变空并 `pollOnce()` → 再复制 `"  repeat me"` → 返回 `unchanged`，历史仍为空；`captureCurrentNow()` 可手动补回。UI 场景：历史点 `Clear`，期间剪贴板被清空（或复制了空选区），再复制相同终端文本不会自动出现。
   - 建议：空剪贴板时也把 `lastContent = ""`，或在 `store.clear()` 时重置 monitor 的 `lastContent` 基线。

10. **Windows CRLF 下双尾空格无法触发 `trailing_whitespace`（Python 同款隐患）**
    - 位置：`src/cleaner/pipeline.ts:1207`（按 `\n` 切分，行尾残留 `\r`）与 `1256-1262`（`endsWith("  ") || endsWith("\t")`）；Python `pipeline.py:1318,1353-1356` 完全同构。
    - 复现：`hasFormatArtifacts("hello  \r\nworld") === false`、`detectArtifacts(...) === []`。若同时不含其他特征（<3 行 CJK 等），带双尾空格的 Windows 剪贴板文本会被 ghost 过滤器丢弃。
    - 建议：检测前先对文本做 `\r\n`/`\r` 归一化（注意会改变与 Python 的严格 parity，需同步原版）。

11. **引用前缀检测与清洗不一致（Python 同款）**
    - 位置：`src/cleaner/pipeline.ts:1237-1243` 只把 `"｜ "`、`"▎ "`（带空格）列为引用痕迹；但 `stripDecorations`（`pipeline.ts:299-333`）会剥除无空格的 `｜x`、`▎x`。
    - 复现：`hasFormatArtifacts("｜x") === false`、`hasFormatArtifacts("▎x") === false`，但 `clean("｜x") === "〔引〕x"`。自动捕获会漏掉这类无空格装饰文本（手动 Clean Now 可清洗）。

12. **文档漂移（低风险）**
    - `docs/CLEANING_RULES.md:3` 指向不存在的 `../cleaner.py`（NSH 改为 `src/cleaner/pipeline.ts`）；第五节仍列 6 条 artifact 规则，缺 box 连续字符 / CC 标记 / 尾部规则与 `detectArtifacts` 8 类枚举不一致。
    - `docs/ARCHITECTURE.md:15,49` 的 “100% behavioral parity” 与 `<br />` 差异不符；“preserving Markdown” 与第 7 条不符。
    - `src/ui/format.ts:3-7`：`singleLinePreview(text, 0)` 经 `Math.max(1, maxChars - 1)` 返回 1 字符 + `…`，超出 `maxChars=0`（低优先级边界，当前调用点不触发）。

### 既有测试套件覆盖盲区

- `tests/cleaner.test.ts`：未覆盖 `<br />` 空格变体、`<BR>` 大小写、`imInline:false` 下引用/表格行为、表头空表体/坏分隔线、缺列/多列折叠、混合 `│`/`┃`、无分隔线多行续行、伪 frontmatter 到 EOF 无空行、5/6 层嵌套引用、quote 内代码块/列表/callout、CRLF 下 artifact 精确边界（含双尾空格漏检）、`｜x`/`▎x` 前缀不一致、Tab 缩进边界、660 行大文本哈希对拍。
- `tests/history.test.ts`：未覆盖 `pollOnce` 并发重入（后由 `independent-adversarial.test.tsx` 补上）、`start/stop` 竞态与孤儿定时器、暂停后在途轮询取消、空剪贴板不重置 `lastContent`、`captureCurrentNow` 绕过抑制、`markProgramCopy()` 无参数全抑制、时钟倒流、`imInline` 切换去重、纯空白剪贴板。
- `tests/app.test.tsx`：未覆盖键盘导航 `j/k/up/down/enter`、越界数字槽位与空历史按键、删头/删中/删尾/删空的选中边界、删除上方条目选中漂移、Scratchpad 内快捷键隔离（原仅 `independent-adversarial` 补了输入 `cpdm0`，本套件再补 `Enter`/`0`）、Storage 恢复 `imInlineMode:false` 与 `autoMonitor:false` 后不自动捕获、切设置写 Storage、`Clean Now` 纯空白/清洗为空/读取失败文案、UI 读取异常恢复、680pt 断点、`windows`/`linux`/`android` 视口。
- `tests/independent-adversarial.test.tsx:28-34`：CRLF trailing space 用例仅断言 `typeof ... === "boolean"`，没有锁定真实期望值（实际为 `false`，与 Python 一致），属于弱断言。
- 既有所有测试都未覆盖 `ClipboardMonitor.stop()` 之后行为，也未覆盖 `captureCurrentNow` 与反馈抑制的交互，这正是 P1 两条缺陷得以漏过的原因。

---

## 四、修复后独立复核结论（Re-check）

- 复核日期：2026-12-25
- 复核结论：**APPROVE**（前序 2 个 P1 与 5 个 P2 均已验收；未发现新的 P0/P1/P2 缺陷或逻辑回归）
- 独立测试完整性：`tests/deepseek-cross.test.tsx` 的 mtime 为 `2026-12-25 10:34:06`（早于 `10:38` 的开发者修复改动），SHA-256 为 `34ae483b911ad73c9f5fa4c9813ef856a8140efa5533cef7ac5a555bb0dbd16d`；62 条用例与全部 `FINDING-*` 严格断言保持原样，未删改或放宽。
- 原版只读确认：原仓 `git status -sb` 输出 `## main...origin/main [behind 1]`，`git diff --quiet` 通过，工作区零改动。

### 修复验收摘要

1. **P1 / P1b 暂停竞态**（`src/state/monitor.ts:48-50,73-90,92-105,107-114,120-166`）：`runToken` 代际令牌 + `baselinePromise` 去重生效；`start()` 仅在 running 且 token 匹配时建定时器并先清理旧 timer，`stop()` 递增 token 并清 timer；`pollOnce` 在读取异常与成功 resolve 后均校验 token/running，过期结果不更新 `lastContent`、不入队、不触发 `onError`；`finally` 始终复位 `inFlight`；无参数直接调用 `pollOnce()` 的测试/手动路径保持可用，同时能被 `stop()` 令牌作废。多轮启停、基线挂起期间暂停/恢复、慢轮询跨 stop 均无孤儿定时器或误捕获。
2. **P2 `<br />` 差分**（`src/cleaner/pipeline.ts:550-555`）：收紧为 `/<br>|<br\/>/g`；实测原版 Python 对 `<br>`、`<br/>`、`<br />`、`<br   >`、`<BR>` 的输出与 TS 完全一致。
3. **P2 删除上方条目选中漂移**（`src/ui/CleanerApp.tsx:214-223`）：`index < prevSelected` 时先减 1；删除上方/下方/选中项及空历史钳制均正确。
4. **P2 `Clean Now` 文案**（`src/ui/CleanerApp.tsx:193-206`）：`empty_cleaned` 独立映射为 `Cleaned output is empty`，与 Scratchpad 路径一致。
5. **P2 预览边界**（`src/ui/format.ts:3-21`）：`maxChars <= 0` 返回空串，`maxChars === 1` 返回单个省略号；`maxLines <= 0` 返回空串。
6. **测试与文档**：`tests/independent-adversarial.test.tsx` 收紧 CRLF 断言并新增多轮启停与删除/ Diff 切换用例；`docs/ARCHITECTURE.md`、`docs/CLEANING_RULES.md`、`README.md`、`README.zh-CN.md` 已与实现同步（parity 范围、`imInline` 作用范围、8 类 artifact、手动捕获绕过说明、163 条测试计数），未发现文档漂移。

### 实际运行结果

| 命令 / 检查 | 结果 |
|---|---|
| `nsh check` | ✓ No type errors in . |
| `nsh test` | **163 tests: 163 passed, 0 failed**（4.6s；含 `deepseek-cross.test.tsx` 62/62，5 条原 `FINDING-*` 用例全部通过） |
| `nsh build --release` | ✓ Built App.tsx（37.8 KB js / 86.7 KB bytecode / 16ms） |
| 原版仓库 `git status -sb` | 干净，零修改（`main...origin/main [behind 1]`，`git diff --quiet` 通过） |
