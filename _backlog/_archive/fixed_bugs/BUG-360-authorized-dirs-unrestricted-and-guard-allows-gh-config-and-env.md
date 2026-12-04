---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-360：`parseAuthorizedDirs` 放行任意高敏目录，且授权覆盖 `userHome` 后 `guard.ts` 允许读取 `.config/gh` 令牌与 `.env`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `cabinet-routes.ts` 的 `parseAuthorizedDirs`（第 83–98 行）在通过 HTTP 接口配置席位 `authorizedDirs` 时只检查是否为绝对路径与合法 `mode`，完全未禁止将 `/`、`~`（`userHome`）、`<dshHome>/sessions` 或 `<cabinetHome>/shared/confidential`（即便是 `internal` 外联档席位）写入 `cabinet.yaml`。
2. `checkHardGuardSync` 的 `matchesCredentialPath` 仅拦截 `.ssh`、`.aws`、`.gnupg` 与文件名含 `credential`/`token` 等路径；一旦某个席位被授权读取 `userHome` 或父目录，外联档即可直接读取 `~/.config/gh/hosts.yml`（GitHub CLI OAuth 凭证）及 `*.env` 环境变量密钥文件。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L83-L98) 与 [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts#L95-L118)。
2. `tsx` 实测 `extRootAuthCtx`（`cabinet-external`，`authorizedDirs: [{ path: userHome, mode: 'read' }]`）：
   - `[CORE9] authDirRootBypass` 中 `readGhHosts`（`.config/gh/hosts.yml`）与 `readEnv`（`private.env`）均返回 `undefined`（允许读取）。

## 修复方案（候选，未选定）

- 在 `parseAuthorizedDirs` 与 `validateCabinetManifest` 中禁止授权 `/`、`userHome`、`dshHome`、`cabinetHome`（含 `sessions/`、`shared/confidential`）。
- 扩充 `matchesCredentialPath` 黑名单（纳入 `.config/gh`、`.npmrc`、`.pypirc`、`.netrc`、`.docker/config.json` 与 `*.env` / `.env*`）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
