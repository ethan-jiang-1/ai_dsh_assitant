---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-147：`/api/cabinet.conflict` 采纳时不替换旧条目、将 `[delete]` 原文写入记忆、触顶静默丢弃却返 200 且允许重复采纳；`/api/cabinet.memory-proposal` 允许 `dismiss` 已生效提案阻断撤回

> 严重级别：P1（用户显式操作静默丢数据与状态机约束缺失）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑路由确认）｜状态：排查中

用户在「记忆与成果」面板采纳一条记忆冲突或操作记忆提案时，HTTP 返回 `200 ok: true` 必须与磁盘真实状态一致。实测表明当目标记忆文件触及 200 行/25 KB 上限时，冲突采纳接口会静默丢弃写入却仍标该冲突为已采纳并返回 `200`；此外已解决冲突可被重复采纳导致重复追加，已生效提案可被 `dismiss` 导致永久失去 1-click `revert` 能力。

## 现象与现场证据

1. 运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`（CASE 4 与 CASE 8）与 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-04-brain-memory-conflicts.ts`（Case 3A–3C）实测输出：
   - **不替换旧矛盾条目（Case 3A）**：`USER.md` 原有 `- **沟通风格**：先给结论`，用户采纳 `proposedClaim: '**沟通风格**：先给背景再给结论'` 后返回 `200 ok: true`，但磁盘 `USER.md` 变为两条自相矛盾的条目永久并存；
   - **`[delete]` 删除冲突把字面 `[delete]` 写进记忆（Case 3C）**：后台巩固生成的 `proposedClaim: '[delete] **旧规则**：周五不发版'` 被采纳后，直接向 `USER.md` 追加 `- [delete] **旧规则**：周五不发版`；
   - **触顶静默丢数据（CASE 4a / Case 3B）**：`shared/MEMORY.md` 达 200 行上限后，调用 `POST /api/cabinet.conflict { id, resolution: "accept_proposed" }` 返回 HTTP **`200 { ok: true, writtenFileKey: "shared/MEMORY.md" }`**，冲突在 `shared/conflicts.json` 被永久标为 `accept_proposed`，但磁盘 `shared/MEMORY.md` **根本未写入新主张**（`Claim actually written?: false`）；
   - **已解决冲突可重复采纳刷出重复条目（CASE 4b）**：对已 `accept_proposed` 冲突再次提交 `accept_proposed`，返回 HTTP `200` 并在 `shared/MEMORY.md` 追加重复条目（`occurrences in MEMORY.md: 2`）；
   - **已生效记忆提案允许 `dismiss` 永久封死撤回（CASE 8）**：对 `status: "applied"` 提案调用 `POST /api/cabinet.memory-proposal { id, action: "dismiss" }` 返回 HTTP **`200`**，状态改为 `dismissed` 而原 bullet 仍留在 `USER.md`；随后调用 `action: "revert"` 返回 `409 Proposal ... is not applied (dismissed)`，一键撤回彻底失效。

## 根因（读码确认）

1. [cabinet-routes.ts:530-547](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L530-L547)：`handleConflict` 未守卫 `target.status !== 'pending'`；第 538 行写死 `const next = \`${current.trimEnd()}\n- ${target.proposedClaim}\n\`` 直接追加而不替换 `target.existingClaim`，也未处理 [consolidate.ts:201](../../packages/cabinet-core/src/brain/consolidate.ts#L201) 产生的 `[delete] ` 前缀、未走 `normalizeMemoryBullet` 清洗；且第 539 行 `if (checkMemoryCap(current, next, target.targetFile) === undefined)` 失败时**缺少 `else` 分支返回 `422`**，直接继续落盘标已解决并返回 `200`。
2. [cabinet-routes.ts:739-741](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L739-L741)：`handleMemoryProposal` 的 `dismiss` 分支缺少 `if (target.status !== 'pending') return jsonRes(..., 409)` 状态守卫。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`。
2. 观察 CASE 4：200 行满载时 `POST /api/cabinet.conflict` 返回 `200`、`writtenFileKey: "shared/MEMORY.md"`，冲突变为 `accept_proposed`，但磁盘文件未写入新条目；二次提交返回 `200` 且产生重复 bullet。
3. 观察 CASE 8：对已 `confirm` 提案执行 `dismiss` 返回 `200`，随后执行 `revert` 返回 `409` 且 bullet 仍滞留 `USER.md`。

## 修复方案（候选，未选定）

- **方案 A（推荐：严格状态机守卫 + 触顶返回 `422`）**：`handleConflict` 入口校验 `target.status === 'pending'`（否则返回 `409`），`checkMemoryCap` 拒绝时直接返回 HTTP `422` 且不修改 `conflicts.json`（与 `handleMemoryProposal` 对齐）；`handleMemoryProposal` 的 `dismiss` 仅允许 `target.status === 'pending'`（否则返回 `409`）。代价：前端若对非 `pending` 项误点需正常展示 `409`/`422` 错误提示。
- **方案 B（幂等重复 `resolution` + 触顶返回 `422`）**：对 `handleConflict` 重复提交同一 `resolution` 返回 `200` 且不重复写文件，提交不同 `resolution` 返回 `409`；触顶仍严格返回 `422`。优点：对网络重试更宽容；缺点：状态机略复杂于方案 A。
