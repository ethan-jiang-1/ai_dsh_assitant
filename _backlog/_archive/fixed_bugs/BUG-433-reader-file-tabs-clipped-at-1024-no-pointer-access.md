---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-433：1024 宽右栏里多文件交付物的文件切换器被裁掉后 3 个标签（含 README）——鼠标用户无法打开，标签条自身也不能横向滚动

> 严重级别：P1（1024 是常见 13 寸窗口宽度；8 文件交付包在默认右栏宽度 343px 下只露出前 5 个文件，`README.md` 等 3 个标签在视口外且无滚动条；鼠标用户无法读主文档，只能靠键盘 Tab 或先点「全屏」这种非显然的绕行）｜发现：2026-12-05（CDP 实机，两种交付包 + 1024/1280/1600 对照）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1024×768；右栏打开溯源阅读器（宽 343px），交付包含 8 个文件。

1. 1600 与 1280 下 8 个 tab 全部在视口内（`right ≤ 1572` / `≤ 1252`），可正常点击。
2. 1024×768：
   - `.dsha-reader-tabs` 自身 `scrollWidth == clientWidth == 537`、`overflow-x: visible`（**没有**自己的横向滚动条）；
   - 父级 `HJQoyq_tabBody` `overflow-x: hidden`、宽 343px，把 06/07/README 三个 tab 裁掉（rect right 1062/1121/1218 > 1024）；页面本身 `docSW == 1024`，无整页横向滚动；
   - 指针点不到 `README.md`（rect x=1066..1158 全在视口外；`elementFromPoint(1023, …)` 命中的是 06）。
3. 绕行存在但都不显然：① 键盘 Tab 把焦点移到 README 时浏览器会把它滚进视口（focus 后 rect right=1010），可回车激活；② 右栏头「全屏」后 reader 宽 995，8 个 tab 全部可见。
4. 同一现象在种子 7 文件包与 8 文件夹具上均复现；不是单个包的偶发。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/D-reader/T1-1024-tabs.png`（裁切现场）、`F1-1024-fullscreen.png`（全屏后可见）、`d25.log`、`d26.log`（`scrollWidth==clientWidth==537`、父级 `overflow-x: hidden`、逐 tab rect）。
- `runtime/tmp/scratch/r2/evidence/D-reader/SUMMARY.md` 的 P2 条目（作者把它记为 P2，理由是键盘/全屏可绕行；本卡按「鼠标主路径不可达」判 P1，绕行作为缓解事实保留）。

## 根因（读码确认 + 假设）

- 读码：右栏标签条容器使用 `overflow-x: visible`，由外层 `tabBody`（`overflow-x: hidden`）裁剪；文件 tab 列表没有 `flex-wrap` 或 `overflow-x: auto`，宽度超出时只能被裁掉（见 [`theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 中 reader tabs / `HJQoyq_tabBody` 相关规则，以及 `source-linked-reader.ts` 的文件切换器结构）。
- 实测：标签条自身没有可滚动宽度（`scrollWidth == clientWidth`），说明滚动容器不是它；父级隐藏溢出，因此裁切后无任何指针可达路径。
- 待验证：是否能在 `.dsha-reader-tabs` 上加 `overflow-x:auto` 即可（需确认它不在一个禁止滚动的父级里）；本卡只钉住「默认 1024 下鼠标不可达」。

## 复现

1. 1024×768 打开一个 8 文件交付物的右栏溯源阅读器（记忆→交付文档，或事项→进展与成果→交付物卡）。
2. 看文件标签条：只显示前 5 个文件，后 3 个（含 README.md）在右边界外。
3. 用鼠标点最后一个可见标签右侧/尝试横向滚动：无滚动条、点不到；只有 Tab 聚焦或「全屏」后可见。

## 修复方案（候选，未选定）

- 方案 A：给文件标签条加 `overflow-x:auto; flex-wrap:nowrap`（或 `flex-wrap:wrap` 两行），保证任意宽度下所有文件都可指针到达。（代价：一行 CSS + 视觉回归；最直接。）
- 方案 B：标签过多时折叠为「文件 ▾」下拉，当前文件 + 菜单选择。（代价：新增交互，但小宽度更干净。）
- 方案 C：右栏窄于 480px 时把文件切换器移到正文顶部做成横向滚动条（与 A 类似，位置不同）。（代价：布局改动。）

## 修复方案（选定）

采用方案 A：

1. `.dsha-reader-tabs` 增加 `flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden; scrollbar-width:thin`，标签条自身成为横向滚动容器。
2. `.dsha-reader-tab` 设 `flex:0 0 auto; white-space:nowrap`，标签不压缩、不折断。
3. 1024 宽下 8 文件标签条可横向滚动，README 等后 3 个标签可指针点击。
4. CSS 回归断言 + 1024/1280/1600 实机复测作为补充证据。

## 修好定义

1. 1024×768、右栏 343px、8 文件交付包：`.dsha-reader-tabs.scrollWidth > clientWidth`，出现可操作的横向滚动。
2. 鼠标/触控板可把 `README.md` 等被裁标签滚入视口并点击切换，当前标签高亮正确。
3. 1600/1280 宽布局与双 pane 切换不回归。
4. CSS 回归断言先红后绿。

## 验收证据

- `pnpm test:spec -- cabinet-ui-slots`：断言 `.dsha-reader-tabs` 具备 `flex-wrap:nowrap; overflow-x:auto` 与标签 `flex:0 0 auto; white-space:nowrap`。
- `pnpm walk:dirty` 1024×768 阅读器面几何检查绿；`pnpm cdp:journeys` 8/8 无控制台异常。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
