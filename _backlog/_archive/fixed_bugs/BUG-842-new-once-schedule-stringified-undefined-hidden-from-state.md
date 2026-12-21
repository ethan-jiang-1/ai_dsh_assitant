---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-842：`scheduleTargetSessionId` 把 `new_once` 目标的缺失 sessionId stringify 成 `"undefined"`：/api/cabinet.state 里这种 schedule 完全不可见

> 严重级别：P2（scheduleTargetSessionId 把 new_once 目标的缺失 sessionId stringify 成 "undefined"；state-and-seat.ts:455-463 用 targetSid 判 bucket → new_once schedule 在 state 里完全不可见）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

表示轴：`schedule-helpers.ts:18-20` 的 `entry.target.kind === 'new' ? undefined : String(entry.target.sessionId)`；造 new_once schedule 看 state。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-newonce-schedule-hidden.ts
```

## 现象与现场证据

```
scheduleTargetSessionId(new_once) = "undefined"
scheduleTargetSessionId(new)      = undefined
state schedulesBySeat titles: ["BOUND 提醒"]
NEWONCE visible? false
BOUND visible? true
```

- `host/schedule-helpers.ts:18-20`；`host/routes/state-and-seat.ts:455-463` 用 targetSid 判 bucket。
- vendor `schedule/src/types.ts:380-390`（ScheduleTarget 三型）、`index.ts:432`（省略 target 默认 new_once）、`tool-schedule/src/index.ts:234`（TARGET_CHOICES 含 new_once）。
- 相反证据：`cabinet-routes.spec.ts:1891-1894` 只测 targetKind==='session' 与 'new'，没测 new_once。

## 根因（读码确认）

- new_once 的 target 无 sessionId → String(undefined) = "undefined"（字符串），被当 session id 使用 → bucket 落空。

## 复现

1. `probe-newonce-schedule-hidden.ts` → new_once visible false、bound true。
2. 用 tool-schedule 建 targetKind new_once 的 schedule → /api/cabinet.state 的 schedulesBySeat 看不到它。

## 修复方案（候选，未选定）

- 方案 A：scheduleTargetSessionId 对 new_once 返回 undefined（与 new 同处理），并在 state 里给它单独 bucket（代价：小）。
- 方案 B：state 按 target.kind 显式分类而非依赖 sessionId 字符串（代价：中）。

## 修好定义

> 回归落点：`tests/host/round4-r8-host-misc.spec.ts`

- **值域**：target.kind ∈ session / new / new_once（含 real vendor new_once 保留 sessionId 的情形）。`it('BUG-842 new_once schedules are visible in cabinet.state primary bucket')` 覆盖 new_once 与 session 对照。
- **表示**：`scheduleTargetSessionId` 只对 `kind === 'session'` 返回 sessionId；new/new_once 都返回 undefined，state 归入 primary 的 schedulesBySeat bucket（targetKind 仍 'new'）。同测试断言 helper 与 state 输出。
- **时序**：创建 new_once schedule → GET /api/cabinet.state（handleGetState）即可见；无状态迁移。同测试。
- **相反证据**：`tests/host/cabinet-routes.spec.ts` 的 `BUG-466: /api/cabinet.state surfaces active Matter schedules and DSH 0.2.2 manual target.kind=new schedules on the primary seat`（session/new 分桶不变）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/schedule-helpers.ts` — `scheduleTargetSessionId` 仅 `target.kind === 'session'` 返回 sessionId；`new` 与 `new_once` 均返回 `undefined`，state 路由据此把 new_once 归入 primary 的 `schedulesBySeat` bucket（`targetKind: 'new'`）。
- **回归**：`tests/host/round4-r8-host-misc.spec.ts` → `BUG-842 new_once schedules are visible in cabinet.state primary bucket`。修前红：`expected 'undefined' to be undefined`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
