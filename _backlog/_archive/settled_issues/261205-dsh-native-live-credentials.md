---
status: 已结
opened: 2026-12-05
---

# 收口：真模型测试与行为评测直连 DSH 原生 Credential 存储

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 零 `DEEPSEEK_API_KEY` 环境变量下实跑 `--lane live`、`pnpm eval -- --mode live --suite cabinet_customization`、`sdk` 子进程鉴权及全仓 `pnpm check && pnpm probe:gates` 全绿 ｜ 可关闭：是

## 外部结果三要素

- **触发**：当前 `tests/live/advisor-smoke.live.e2e.ts` 仅读取环境变量 `process.env.DEEPSEEK_API_KEY`，`checks/eval/run.mjs` 仅读取环境变量与 `.env.local`；即使开发 DSH home（`runtime/harness-home/.credentials.yaml`）早已存好 DSH 原生凭据，两处真模型入口仍跳过或报缺 Key，迫使用户重复输入/导出 `DEEPSEEK_API_KEY`。同时仓库里已有的 `tools/dev/lib/dev-credentials.mjs` 无人调用且用脆弱正则手抄解析、不支持 `deepseek-account` 账号授权记录，且 `advisor-smoke.live.e2e.ts` / `suite.yaml` 潜伏默认模型名与会话落盘路径错误。
- **用户得到**：`tests/live/` 与 `pnpm eval -- --mode live` 统一通过 DSH 原生 `@deepseek-ai/dsh-credentials-local` 解析 `<devHome>/.credentials.yaml`（`runtime/harness-home` 或 `ASSISTANT_DSH_HOME`，严守双 home 铁律不碰 `~/.dsh`；同时兼容 CI 环境变量 `DEEPSEEK_API_KEY` 与 `.env.local` 兜底），同时支持 API Key（`deepseek-official`）与 DeepSeek Account 授权（`deepseek-account`），并在每个隔离临时 home 内以 `0600` 临时投影 `.credentials.yaml` 交由真实 `LocalCredentialProvider` 读取，绝不修改开发 home 凭据文件、绝不要求用户重复输入 Key。
- **完成条件**：单源凭据模块、真实 `live` 冒烟测试、真实 `pnpm eval -- --mode live --suite cabinet_customization`、负例单测与全仓 `pnpm check && pnpm probe:gates` 全绿，文档同步后归档本卡。

---

## 验收标准

| 行为 | 类别 | 输入 / 前置状态 | 通过 / 失败信号 | 负例与恢复路径 | 证据归属 | 人工裁决 |
|---|---|---|---|---|---|---|
| DSH 原生凭据解析与隔离投影 | Deterministic | `version: 1` `.credentials.yaml`（含 `refs.DEEPSEEK_API_KEY` 或 `records['deepseek-account-platform/default']`）、`profile` 默认模型配置、环境变量与 `.env.local` | 经 `@deepseek-ai/dsh-credentials-local` `parseCredentialsDocument` 解析（零影子正则）；`stageIsolatedCredentials` 落出 `0600` 隔离副本且仅包含目标凭据；绝不打印明文 Key | 权限过宽/畸形 YAML/空文件报错或安全回退，绝不静默读 `~/.dsh`（Gate 9） | `tests/checks/dev-credentials.test.mjs` | 无 |
| `live` 冒烟测试直连 DSH 凭据真跑 | Orchestration (Live) | 未导出 `DEEPSEEK_API_KEY`，仅凭 `runtime/harness-home/.credentials.yaml` | `node checks/test/run.mjs --lane live` 真实执行 1/1 PASS（0 skipped），落盘会话日志可独立重读且 token usage 非零 | 显式设置 `ASSISTANT_SKIP_LIVE=1` 或无任何凭据时诚实自跳并打印 `SKIP` | `tests/live/advisor-smoke.live.e2e.ts` · `node checks/test/run.mjs --lane live` | 无 |
| `pnpm eval -- --mode live` 直连 DSH 凭据 | Orchestration (Live) | 未导出 `DEEPSEEK_API_KEY`，仅凭 `runtime/harness-home/.credentials.yaml` | `pnpm eval -- --mode live --suite cabinet_customization` 真实调用线上 DeepSeek 模型并产出隔离报告（`sdk` 与 `cabinet-host` 双引擎均经真实 `LocalCredentialProvider` 鉴权） | 无凭据时退出码 2（`BLOCKED`）并指引 DSH 登录/配置路径 | `checks/eval/run.mjs` · `checks/eval/lib/harness-adapter.mjs` | 无 |
| 全仓门禁与离线测试不回归 | Deterministic | `pnpm check && pnpm probe:gates` | typecheck / 全部单测 / 17 项门禁 / 16 项探针全绿，Gate 9 双 home 与 Gate 5 `vendor/dsh` 零回归 | 任一测试或门禁变红即阻断 | `pnpm check && pnpm probe:gates` | 无 |

---

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| **S1 · 单源 DSH 原生凭据解析与隔离投影** | 根 `devDependencies` 引入 `@deepseek-ai/dsh-credentials*` / `deepseek-account*` / `llm-deepseek-account`；重构 `tools/dev/lib/dev-credentials.mjs`（附 `dev-credentials.d.mts` 并入 `tsconfig.scripts.strict.json`）复用真实 `parseCredentialsDocument`，支持 `deepseek-official` + `deepseek-account` + profile 默认模型解析 + `0600` 隔离投影 | 已完成 | `pnpm typecheck` 5 份 tsconfig 0 错、`tests/checks/dev-credentials.test.mjs` 4/4 PASS |
| **S2 · 接通 `tests/live/` 与 `checks/eval/` 双入口** | 更新 `real-cabinet-harness.ts`、`advisor-smoke.live.e2e.ts`（同步修复 `defaultModel` 与持久化路径缺陷）、`checks/eval/run.mjs`、`harness-adapter.mjs`、`suite.yaml`（改为真实目录模型 `deepseek-flash`）；同时修复真模型实跑暴露的 `DispatchCoordinator.settleAsyncDispatch` 卸载后访问失效 `ctx.cabinetHost` 崩溃缺陷与 2 处 live 用例金丝雀/格式瑕疵 | 已完成 | `tests/host/coordinator-failure-matrix.spec.ts` 新增卸载后延迟回流回归用例；`env -u DEEPSEEK_API_KEY node checks/test/run.mjs --lane live` 1/1 PASS（4.1s） |
| **S3 · 单测、真模型实跑与文档收口** | 零 `DEEPSEEK_API_KEY` 实跑 `pnpm eval -- --mode live --suite cabinet_customization` 与 `l0-quick-greeting`（`sdk` 子进程鉴权）、同步文档并过全仓 `pnpm check && pnpm probe:gates` | 已完成 | `eval --mode live --suite cabinet_customization` 4/4（`k=3`, `pass@1=1.000`, `pass^3=1.000`, `Mb=0`, `minefields=0`）；`pnpm check`、`pnpm probe:gates`（16/16）全绿 |

---

## 关闭条件

- `S1–S3` 全部达成，不手动导出 `DEEPSEEK_API_KEY` 实跑 `node checks/test/run.mjs --lane live` 与 `pnpm eval -- --mode live --suite cabinet_customization` 拿到真实线上结果，且 `pnpm check && pnpm probe:gates` 全绿。
