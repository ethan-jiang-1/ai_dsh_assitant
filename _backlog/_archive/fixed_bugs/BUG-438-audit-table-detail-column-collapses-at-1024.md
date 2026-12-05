---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-438：1024 宽下审计流水「详情」列被压到 52px——路径逐字符换行，40 行表格高 25,379px，合规内容不可读

> 严重级别：P1（安全/合规审计是管理面唯一可追溯证据；1024 常见窗口下「详情」列塌成 52px，一行 685px 高、整表 25,379px，路径被拆成 `/ U s e r s …` 逐字符竖排，用户无法阅读任何一条审计记录）｜发现：2026-12-05（tester H 的 1024 截图 + coordinator 的 t68 实测）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857 与 1024×768；40 条审计记录。

1. 1600×857：审计表宽 826px，「详情」列 259px、行高 147px，可读；页面无横向溢出。
2. 1024×768：
   - 审计表 `619×25379`；外层滚动容器同为 `619`，`overflow-x: auto` 但 `scrollWidth == clientWidth == 619`（**没有可滚动宽度**）；
   - 「详情」列宽 **52px**、单行高 **685px**；内容为长路径，被逐字符折行（截图显示 `/ U s e r s / b o w h e a d / …` 竖排）；
   - `document.scrollWidth == 1024`，整页无横向滚动。
3. 同一表格在 1600 下正常，说明是列宽分配/最小宽度问题，不是数据问题；表格选择“挤压”而不是“横向滚动”。

**证据文件**（scratch，不入库）：
- tester H：`runtime/tmp/scratch/r2/evidence/H-destructive/04-h4-audit-1024.png`（逐字符竖排现场）、`03-h3-audit-1600.png`（对照）、`h01.log`（`wrap 619×25379`、`lastCell w=52`、`clippedCells=[]`）。
- coordinator：`runtime/tmp/scratch/r2/evidence/t68/02-audit-1024.png` + 同次测量（`lastCell w=52 h=685`、`rowH=685`、`rows=41`、`wrapSW=wrapCW=619`）。

## 根因（读码确认 + 假设）

- 实测：审计表在窄容器下按 `width:100%` + 自动列宽布局，`详情` 列没有 `min-width`，长无空格路径（文件路径）在 52px 内逐字符折行；外层 `overflow-x:auto` 因表格没有超出自身宽度而不产生滚动。
- 读码：审计表由 [`cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) / [`theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 的 `.dsha-*` 表格样式渲染；现有规则没有给「详情」列设置最小宽度，也没有 `table-layout: fixed` + 横向滚动的组合（具体规则名需在实现时确认）。
- 待验证：是否给表格设 `min-width: 900px` 并让 wrapper 真正横向滚动即可；或把「详情」做成可展开的两行截断 + tooltip。

## 复现

1. 打开「我的幕僚」→ 展开「高级设置、原始档案与安全审计」→「审计流水」。
2. 把视口设为 1024×768（或窗口缩到 1024）。
3. 观察「详情」列：宽约 52px，长路径逐字符换行；表格高度约 25,000px，向下滚动只能看到竖排字符。

## 修复方案（候选，未选定）

- 方案 A：给审计表设 `min-width`（如 900–1000px）+ `table-layout: fixed` + 列宽比例，wrapper `overflow-x:auto` 真正横向滚动；1024 下用户可横向滚动读详情。（代价：小改 CSS，需回归 1600/1280/1024。）
- 方案 B：「详情」列改为可展开单元格：默认两行截断 + `title` 全文，点击展开为整行块（`colspan`）。（代价：交互增强，表格不再横向滚动。）
- 方案 C：窄屏下把审计表改成卡片列表（时间/类型/席位/工具 + 详情段落），彻底避免宽表。（代价：布局分支，改动最大但最可读。）

## 修复方案（选定）

采用方案 A：

1. `.dsha-audit-tbl` 设 `min-width:920px; width:100%; table-layout:fixed`，前四列给定固定宽度，详情列获得剩余空间。
2. `.dsha-audit-wrap` 保持 `overflow-x:auto`；窄容器下表格真实超出并出现横向滚动，不再把详情列压成 52px。
3. 详情列继续 `overflow-wrap:anywhere`，长路径可在宽列内折行。
4. CSS 回归断言 + 1024/1600 实机复测作为补充证据。

## 修好定义

1. 1024×768、40 条审计记录：详情列宽度 > 300px，行高不再出现 685px 级竖排；外层容器 `scrollWidth > clientWidth`（可横向滚动）。
2. 1600×857 保持现有可读布局，表格不溢出页面。
3. 详情列长路径可读（整段路径在列内折行），不逐字符竖排。
4. CSS 回归断言先红后绿。

## 验收证据

- `pnpm test:spec -- cabinet-ui-slots`：断言 `.dsha-audit-tbl{min-width:920px;width:100%;table-layout:fixed}`，前四列固定宽度、详情列获得剩余空间。
- `pnpm walk:dirty` 1024×768 审计与阅读器面几何检查绿；`pnpm cdp:journeys` 8/8。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
