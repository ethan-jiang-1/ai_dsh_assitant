# vendor/dsh 的簿记（钉住的 DSH 源码）

> **最高宪章：submodule 永远以 detached HEAD 钉死在特定上游发行 tag；唯有人类维护者确定性、显性化提出要求时才可调整，且唯一手段是通过 `pnpm sync-dsh -- --tag <new-tag> --confirm-human-sync` 与上游同步，绝不裸漂、切分支或本地修改。**

| 项 | 值 |
|---|---|
| 上游 | `https://github.com/deepseek-ai/deepseek-harness.git` |
| 钉住的 tag | `dsh-v0.3.0-rc.4` |
| 精确 SHA | `22a53e17f6b4c38096bfa655da76c46f2f9887b3` |
| tag 提交时间 | 2026-12-17 |
| 本地形状 | **shallow**（`--depth 1`，升级时按目标 tag 重新 fetch） |

## 升 pin 复核要点

1. 核对 `docs/contracts/product.md` 中的 vendor override 台账（与 `packages/dsh-smart-assistant/patches/{cabinet-core,executive-shell}.patch.yml` 裸 `- id:` 覆盖逐条一致）；
2. 确认 5 条跨版本护栏（`ctx.agents.list()`、`sessionController`、Cordis `Schema`、v4 `MessageSourceMap & ContextFormed`、function 插件入口只具名导出 `name`/`inject`/`apply` 且禁 `export default`）与 `ctx.sessionQuery` / `ctx.schedule` 签名未漂移；
3. 跑满 `pnpm gen-paths && pnpm typecheck && pnpm build && pnpm test && pnpm verify`。

## 不要做的事（最高宪章 · 铁律底线）

- **绝对不改 `vendor/dsh/` 里的任何文件与 git 状态**（含源码、配置、测试、未跟踪文件与本地分支），也不私动子模块 `HEAD`；上游限制只能在本仓适配层绕行（Gate 5 在 `pnpm verify` 与 `pnpm verify:fast` 中机械阻断）；
- **不经人类确定性、显性化要求绝不调整钉位**；即便是经人类明确要求的调整，也**只能**通过 `pnpm sync-dsh -- --tag <new-tag> --confirm-human-sync` 与上游同步，禁止任何手工拉取或第二渠道；
- **不把 `@deepseek-ai/*` 写进 `packages/dsh-smart-assistant/package.json` 的 `dependencies`**（一律走 `peerDependencies`）；
- **不在 `packages/dsh-smart-assistant/src/core/` 引入任何 `@deepseek-ai/*` 依赖**。
