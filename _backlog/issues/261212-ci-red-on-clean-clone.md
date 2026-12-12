---
status: 待落地
opened: 2026-12-12
---

# CI 一直是红的：两个「干净 clone 才炸」的真因

> 立卡：2026-12-12 ｜ 状态：待落地 ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否 ｜ 审查：agent

**问题与期望结果：** 用 GitHub Actions API 核对后发现 `CI` 工作流在 `master` 上**连续失败至少自 2026-11-29 起**（`11b8f41`、`caceaa8`、`c330319` 全红），而本地 `pnpm check:ci` 全绿。作业注解给出真因两条，都只在**干净 clone** 上出现：

1. `tests/client/slot-runtime-integration.spec.ts:19` 里 `import * as Zod from 'zod'`，但 `zod` **从未声明为依赖**——本地能过，是因为解析到了仓库外的 `/Users/bowhead/node_modules/zod`（4.4.3，幻影依赖 + 本机私有路径）；CI 上直接 `Cannot find module 'zod'`。
2. `checks/eval/lib/harness-adapter.ts:54-55` 从 `packages/dsh-smart-assistant/lib/*.js` 取类型，而 `pnpm check` 先跑 `typecheck`、`lib/` 还没构建——干净 clone 上 `Cannot find module '.../lib/index.js'`。

期望：干净 clone 上 `pnpm check` 一次绿；CI 恢复（除需密钥的 E2E 外）。

**当前情况：** 本地一切绿灯是因为工作树有 `lib/`、且父目录恰有 `node_modules/zod`——典型的「暖工作树掩盖干净 clone」。

**未决问题：** `E2E (with-key)` workflow 在未配置 `DEEPSEEK_API_KEY` 时**按设计失败**（preflight 明确拒绝「全跳过还报绿」）；这是 GitHub Secrets 的配置缺口，不是代码缺陷。

**下一步：** 声明 zod、把 `build` 前置进 `check`、文档同步、用「移走 lib」模拟干净 clone 复跑，然后看新提交的 CI 结论。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| C1 | 根 devDependencies 显式声明 `zod@^4.6.6`（lockfile 同步） | 已落地 | `pnpm add -w -D zod@^4.6.6` → 4.6.6，lockfile +3 行 |
| C2 | `pnpm check` 增加 `build` 前置；README 说明 typecheck 需要 `lib/` | 已落地 | `check` 现为 `build && typecheck && lint && dup && test && verify` |
| C3 | 移走 `lib/` 模拟干净 clone，`pnpm check` 复跑 | 已落地 | `mv lib` 后 `pnpm check` 1m25s 全绿（17 门禁 passed） |
| C4 | 推送后核对新提交的 CI 结论 | 待做 | — |

## 验收标准

- [ ] 干净 clone 等价场景（`lib/` 缺失）下 `pnpm check` 全绿。
- [ ] 新提交的 GitHub `CI` 结论为 success（`E2E (with-key)` 的密钥缺口单列，不算本卡）。
- [ ] `pnpm verify` 17 门禁全绿。
