---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-721：interrupted 派单被计为待确认告警，角色投影却报 ready（activeDispatches 权威不一致）

> 严重级别：P1（同一 activeDispatches 里 status='interrupted' 的记录被 `isDispatchAlert` 计为待确认，而 v0.5.0 的 `computeEngagementStatus` 漏判它 → 角色看板显示「就绪」，与告警口径矛盾）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

## 抓法

合同定向探索：`docs/contracts/product.md` P2 写明「`activeDispatches` 为子代理运行态权威」；对照 `isDispatchAlert`（含 interrupted）与 v0.5.0 新增 `computeEngagementStatus` 的分支集合做差分。

## 现象与现场证据

- 读码 `src/client/contract/api.ts:434`：`isDispatchAlert = d.status === 'waiting_approval' || d.status === 'interrupted'`；`src/client/contract/role-projection.ts:202-208` 的 `computeEngagementStatus` 只看 `d.status === 'waiting_approval'`、`isDispatchRunning(d)`（queued/running）→ interrupted 落到 `ready`。
- 实跑 `runtime/tmp/scratch/round2/client-board/role-projection-probes.spec.ts`：
  ```
  alert count = 1
  engagement status = ready
  role row status = ready subText = 1 matter · One
  ```
  （该 probe 的断言把现状写死为 ready。）
- 影响：左栏角标/顶部告警会提示 1 项待确认，但「幕僚角色」行、Matter 顶栏参与角色徽章（`buildMatterParticipants` 同函数）都显示 ready/已参与，用户会以为该席没事可做。

## 根因（读码确认）

- `computeEngagementStatus` 的 waiting 判定用 `dispatches.some(d => d.status === 'waiting_approval')`，没有复用 `isDispatchAlert`；`buildMatterParticipants`/`buildRoleBoardEntries` 都走它。
- 与 `isDispatchRunning` 只认 queued/running 的组合形成「interrupted 三不管」。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts role-projection-probes -t interrupted`
2. 或最小化：state.activeDispatches 放一条 `{status:'interrupted', toSeatId:'finance', matterId:'m1'}` → `countAlertDispatches(s)=1`、`buildRoleEngagements(s,'finance',…)[0].status==='ready'`、`buildRoleBoardEntries(...).find(...).status==='ready'`。

## 修复方案（候选，未选定）

- 方案 A：`computeEngagementStatus` 的 waiting 分支改用 `isDispatchAlert(d)`（含 interrupted），并补 status 文案/测试（代价：interrupted 与 waiting_approval 共用同一状态枚举）。
- 方案 B：新增独立 `interrupted` 状态（类型/文案/CSS 三处），不混入 waiting（代价：改 RoleEngagementStatus 闭集）。
- 方案 C：在 `buildMatterParticipants`/`buildRoleBoardEntries` 层叠加 `countAlertDispatches` 的口径（代价：两处投影各自兜，易漂移）。
