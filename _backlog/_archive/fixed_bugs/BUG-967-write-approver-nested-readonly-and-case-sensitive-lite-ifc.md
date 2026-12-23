---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-967：`WriteApproverState` 自动放行写入嵌套 `read` 只读授权子目录，且对小写 `lite-ifc` 升级原因静默放行

> 严重级别：P1（五条件窄范围自动审批纵深防御失守，破坏 BUG-168 最长前缀 `read` 优先规则）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/WriteApprover）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 调用 `WriteApproverState.shouldAutoApprove` 验证嵌套只读目录与小写 `lite-ifc` 原因。

## 现象与现场证据
- `WriteApprover nested read-only dir: true`（`authorizedDirs: [{ path: '/biz', mode: 'read-write' }, { path: '/biz/ro', mode: 'read' }]`，目标 `/biz/ro/contract.md`）。
- `WriteApprover lowercase lite-ifc reason: true`（`reason: 'lite-ifc write path check'`）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/ifc/write-approver.ts:88-102` 条件 5 仅 `.filter(d => d.mode === 'read-write')`，未复用 `guard.ts` 的最长前缀 `matchAuthorizedDir`，也未重查 `isForbiddenAuthorizedDir` 与凭据段；条件 4 用大小写敏感的 `.includes('Lite-IFC') || .includes('budget')`。

## 复现
1. 注册 `authorizedDirs = [{ path: authDir, mode: 'read-write' }, { path: authReadOnly, mode: 'read' }]`，调 `trackStart` + `shouldAutoApprove` 写 `<authReadOnly>/contract.md` → 返回 `true`。
2. 以 `reason: 'lite-ifc write path check'` 写 `<deskDir>/a.md` → 返回 `true`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：条件 5 复用最长前缀 `matchAuthorizedDir`（macOS/Windows 大小写归一）及禁根/凭据段检查；条件 4 改用 `/lite-ifc|confidential|taint|budget|credential|control/iu`。（代价：与 `guard.ts` 语义完全对齐。）
- 方案 B：条件 4 改为正向白名单，仅匹配已知的 DSH 原生 fs-sandbox 升级前缀。（代价：对未来新护栏零误放行，但升级 DSH 时需核对文案。）
## 修好定义
- 值域：嵌套 `read` 只读 `authorizedDirs`、禁止根（`shared/confidential`/`dshHome`/`dataDir`）与小写 `lite-ifc` 原因均不自动放行（`tests/core/ifc-s2-guards.spec.ts` BUG-967）。
- 表示：复用 `guard.ts` SSOT `matchAuthorizedDir`（含 `darwin`/`win32` 大小写归一）。
- 时序：不适用（同步审批判定）。
- 相反证据：对齐 `security.md` §1.4 与 BUG-168 最长前缀只读优先规则。
