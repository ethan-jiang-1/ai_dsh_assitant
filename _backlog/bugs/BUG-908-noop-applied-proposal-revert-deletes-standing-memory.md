---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-908：重复确认/remember_preference noop 仍标 applied 且无 applyRecord，revert 误删既有常驻记忆

> 严重级别：P1（撤销误删 / 状态机失真）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts:291-299,326-349` 与 `src/host/brain-hooks.ts:450-485`。

## 现象与现场证据
- 当目标条目已存在于 `USER.md` 时，`facade.applyOperation` 返回 `{ ok: true, changed: false, record: undefined }`（`memory-write-facade.ts:535-545`）。
- `brain-routes.ts:291-299` 仍将该提案标记为 `status: 'applied'`。
- 后续点击「撤回」时（`:326-349`），因 `linkedApply === undefined` 回落至裸 `revertMemoryBullet` + `writeBrainFile`，绕过门面（无快照/无审计）并直接删除了原本就存在的记忆条目。

## 根因（读码确认）
- 未区分“本次实际写入并产生逆补丁”与“内容已存在（noop）”，且 `revert` 缺少对无 `linkedApply` 提案的安全拒绝。

## 复现
1. 在 `USER.md` 预置 `- 偏好简洁回复`。
2. 提交并确认一条完全相同的提案（标记为 `applied`，但无 `applyRecord`）。
3. 对该提案调用 `POST /api/cabinet.memory-proposal { action: "revert" }`，观察原有条目被删除。

## 修复方案（候选，未选定）
- 方案 A：当 `applied.changed === false` 时标记为 `already-present` 或 `dismissed`（不标 `applied`），且 `revert` 遇无 `linkedApply` 时拒绝删盘（代价：需核对 UI 按钮文案与既有测试）。
- 方案 B：保留 `status: 'applied'` 但记录 `noop: true`，撤回时仅改状态不碰磁盘（代价：语义易混淆）。
