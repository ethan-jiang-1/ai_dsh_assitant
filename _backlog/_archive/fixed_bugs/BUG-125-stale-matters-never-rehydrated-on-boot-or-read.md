---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-125：存量事项启动与读取时从不按交付物契约回检，历史草稿继续虚标「✓ 已交付」且待拍板聚合永不亮起

> 严重级别：P1（信任与升级实效级）｜发现：2026-12-01（HEAD `f91db37` 端到端实机 CDP 截图实测）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
尽管 BUG-109/110/111 已合入修复，但用户打开已有工作台（`runtime/harness-home`）时，界面依然满屏虚假「✓ 已交付」、客厅毫无「待你拍板」汇总条、`户外Party采购方案` 仍显示 0 份交付物、老脏摘要 `"分两处看，我说明白："` 仍钉在总览板上——用户升级后体验与修前几乎无异。

## 现象与现场证据

1. 实机启动 `pnpm start`（`http://127.0.0.1:60111/`，代码 HEAD `f91db37`）并经 CDP 截图核验：
   - 客厅底栏 Dock（`runtime/tmp/ux-e2e-walk/02-lobby-sidebar-expanded.png`）仍显示绿色 `• 专事「运营团队大型活动策划」已交付 [进入查看]`，未见 `N 个事项在等你` 汇总条；顶栏仍显示 `幕僚团 · 3 位待命`；
   - 客厅「进展与成果 → 活跃专事总览（7）」（`23-lobby-progress-top.png`）中 6 条存量草稿事项仍全部标绿 `✓ 已交付`、0 条待拍板项，且 `AI 公司收购`、`太太的 BBQ Party`、`研发部门改造与工具投资` 仍展示老脏摘要（如 `"分两处看，我说明白："`）；
   - 右栏直接打开 `运营团队大型活动策划` 的交付物（`14-right-sidebar-reader.png`），正文抬头赫然写着 `状态：for review ... 本周定档：主人 12-04 前在"低/中/高三档 + 活动日"上勾选一项`，与左栏 `✓ 已交付` 直接矛盾；
   - `户外Party采购方案（水果+烧烤）`（`22b-matter-outdoor-progress.png`）仍停在 `对话中`、`成果与正式文档 (0)`，尽管桌台 `deliverables/2026-12-01-outdoor-party-procurement/` 下存在 3 份真实文件。

## 根因（读码确认）

1. [roster-bridge.ts:684](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L684)（`syncMatterFromDispatch`）与 [roster-bridge.ts:721](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L721)（`handleMatterTurnEnd`）是 `inspectDeliverables()` 的唯二调用点——仅在**新事件写入时刻**触发；
2. [cabinet-routes.ts:229](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L229)（`handleGetState`）直接返回 `host.getMatters()` 的磁盘静态快照，启动时的 `reconcileSeats()` 与读取路径均未对未归档存量事项按当前磁盘交付物重新校验契约状态（`draft`/`for review` → `pending_confirm`、`pendingItems` 提取）或补全遗失的 `deliverableDirs`。

## 复现

1. 在含既有 `matters.json`（历史 `status: "delivered"` 但交付 README 自述 `draft`/`for review`，或历史遗失 `deliverableDirs`）的 home 上执行 `pnpm start`；
2. 打开浏览器查看客厅底栏 Dock、顶栏胶囊与「进展与成果 → 活跃专事总览」；
3. 观察：所有存量草稿事项仍标 `✓ 已交付`，待拍板聚合条不出现，老脏摘要与丢失目录无自愈。

## 修复方案（选定）

- **方案 A（选定）**（启动一次幂等回检 + 读取时轻量校验）：在 `reconcileSeats()` 或 `CabinetHostService` 加载活跃 `matters` 时，对未归档事项跑一次 `inspectDeliverables()`，当文件自述 `draft`/`for review` 或存在未决项时幂等刷新 `status`/`pendingItems` 并按派单关联补齐 `deliverableDirs`。代价：启动多一次毫秒级本地文件头扫描（仅活跃事项，不扫归档）。
- **方案 B（未选，理由见下）**（仅在 `/api/cabinet.state` 派生叠加态，不改写磁盘）：保留 `matters.json` 原样，仅在返回前端 JSON 时基于 `listDeliverableBundles()` 动态覆盖展示态与待拍板项。代价：磁盘 `matters.json` 与界面视图长期分裂，且 `pnpm diagnose` 等离线工具仍看到旧假状态。

## 修好定义

1. 已有 home（历史 `status: delivered` 但交付 README 自述 `draft` / `for review`）启动并首次读取 `/api/cabinet.state` 后，未归档事项状态为 `pending_confirm`、`deliverableState` 与该自述一致；界面 0 条虚假「✓ 已交付」。
2. 历史遗失 `deliverableDirs` 的事项，按 `dispatches.json` 已落盘的目录补齐；「成果与正式文档」计数与磁盘实际文件一致。
3. 回检提取的待拍板项进入 `pendingItems`，客厅顶栏出现「N 个事项在等你 · M 项」聚合条。
4. 幂等：无变化时 `matters.json` 不被重写（内容与 mtime 不变）；归档事项永不复查。
5. 磁盘 `matters.json` 与 `/api/cabinet.state`、`pnpm diagnose --cabinet` 三处看到同一状态，不再出现「界面绿、文件草稿」的分裂。
6. 测试：`tests/host/` 一条 spec 用临时 home 构造脏 `matters.json` + 真实交付文件，断言 1–4；并有一条「干净 home 二次读取零写入」的幂等用例。

## 验收证据

- 代码：`CabinetRosterService.reconcileActiveMatters()` 对每个未归档事项以「自身声明的目录 ∪ 派单记录到的目录」为准，重算 `status` / `deliverableDirs` / `deliverableState` / `pendingItems` / `pendingQuestion` / `summary`；`runReconcileSeats()` 收尾与 `handleGetState()` 各调一次，后者覆盖首次打开与后续读取。字段级比较决定是否落盘，扛住「读取即写」。
- 两处结论提取修正（修后才有可用摘要）：`summarizeDeliverableConclusion` 跳过 header 元信息引用行（`> 版本 v1.0 · 状态：draft`），并把「加粗的一句话结论」当内容而非小节标题（真实交付物正是这么写的）；否则回检会把元信息当摘要、或什么也抽不到。
- 单测：`tests/host/matter-rehydrate.spec.ts`（脏 `matters.json` + 真实交付目录 + 派单目录回填 + 归档豁免 + 二次调用零写入且 mtime 不变）；`tests/core/bug-109-114-contracts.spec.ts` 追加两条结论提取断言。
- 实机（复用 `runtime/harness-home`，`pnpm walk` 同轮转绿）：修前 6 个事项 `status: delivered` / `deliverableState: null` / `pending 0` / 摘要为 `"分两处看，我说明白："` 等碎片；修后这批全部 `pending_confirm`，`state` 为 `review`/`draft`，3 个事项回检出 4 条待拍板项，摘要换成交付物自己的结论句（`有条件批准：…` / `不要现在签年度框架合同：…` / `开一场 300 人…`），仅捕获过 header 元信息的那条按「元信息不是摘要」清空。
- **残余（未修，记录在案）**：`户外Party采购方案（水果+烧烤）` 的派单记录 `deliverableDir` 为空、磁盘目录也未被任何派单认领，本仓不按相似目录名猜测，故该项仍显示 0 份交付物；这属于派单落库时丢了目录（另一条缺陷面），不在本卡「按记录回填」的射程内。
