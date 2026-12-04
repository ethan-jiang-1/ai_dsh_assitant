# vendor/dsh 的簿记（钉住的 DSH 源码）

> **submodule 钉 tag，精确 SHA 记在这里，升级走 `pnpm sync-dsh -- --tag <new-tag>`，不裸漂。**

| 项 | 值 |
|---|---|
| 上游 | `https://github.com/deepseek-ai/deepseek-harness.git` |
| 钉住的 tag | `dsh-v0.2.1-rc.5` |
| 精确 SHA | `b830ec950faba0a46dda564be3e2d854afed94f1` |
| tag 提交时间 | 2026-10-29 |
| 本地形状 | **shallow**（`--depth 1`，升级时按目标 tag 重新 fetch） |

## 升 pin 复核要点

1. 核对 `docs/contracts/product.md` 中的 vendor override 台账（与 `packages/dsh-smart-assistant/cordis.patch.yml` 裸 `- id:` 覆盖逐条一致）；
2. 确认 5 条跨版本护栏（`ctx.agents.list()`、`sessionController`、Cordis `Schema`、v4 `MessageSourceMap & ContextFormed`、function 插件入口只具名导出 `name`/`inject`/`apply` 且禁 `export default`）与 `ctx.sessionQuery` / `ctx.schedule` 签名未漂移；
3. 跑满 `pnpm gen-paths && pnpm typecheck && pnpm build && pnpm test && pnpm verify`。

## 不要做的事（铁律底线）

- **绝对不改 `vendor/dsh/` 里的任何文件**（含源码、配置、测试与未跟踪文件），也不私动子模块 `HEAD`；上游限制只能在本仓适配层绕行（Gate 5 在 `pnpm verify` 与 `pnpm verify:fast` 中均机械阻断）；
- **不把 `@deepseek-ai/*` 写进 `packages/dsh-smart-assistant/package.json` 的 `dependencies`**（一律走 `peerDependencies`）；
- **不在 `packages/cabinet-core/` 引入任何 `@deepseek-ai/*` 依赖**。
