---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-895：isForbiddenAuthorizedDir 仅拒 covers(advisors) 而放行 advisors/<other> 与 audit/ 作为授权根或挂载根

> 严重级别：P1（授权边界逃逸 / 跨席目录挂载）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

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
