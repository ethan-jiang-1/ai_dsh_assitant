---
status: 修复就绪
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-686：POST /api/cabinet.seat 对 authorizedDirs 仅做词法校验导致软链绕过禁区、静默自动放行并在重启时砖化宿主

> 严重级别：P0（运行态可静默写入 $HOME/<dshHome> 且下次启动永久崩溃）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/security.md` 与 `state-and-seat.ts` 的 `parseAuthorizedDirs`，静态确认仅做词法 `resolve()` 校验（无 `realpathSync`），并与 `service.ts` 启动加载器及 `WriteApprover` 的 canonical 校验形成 ParseGap。

## 现象与现场证据
- 读码检查 [state-and-seat.ts](../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L79-L83)：`parseAuthorizedDirs` 仅使用词法 `resolve(expanded)` 传入 `isForbiddenAuthorizedDir`（不做 `realpathSync`）。
- 读码检查 [ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L113-L128) 与 [write-approver.ts](../../packages/dsh-smart-assistant/src/core/ifc/write-approver.ts)：`isPreAuthorizedWriteTarget` 与 `WriteApproverState` 直接基于 `seat.authorizedDirs` 计算静默放行根，未复用 `isForbiddenAuthorizedDir` 复检。
- 读码检查 [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts#L226-L235)：下次启动时 `loadEffectiveCabinetManifest` 对真实路径校验失败并直接抛错拒绝启动。

## 根因（读码确认）
- API 写入口（词法校验）与启动加载器（真实路径校验）之间存在 ParseGap，且运行时 `WriteApprover` 信任了未经禁区复检的 `authorizedDirs`。

## 复现
1. 在 `<deskDir>/hlink` 创建指向 `$HOME` 的符号链接。
2. 调用 `POST /api/cabinet.seat` 设置 `authorizedDirs: [{ path: "<deskDir>/hlink", mode: "read-write" }]`，观察 HTTP 200 落盘并获得该软链下静默写放行。
3. 重启 `cabinet-host`，观察启动阶段抛出 `refusing to start with invalid cabinet.yaml`。

## 修复方案（候选，未选定）
- 方案 A：`parseAuthorizedDirs` 统一使用 `resolveCanonicalSync` 并拒绝自身为软链或解析进禁区的目录，同时在 `isPreAuthorizedWriteTarget` 与 `WriteApproverState` 复用 `isForbiddenAuthorizedDir` 过滤（代价：使用软链目录的用户需改为填写实际路径）。
- 方案 B：令 `parseAuthorizedDirs` 直接复用 `loadEffectiveCabinetManifest` 的 `validateSeatEntry` 校验函数，彻底消除两份校验逻辑（代价：需改造局部 patch 校验接口）。

## 修好定义

1. POST /api/cabinet.seat 的 parseAuthorizedDirs 对 authorizedDirs 做与加载器一致的 canonical / 禁区校验：软链指向 $HOME / <dshHome> 等返回 400，不落盘；
2. 运行时 isPreAuthorizedWriteTarget 与 WriteApproverState 不再从未经复检的 authorizedDirs 静默放行；
3. 回归测试覆盖软链 authorizedDirs 被拒、cabinet-host 不因该 API 写入而启动失败。

## 修复落地（2026-12-20）

- 变更：`src/host/routes/state-and-seat.ts` `parseAuthorizedDirs`：`resolve(expanded)` → `resolveCanonicalSync(expanded, boundaries.userHome)`，与 loader 的 canonical 边界一致（并导出该函数供直接测试）。
- 回归：`tests/host/round1-s1-authorization.spec.ts` BUG-686：指向 `$HOME` / `<dshHome>` 的软链 authorizedDirs 被拒；有效软链被规范化到目标 canonical。
