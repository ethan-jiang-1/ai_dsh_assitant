---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-895：isForbiddenAuthorizedDir 仅拒 covers(advisors) 而放行 advisors/<other> 与 audit/ 作为授权根或挂载根

> 严重级别：P1（授权边界逃逸 / 跨席目录挂载）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S2 4-shot 对抗复核抓出 3 项（collections:[] / scope:shared 跨席 / pack.ts 同步）已当场修齐 · 相关 112/112 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
读码审计 `src/core/ifc/paths.ts:255-275` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/ifc/paths.ts:272` 只检查 `covers(cleanNorm, resolve(boundaries.dataDir, 'advisors'))`，不检查 `insideOrEqual(..., advisors)`；且完全未拦截 `<dataDir>/audit`。
- 实跑探针输出：`P_FORBIDDEN_AUTH: {"advisorsRoot":true,"otherSeat":false,"auditDir":false}`。

## 根因（读码确认）
- `isForbiddenAuthorizedDir` 对 `confidential` 和 `dream` 同时检查了 `insideOrEqual` 和 `covers`，但对 `advisors` 漏掉了 `insideOrEqual`，对 `audit` 与 `shared/knowledge` 整树未做保护。

## 复现
1. 调用 `isForbiddenAuthorizedDir("<dataDir>/advisors/finance", { userHome, dshHome, dataDir })` 与 `isForbiddenAuthorizedDir("<dataDir>/audit", ...)`。
2. 确认均返回 `undefined`（允许配置进 `authorizedDirs` 或 `scope: mount`）。

## 修复方案（候选，未选定）
- 方案 A：在 `isForbiddenAuthorizedDir` 中对 `audit`、`advisors`、`shared/knowledge` 补充 `insideOrEqual || covers`（若合法场景需要挂载特定席位目录须另设明确豁免参数）（代价：极小，与 `confidential`/`dream` 口径对齐）。
- 方案 B：仅补充 `audit` 拦截并在 `guard.ts` 靠运行时 5c 拦截他席目录（代价：`kb_search` 仍可绕过 5c 读取已挂载的他席 `advisors/<other>`）。

## 修好定义
- 值域：`tests/core/knowledge-and-policy-invariants.spec.ts` `BUG-895: isForbiddenAuthorizedDir rejects advisors/<other> and audit/ while preserving BUG-783 shared/knowledge alias`。
- 表示：同上 `it()` — 覆盖 `advisors/finance`、`audit`、`audit/ifc-approvals.jsonl`。
- 时序：不适用 + 理由：纯同步边界判定。
- 相反证据：依据既有 `tests/core/round4-r1-knowledge-mount-advisors.spec.ts:169`（`BUG-783`）与 `BUG-782` 合同保留 `shared/knowledge` 别名（受 `isReservedKnowledgeDir` 只读与单调地板保护）。
