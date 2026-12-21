---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-829：非主入口席位的 `maxTokens` `agent/request` 监听被任意一次 `syncDispatchTools()` 拆除且不重建

> 严重级别：P2（`capabilities.modelProfile.maxTokens` 对非 primary 席位在正常生命周期里不生效：agent/created 时短暂绑上，随后任何 syncDispatchTools() 把它 dispose 掉）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r7-*.spec.ts 8/8 绿（修前 8 红） ｜ 去向：none

## 抓法

读码 + 假 agent 探针：非 primary 席 `bindPrimaryEffort` 后监听存在，`syncDispatchTools()` 后 disposed=1 且 disposer 被删。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-max-tokens-listener.ts
```

## 现象与现场证据

```
after bindPrimaryEffort: registered = 1 disposers has = true
after syncDispatchTools: registered = 1 disposed = 1 disposers has = false
```

- `host/roster-bridge.ts:799-804`：`syncDispatchTools` 只有 primary 才 bindPrimaryEffort，否则 `effortDisposers.get(sid)?.()` 并 delete。
- `:1045-1063`：bindPrimaryEffort 才注册 maxTokens 监听，`if (this.effortDisposers.has(sid)) return` 不重绑；`:295-296` 的 agent/created 对所有 agent 调 bindPrimaryEffort。
- 相反证据：全 tests 没有非 primary 的 maxTokens 用例；`docs/contracts/presets.md:34` 说 modelProfile 的 reasoningEffort/maxTokens 都生效。

## 根因（读码确认）

- maxTokens 监听被命名/管理成 primary-only 资产；syncDispatchTools（seat update/rotate/reconcile 都会调）只对 primary 重绑，非 primary 被 dispose 后永不重建。

## 复现

1. create 非 primary 席 `mt-seat`，`capabilities.modelProfile.maxTokens:1234`，ensureSeatSession。
2. 观察 agent/created 后 agent/request 监听已注册（1）。
3. 调 `roster.syncDispatchTools()`（或任意一次 seat update/rotate/reconcileSeats）。
4. 再观察：监听被 dispose（disposed=1），effortDisposers.has(sid)===false；此后 maxTokens 不生效。

## 修复方案（候选，未选定）

- 方案 A：syncDispatchTools 对 hasProfileOverride（含 maxTokens）的席位都 bindPrimaryEffort，只对无 override/disabled 的 dispose（代价：注意空监听）。
- 方案 B：把 maxTokens 监听从 bindPrimaryEffort 拆成独立的 bindMaxTokens，按 resolveEffortProfileTarget 统一管理（代价：重构一处）。
- 方案 C：每次 seat update 后对受影响 sid 先 dispose 再 bind（代价：需处理 effortTraceKey 等状态）。

## 修好定义

- **值域**：`tests/host/round4-r7-seat-routes.spec.ts` → `BUG-829: a non-primary maxTokens agent/request listener survives syncDispatchTools()`。该 `it()` 覆盖非 primary 席位带 `maxTokens: 1234` 的监听：`ensureSeatSession()`（`agent/created` 后）`effortDisposers` 有该 sid；`syncDispatchTools()` 后仍在、再调一次仍在；无 modelProfile override 的非 primary 仍不绑定（`resolveEffortProfileTarget` 原判定，未改）；disabled 席位仍按旧路径 dispose。
- **表示**：不适用——本缺陷是监听生命周期管理（谁该持有 listener），不涉及同一语义的别名/编码/路径拼写。
- **时序**：同一 `it()`：`ensureSeatSession()` → `agent/created` 绑定 → 任意 `syncDispatchTools()`（seat update / rotate / reconcile 都会调）不拆除 → 再调一次仍幂等（disposers 仍在）。HMR dispose 时 `effortDisposers` 仍全量释放（既有 `cabinet-host-hmr-safety.spec.ts` 守）。
- **相反证据**：`tests/host/cabinet-host-hmr-safety.spec.ts > tools, prompt section, diagnostics command, services, agent-bound hooks and the hard guard vanish on fiber dispose while native built-ins stay`；`docs/contracts/presets.md`「`maxTokens` 经 `agent/request`（`prepend: true`）生效」；`tests/host/cabinet-routes.spec.ts` 的 seat 生命周期 suite（12 文件 93 passed）。

## 修复落地（2026-12-21）

变更：
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts`：`syncDispatchTools` 的 effort 分支由 `isPrimarySeatId(seat.id)` 改为 `resolveEffortProfileTarget(agent) !== undefined`（primary 或带 profile override 的非 primary 都保留/绑定，其余才 dispose）；`syncSeatEffort` 先 dispose 再 `bindPrimaryEffort` 重绑（配合 BUG-827 让新 `maxTokens` 生效）。

回归：
- `tests/host/round4-r7-seat-routes.spec.ts > BUG-829: a non-primary maxTokens agent/request listener survives syncDispatchTools()`：修前红（`expected false to be true`：`effortDisposers` 无该 sid）→ 修后绿。
- 相邻 suite：同 BUG-827 的 12 文件 93 passed；`tsconfig.host.json` typecheck ok。
