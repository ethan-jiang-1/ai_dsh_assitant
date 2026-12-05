---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-436：通配符 `deliverables/**` 被当成一份交付成果落盘——客厅卡显示「2 份成果」并多出一张 `**`/0 文件幽灵卡，点开是裸 `HTTP 404`

> 严重级别：P1（核心交付面谎报成果数量：新流程生成的事项卡写「📎 2 份成果」，其中一张标题就是 `**`、0 个文件；点开右栏阅读器只显示 `**` + `HTTP 404`。真实成果只有 1 份，用户会以为丢了一份或拿到坏文件）｜发现：2026-12-05（实机 + `matters.json` + 网络请求）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本；用真实模型从客厅交办两件独立事项后检查。

1. 事项「周末家庭 BBQ（30人）筹备」的 `GET /api/cabinet.state`：
   ```json
   "deliverableDirs": ["deliverables/**", "deliverables/2026-12-05-family-bbq-30p"]
   ```
   `deliverables/**` 是通配符，不是目录；真实目录只有一个。
2. 客厅对话里该事项卡顶部标签写 **「📎 2 份成果」**，下方并排两张交付卡：
   - 第一张：标题 `**`，副标题「0 个文件」；
   - 第二张：标题「家庭 BBQ（30 人）采购清单与三档预算」，副标题「机要秘书 · 2 个文件 · 2026-12-05」，徽章「已机械复核」。
3. 点第一张 `**` 卡：右栏打开 `溯源阅读` 标签，标签标题就是 `**`，正文为：
   ```
   **
   
   HTTP 404
   ```
   网络记录：`GET /api/cabinet.deliverable?dir=deliverables%2F**` → **404**。
4. 同一事项的「进展与成果」页却写「成果与正式文档（1）」——两个面一个说 2、一个说 1；`**` 只在客厅卡作为幽灵出现。
5. 该事项的状态推导也受影响：页头/卡片「待你拍板」与空待决项并存（另见 BUG-427），交付计数不可信。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t57/01-phantom-click.png`（右栏 `**` + `HTTP 404`）与同次 `failedRequests` 的 `dir=deliverables%2F**` 404。
- `runtime/tmp/scratch/r2/evidence/t23/03-final.png`（客厅卡「2 份成果」+ 两张卡：`**`/0 文件 与 真 README）。
- `runtime/tmp/scratch/r2/evidence/t28/` 的 state 输出（`deliverableDirs` 原文）。

## 根因（读码确认 + 假设）

- 读码：`collectDeliverableDirs` 对任何字符串只做 `toDeskDeliverableDir(node, deskDir)` 归一（[`deliverable-contract.ts`](../../packages/cabinet-core/src/roster/deliverable-contract.ts)），`toDeskDeliverableDir` 不拒绝含 `*` 的通配段，于是模型在 `verify_deliverable`/交付参数里写的 `deliverables/**` 被原样存进 `matter.deliverableDirs`。UI 再按 `deliverableDirs.slice(0,3)` 渲染 `renderDeliverableCard`，缺失目录走 fallback（标题取末段 `**`、文件数 0），点击按字面 dir 请求 → 404。
- 待验证：模型为什么传 `**`（可能是 `verify_deliverable` 的 glob 用法/提示词示例诱导），以及 `toDeskDeliverableDir` 是否应在归一阶段就拒绝 `*?[]` 并把 glob 展开为真实目录列表；本卡先钉住「被当成成果落盘 + 幽灵卡 + 404」的用户可见事实。

## 复现

1. 用真实模型交办一件会产生交付物的事项（或直接造一个 `deliverableDirs` 含 `deliverables/**` 的 matter）。
2. 回客厅看该事项卡：标签「📎 2 份成果」，第一张卡标题 `**`、0 个文件。
3. 点第一张卡：右栏出现 `**` 标签和 `HTTP 404`。
4. 对照事项「进展与成果」：只有 1 份正式文档；`/api/cabinet.state` 的 `deliverableDirs` 含字面 `**`。

## 修复方案（候选，未选定）

- 方案 A：`toDeskDeliverableDir`/`collectDeliverableDirs` 拒绝含 glob 元字符（`* ? [ ] { }`）的字符串；模型传 glob 时展开为匹配的真实目录，或直接报错要求给目录路径。（代价：改归一函数 + 补错误文案；需覆盖 `verify_deliverable` 的既有 glob 用法。）
- 方案 B：存储前只保留 `dirHasFiles` 为真的目录；幽灵目录不进入 `deliverableDirs`。（代价：过滤掉「尚未写出文件」的目录，可能影响进行中的进度显示，需要区分「pending」与「phantom」。）
- 方案 C：UI 端对 `deliverableDirs` 做存在性/文件数过滤，0 文件的目录不渲染成卡、不计数；同时显示「1 份成果」。（代价：只治展示，不治落盘污染；可作为 A/B 的兜底。）

## 修复方案（选定）

采用方案 A（归一阶段拒绝 glob）+ 方案 C（读取端只渲染真实目录）的组合：

1. `toDeskDeliverableDir` 拒绝任何含 glob 元字符（`* ? [ ] { }`）的路径段，`deliverables/**`、`deliverables/*`、`deliverables/[a]`、`deliverables/{a,b}` 一律返回 `undefined`，不再进入 `collectDeliverableDirs`。
2. `MatterCoordinator.noteDeliverableArgs` 在交给 dispatch / matter 前，只保留 desk 内**真实存在且非空**的目录；历史 `deliverables/**` 与 0 文件目录在 `reconcileActiveMatters` 的归属清洗中被剔除。
3. 客户端客厅卡、事项卡、进展面只渲染 `state.deliverables` 中存在的目录；计数使用过滤后的集合，不再出现 `**` / 0 文件幽灵卡与 404。
4. 回归测试：core 拒绝 glob；host reconcile 清洗历史 glob；client 渲染过滤未知目录。

## 修好定义

1. `toDeskDeliverableDir('deliverables/**', desk)`、`'deliverables/*'`、`'deliverables/[x]'`、`'deliverables/{a,b}'` 全部返回 `undefined`；`collectDeliverableDirs` 不再产出 glob 目录。
2. 对历史 `deliverableDirs` 含 `deliverables/**` 的 matter，`reconcileActiveMatters` 后该字面量被移除，真实目录保留。
3. 客厅卡与事项卡的成果计数等于实际渲染的真实交付卡数量；不存在标题为 `**`、0 文件、点开 404 的卡片。
4. 回归测试覆盖上述三条并先红后绿；真实存在但 0 文件的目录也不会被渲染成卡。

## 验收证据

- `pnpm test:spec -- bug-109-114-contracts`：`deliverables/**`、`deliverables/*`、`[a]`、`{a,b}` 全部被 `toDeskDeliverableDir` 拒绝，`collectDeliverableDirs` 不再产出 glob。
- `pnpm test:spec -- matter-reconcile-and-routine-rmw`：历史 matter 的 glob 与 0 文件目录经 `reconcileActiveMatters` 清除。
- `pnpm test:spec -- action-board-and-native-ux`：客户端只渲染 `state.deliverables` 中存在的目录。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
