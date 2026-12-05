---
status: 已结
opened: 2026-12-05
---

# BUG-425–439 系统性根因分析与全量修复收口（15 项）

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 15 张缺陷卡全部归档，`pnpm check` 424 passed / 1 skipped / 17 门禁全绿，`pnpm cdp:journeys` 8/8，`pnpm walk:dirty` 4 视口全绿

> 来源：用户本轮明确授权「系统扫描 `_backlog/bugs`、按 root 规划修复、setup goal、静默自主执行直到全部修好」，并要求严格遵守仓库流程。卡既是本轮切片台账，也是唯一收口面。

## 外部结果三要素

- **触发**：`_backlog/bugs/` 新登记 15 个缺陷（`BUG-425`–`BUG-439`，1 个 P0 + 14 个 P1）。按共享根因归纳为四波：
  1. **Wave 1 · 待决项生命周期（BUG-425 / 426 / 427 / 434 / 435）**：`mergePendingItems` 只保留新抽取结果，答复一项即静默清空其余未答项；`extractPendingItems` 每次从 `pi-1` 重新发号且合并不校验唯一性，重复 id 让两行输入联动、回复投错标题、一次删两条；交付物 `review` 与「是否真有待决项」无关，空拍板事项长期占用橙色「等你拍板」；抽取把 `状态：`、`>`、`口径纪律：` 等元信息当决策项；`cleanPendingLabel` 在落盘时把标签硬截到 90 字，关键选项永久丢失。
  2. **Wave 2 · 交付物归属与路径（BUG-428 / 436 / 439）**：dispatch 的 `deliverableDir` 可被兄弟派单串写，点「对照核验文档」打开另一份包并顶着假标题；`deliverables/**` 这类通配符被当作真实目录落盘，客厅出现 `**` 幽灵卡并 404；`matter.deliverableDirs` 无归属校验，事项卡列出别的专事交付物，隔离契约被打破。
  3. **Wave 3 · 工作台搬家（BUG-437）**：`relocateDeskDir` 只换新干净台并迁日程，6 步「无损搬家」实际不迁移任何 desk 文件，交付物从界面全部消失。
  4. **Wave 4 · 客户端可用性与可访问性（BUG-429 / 430 / 431 / 432 / 433 / 438）**：行内记忆编辑切行静默丢草稿；流程规则直显 UTC；200% 缩放/矮视口左栏事项被底部导航覆盖且点击落错页；溯源阅读器只滚到原文标题不滚高亮行；1024 宽右栏文件标签被裁切且不可横向滚动；1024 宽审计表详情列塌成 52px 逐字符竖排。
- **用户得到**：15 项缺陷逐张完成根因证据、修好定义与回归测试，全部经 `修复就绪 → 修复落地 → 已修` 归档；`pnpm check`（typecheck + test + verify）全绿；客户端改动补 CDP 实机/脏态走查证据。
- **完成条件**：Slice 1–4 全部 `已完成`，15 张缺陷卡归档至 `_backlog/_archive/fixed_bugs/`，本卡归档至 `_backlog/_archive/settled_issues/`，阶段收口 Agent Note 体检完成。

## 已知与未决

- **ADR 三步找法**：已读 [`docs/README.md`](../../docs/README.md) → [`docs/architecture.md`](../../docs/architecture.md)、[`docs/contracts/product.md`](../../docs/contracts/product.md)、[`docs/contracts/data-model.md`](../../docs/contracts/data-model.md)、[`docs/contracts/security.md`](../../docs/contracts/security.md)、[`docs/policy.md`](../../docs/policy.md)、[`docs/testing.md`](../../docs/testing.md) 及其直链 `notes/implemented/`；已核 [`notes/rejected/`](../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../triggers.md)，无本轮修复踩中的否决路线或已满足的重启条件。
- **与既有决定的关系**：`pendingItems`「回合结束不清零，仅由主人答复或契约转正消解」是 [`data-model.md`](../../docs/contracts/data-model.md) 的现行契约，BUG-425 是执行层违约；`deliverableDirs` 归属与通配符拒绝是交付隔离契约的缺口；`relocateDeskDir` 的文件语义需补进 `data-model.md` 的工作台一节。
- **用户显式授权**：BUG-425 为 P0、BUG-427/437 触及 `docs/contracts/` 语义，按 bugs 通道本应走 `等人拍板`；本轮用户明确要求「静默自主执行，直到所有 bug 修好」，即为这 15 张卡的显式人类授权，卡上按此记录，不再逐张请示。
- **未决（本轮自决）**：BUG-427 选「单点提醒降噪」而非新增确认动作；BUG-437 选「复制迁移 + 旧台保留」而非移动/删除；BUG-428 选「写路径按 dispatch 自身会话归属 + 读取端不展示错包」组合。

## 方案与取舍

- **Slice 1 · Wave 1 待决项生命周期（BUG-425/426/427/434/435）**：`mergePendingItems` 改为「按标签沿用旧 id 的并集」，未匹配的旧项保留；抽取 id 改为标签稳定哈希并全链路去重，读取时修复历史重复 id；`extractPendingItems` 增加元信息行过滤；`cleanPendingLabel` 保留全文（上限 400，UI 换行 + `title`）；`matterView.awaiting` 只在存在可拍板项/原生提问/审批时成立，空 `pending_confirm` 改显「待你复核」并入「已交卷」。代价：历史截断标签不可回填；抽取过滤需覆盖新自然表达。
- **Slice 2 · Wave 2 交付物归属与路径（BUG-428/436/439）**：`toDeskDeliverableDir` 拒绝 glob 元字符；host 侧只接受 desk 内真实存在且非空的目录；`dispatch.deliverableDir` 只按该 dispatch 自身 `childSessionId`/`toSessionId` 盖章，多目录取首个真实归属；事项 `deliverableDirs` 在写入与 reconcile 时做「别的事项已声明则剔除」的归属过滤（同目录争用按最早 `createdAt` 定主），客户端只渲染 `state.deliverables` 中存在的目录。代价：历史错配数据只能读取端降级，不能凭空恢复正确归属。
- **Slice 3 · Wave 3 工作台搬家（BUG-437）**：搬家前把旧台顶层内容（`README.md`、用户文档、`deliverables/`、`inbox/` 等，排除 `.cabinet-desk`）复制进新台，目标已存在的条目保留不覆盖并计入警告；横幅改成「已迁移 N 个文件；M 项冲突保留原样」；旧台路径在成功提示中保留可追溯。代价：大目录多一次复制耗时；不删除旧台（数据安全优先）。
- **Slice 4 · Wave 4 客户端可用性（BUG-429/430/431/432/433/438）**：行内编辑器补「保存/取消 + 脏草稿切行确认」；时间统一走本地时区格式化并保留 UTC tooltip；左栏 rail 与 footer 改为不重叠的 flex 高度分配、`展开全部`移到 rail 顶部；阅读器滚动目标优先 `.dsha-reader-hl`；文件标签条改 `overflow-x:auto` 可滚动；审计表补 `min-width` + `table-layout:fixed` 让窄容器真正横向滚动。代价：少量 CSS 布局回归面，需多视口 CDP 复核。

## 验收标准

1. `BUG-425`–`BUG-439` 共 15 张卡全部经 `修复就绪` → `修复落地` → `已修` 归档至 `_backlog/_archive/fixed_bugs/`，每张卡具备非空 `## 修好定义`、`## 验收证据` 与互补回归测试。
2. `pnpm typecheck`、`pnpm test`（含 checks/spec/e2e/live 自跳）与 `pnpm verify` 全绿。
3. 客户端与布局改动补 `pnpm cdp:journeys`（或等价实机 CDP 复测），结果写入 Slice 4 证据。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · Wave 1 待决项生命周期 | `BUG-425/426/427/434/435` | `pnpm test:spec -- bug-109-114-contracts action-board-and-native-ux cabinet-host-and-roster matter-reconcile-and-routine-rmw` 全绿；并集合并 / 稳定 id / 元信息过滤 / 全文标签 / awaiting 降噪落地，5 卡归档 | 已完成 |
| Slice 2 · Wave 2 交付物归属与路径 | `BUG-428/436/439` | `pnpm test:spec -- bug-109-114-contracts action-board-and-native-ux cabinet-host-and-roster matter-reconcile-and-routine-rmw` 全绿；glob 拒绝 / dispatch 自身会话盖章 / 目录归属清洗 / 客户端只渲染真实目录，3 卡归档 | 已完成 |
| Slice 3 · Wave 3 工作台搬家 | `BUG-437` | `pnpm test:spec -- cabinet-service-contracts`（5/5）覆盖文件迁移与冲突不覆盖；`migration` 计数回传客户端，1 卡归档 | 已完成 |
| Slice 4 · Wave 4 客户端可用性与可访问性 | `BUG-429/430/431/432/433/438` | `pnpm test:spec -- action-board-and-native-ux cabinet-ui-slots`（45/45）+ `pnpm cdp:journeys` 8/8 + `pnpm walk:dirty` 4 视口全绿；6 卡归档 | 已完成 |
| Slice 5 · 全量验证、卡片归档与 Note 体检 | 全量验收与归档 | `pnpm check` 424 passed / 1 skipped（live 无 Key）/ 17 门禁绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 绿；15 张缺陷卡与 5 个切片的证据入卡 | 已完成 |

## 阶段收口 Agent Note 体检报告

- **现存总量盘点**（`git ls-files notes/`）：`implemented/` 18 篇、`rejected/` 5 篇、`archived/` 1 篇、`proposed/` 0 篇。
- **体检动作结果**：新建 0 篇 · 删除 0 篇 · 冻结 0 篇；本轮 15 项缺陷均为根因执行层修复（并集合并、稳定 id、归属清洗、文件迁移、客户端可用性），未留下需持久记录的权衡，按 [`2026-11-30-note-intake-owner-first.md`](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 计 `去向：none`；`docs/contracts/product.md` 与 `data-model.md` 已原地更新现态语义。

## 关闭条件

- [x] Slice 1–5 状态均为 `已完成`；
- [x] `BUG-425`–`BUG-439` 全部归档至 `_backlog/_archive/fixed_bugs/`；
- [x] `pnpm check`、`pnpm cdp:journeys` 与 `pnpm walk:dirty` 全部通过；
- [x] 完成 `审查：agent — …`、阶段收口 Note 体检并归档本卡至 `_backlog/_archive/settled_issues/`。
