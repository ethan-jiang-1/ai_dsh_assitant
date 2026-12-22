---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-884：growth/proposals.ts resolveContainedPath 零软链校验且 pruneLearnedSkillOnDisk 可删除 advisors/<id>/MEMORY.md

> 严重级别：P0（软链逃逸 / 越权删改档案）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S1 4-shot 对抗复核抓出 6 项并已当场修完 · 相关 77/77 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
读码审计 `src/core/growth/proposals.ts` 的路径包含函数，并实跑 Node 24 探针在临时 `<cabinetHome>` 调用 `pruneLearnedSkillOnDisk`。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/growth/proposals.ts:414-428`（`resolveContainedPath`）仅做词法 `resolve()` + 前缀比对，未调用 `lstatSync`/`realpathSync`。
- 源码 `packages/dsh-smart-assistant/src/core/growth/proposals.ts:591-636`（`pruneLearnedSkillOnDisk`）传 `allowedPrefixes: ['skills/', 'advisors/']`，未限定 `advisors/<seatId>/skills/<slug>/SKILL.md`。
- 实跑探针输出：`P_PRUNE_MEM: {"pruneRes":{"ok":true,"record":{"targetFile":"advisors/finance/MEMORY.md","status":"applied",...}},"stillExists":false}`，直接删除了 `advisors/finance/MEMORY.md`。

## 根因（读码确认）
- `resolveContainedPath` 没有使用 `SafeBoundaryFs` 或 `realpathSync`/`lstatSync` 检查符号链接，`<dataDir>/skills/<slug>` 为软链时可逃逸出 `<cabinetHome>`。
- `pruneLearnedSkillOnDisk` 的允许前缀过于宽泛（`advisors/`），使 `growth-proposals.json` 中的 `prune` 记录可删除 `MEMORY.md`、`SOUL.md`、`seat.yaml` 等核心档案。

## 复现
1. 在临时 `<dataDir>/advisors/finance/MEMORY.md` 写入内容。
2. 调用 `pruneLearnedSkillOnDisk(dataDir, { targetFile: "advisors/finance/MEMORY.md" })`（宿主入口 `src/host/growth-coordinator.ts:959-960`）。
3. 确认返回 `{ ok: true }` 且文件已从磁盘删除。

## 修复方案（候选，未选定）
- 方案 A：将 `resolveContainedPath` 迁移至 `SafeBoundaryFs` 并对 `pruneLearnedSkillOnDisk` 强制限定 `^(?:skills/[^/]+/SKILL\.md|advisors/[^/]+/skills/[^/]+/SKILL\.md)$`（代价：若历史存在其他合法路径需确认兼容性）。
- 方案 B：在 `growth/proposals.ts` 内手补 `lstatSync` + `realpathSync` + 正则白名单（代价：重复造轮子，易与 `SafeBoundaryFs` 再次漂移）。

## 修好定义
- 值域：`tests/core/v6-slice2-growth-core.spec.ts` `S1: refuses symlink escapes and non-SKILL.md deletions in growth disk ops (BUG-884)` — 拒 `advisors/finance/MEMORY.md`、`skills/foo/sub/SKILL.md` 与目录型 `SKILL.md`（防 `EISDIR`）。
- 表示：同上 `it()` — 软链目录/软链父段拒收；`realpathSync(dataDir)` 兼容 macOS `/var -> /private/var`。
- 时序：不适用 + 理由：同步删改前置拒绝，原文件 `MEMORY.md` 保持存在且越界目标未创建。
- 相反证据：核对 `v6-slice2-growth-core.spec.ts` 全部合法 `skills/<slug>/SKILL.md` 与 `advisors/<seat>/skills/<slug>/SKILL.md` 用例 9/9 通过。
