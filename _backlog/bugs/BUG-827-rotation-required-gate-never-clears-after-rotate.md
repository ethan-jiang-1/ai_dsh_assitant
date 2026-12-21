---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-827：席位能力/密级变更的 `rotation_required` 门永远无法靠「开启新篇章」解除；无 capabilities 席位仅改名字也被 409

> 严重级别：P1（席位有 currentSessionId 后，改 fsMode/calc/sessionRecall/disableNativeTools/reasoningEffort 或 clearance 永远 409；文案让用户「开启新篇章」，照做后仍 409；唯一绕道「停用→改→启用」跳过守卫，旧会话仍绑旧能力/旧密级）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
