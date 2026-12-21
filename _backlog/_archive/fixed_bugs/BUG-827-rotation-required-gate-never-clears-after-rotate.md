---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-827：席位能力/密级变更的 `rotation_required` 门永远无法靠「开启新篇章」解除；无 capabilities 席位仅改名字也被 409

> 严重级别：P1（席位有 currentSessionId 后，改 fsMode/calc/sessionRecall/disableNativeTools/reasoningEffort 或 clearance 永远 409；文案让用户「开启新篇章」，照做后仍 409；唯一绕道「停用→改→启用」跳过守卫，旧会话仍绑旧能力/旧密级）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r7-*.spec.ts 8/8 绿（修前 8 红） ｜ 去向：none

## 抓法

合同定向 + 真实路由探针：create → ensureSeatSession → update caps → 409 → rotate → 再 update 仍 409；另测无 capabilities 的席位客户端默认 fsMode 导致改名 409。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-rotation-required.ts
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-client-edit-409.ts
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-disable-bypass.ts
```

## 现象与现场证据

```
create 200
session sess-2
caps change on live seat -> 409 rotation_required 能力/密级变更需要先为该席位开启新篇章；当前活会话仍在使用旧能力。
rotate -> 200 "sess-3"
after rotate currentSessionId = sess-3
caps change after rotate -> 409 rotation_required ...
clearance change after rotate -> 409 rotation_required ...
disable -> 200 ; clearance change while disabled -> 200
```

client-edit-409：`create (no capabilities) -> 200 caps undefined`；`client-style rename -> 409 rotation_required`。
disable-bypass：停用→改→启用 200，旧会话 sess-2 仍绑定（密级还是 internal）。

- `host/routes/state-and-seat.ts:778-781`：`liveSession = existing.currentSessionId !== undefined && existing.disabled !== true`。
- `state-and-seat.ts:582-587` 的 rotate → `core/roster/rotation.ts:316` 轮转后又写新 `currentSessionId`；全仓没有其它「开启新篇章」会清空它。
- `client/panels/cabinet-panel.tsx:188-191`：保存总写 `tools.fsMode = draft.fsMode`（默认 read-write）→ 与 undefined 判 capsChanged。
- 相反证据：`tests/host/cabinet-routes.spec.ts:337-392` 只在无 currentSessionId 的席位改 caps；没有 live 席位同 preset 改 caps/clearance 的测试。

## 根因（读码确认）

- `liveSession` 只看 currentSessionId 是否存在，不看会话是否空白；rotate 后仍存在 → 门永远闭合。客户端把缺省 fsMode 表示成 read-write → undefined 与 read-write 判不同。

## 复现

1. `POST /api/cabinet.seat {action:'create', id:'rot-seat', preset:'cabinet-general', clearance:'internal'}`。
2. `ensureSeatSession('rot-seat')`（或 seat-direct）绑定 currentSessionId。
3. `POST /api/cabinet.seat {action:'update', seatId:'rot-seat', capabilities:{tools:{fsMode:'read-only'}}}` → 409 rotation_required。
4. `POST /api/cabinet.seat {action:'rotate', seatId:'rot-seat'}` → 200；再第 3 步 → 仍 409。
5. 另一条：create 不传 capabilities → 按客户端载荷 `capabilities:{tools:{fsMode:'read-write'}}` 只改 displayName → 409。

## 修复方案（候选，未选定）

- 方案 A：把「空白新会话」视作非 live（用 sessionController 的 blank 判定）：轮转后的空会话允许改能力（代价：需确认 blank 权威来源）。
- 方案 B：能力/密级变更与 preset 变更同路：提交后自动 rotate 再落新能力（代价：每次小改都换会话）。
- 方案 C：rotate 成功时清空/标记 currentSessionId 待重绑，或记 pending capability change（代价：新增状态）。
- 方案 D（至少消第二条）：capsChanged 用语义比较、规范化客户端缺省 fsMode（代价：只治标）。

## 修好定义

- **值域**：`tests/host/round4-r7-seat-routes.spec.ts` → `BUG-827: rotation_required clears after rotating onto a blank session; default fsMode is not a change`。该 `it()` 覆盖：无 `capabilities` 的席位收到客户端默认 `{ tools: { fsMode: 'read-write' } }` 只改名 → 200；已开始（`blank=false`）的会话改 caps → 409 `rotation_required`；`rotate` 后的空白会话改 caps / clearance → 200；`sessionController.list` 抛错（blank 不可得）→ 仍 409（fail-closed）；空白会话一旦 started → 改 clearance 再次 409。会话不在 list 中走同一 `undefined` 分支，按 fail-closed 409。
- **表示**：同一 `it()`：省略 `capabilities` 与显式 `{ tools: { fsMode: 'read-write' } }` 按 `resolveEffectiveCapabilities` 归一为同一有效能力面（`fsMode` 缺省 read-write、`calc`/`sessionRecall` 按档位缺省），`disableNativeTools` 排序后比较；不再按原始 payload 字段是否缺省判 changed。
- **时序**：同一 `it()`：live 会话 409 → `rotate` → 空白新会话 200 → 该新会话 started 后再次 409；`sessionController.list` 不可用时不放行（409）；轮转后放行的能力写入 manifest。
- **相反证据**：`tests/host/cabinet-routes.spec.ts > serves unified state, manages seats (create/clone/update/rotate), and relocates deskDir`；`tests/host/cabinet-service-contracts.spec.ts > rotates an active seat onto a fresh session when its preset changes, keeping the blank live seat in place (BUG-083)`；`tests/host/cabinet-routes-real-http.spec.ts > serializes concurrent Promise.all RMW contention across /api/cabinet.{file,seat,matter} with deterministic 409 and clean disk state`。全 `tests/` 无 `rotation_required` 旧断言（grep 0），无旧断言需改；`docs/contracts/data-model.md` §三 6 步轮转仍成立。

## 修复落地（2026-12-21）

变更：
- `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`：新增 `blankSeatSession()`（`sessionController.list` 的 `blank`；不可得返回 `undefined` 保持 fail-closed）；`capsChanged` 改为 `resolveEffectiveCapabilities` 有效能力签名比较；`rotation_required` 门只拦非空白活会话。
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts`：`syncSeatEffort` 重绑 `agent/request` maxTokens listener，让放行到空白会话的新 `maxTokens` 生效（依赖 BUG-829 的 listener 保留）。
- `tests/host/helpers/real-cabinet-harness.ts`：`sessionController.list` 改为真实 `SessionListValue` 形状 `{ items }` 并补 `blank`（首个 `turn/start` 前为 true），使 blank 判定在真实 harness 上可验证。

回归：
- `tests/host/round4-r7-seat-routes.spec.ts > BUG-827: rotation_required clears after rotating onto a blank session; default fsMode is not a change`：修前红（`expected 409 to be 200`：rotate 后改 caps 仍 409）→ 修后绿。
- 相邻 suite：`cabinet-routes.spec.ts`、`cabinet-routes-real-http.spec.ts`、`cabinet-service-contracts.spec.ts`、`dream-coordinator-and-facade.spec.ts`、`inbox-watcher.spec.ts`、`round4-r8-inbox-watcher.spec.ts`、`round4-r8-host-misc.spec.ts`、`route-invariants-matrix.spec.ts`、`coordinator-failure-matrix.spec.ts`、`cabinet-host-hmr-safety.spec.ts`、`cabinet-host-and-roster.spec.ts`、`matter-reconcile-and-routine-rmw.spec.ts` 共 12 文件 93 passed；`tsconfig.host.json` typecheck ok。
