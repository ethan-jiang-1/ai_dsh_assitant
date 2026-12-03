---
status: 已结
opened: 2026-12-03
毕业：做现在
去向：notes/implemented/process/2026-12-03-anti-drift-guardrails.md
---

# 防漂移四步机制落地：先立卡铁律、可选 pre-push 守卫、慢腐化快检与脚本类型收紧

> 立卡：2026-12-03 ｜ 状态：已结 ｜ 可关闭：是 ｜ 结案：2026-12-03 ｜ 去向：[2026-12-03-anti-drift-guardrails.md](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)

> 目标：在 `9ee8f13` 补齐静态门禁的基础上，把日常迭代中导致“绿后重新变黄/红”的四类过程与工具盲区（未立卡直接大改、推前漏跑高危校验、逼近阈值才发现已超标、`.mjs` 隐式 `any` 放过不存在的方法调用）按 4 步机制落地成可执行工程纪律。

## 外部结果三要素

- **服务对象与触发点**：日常接手与迭代本仓的维护工程师、Agent、以及推代码前的本地自检环节。
- **可观察状态变化**：
  1. 根 [`AGENTS.md`](../../../AGENTS.md) 与 [`_backlog/AGENTS.md`](../../AGENTS.md) 明确多文件/治理改动「先立卡后改代码」硬约束；[`.agents/skills/pre-push-evidence/SKILL.md`](../../../.agents/skills/pre-push-evidence/SKILL.md) 增补高爆改动面必跑补强表；
  2. 新增 [`tools/maintenance/install-hooks.mjs`](../../../tools/maintenance/install-hooks.mjs)（`pnpm install-hooks`）提供可开关、跨测试验证的 `.git/hooks/pre-push` 本地轻量防线，并在 [`tests/checks/install-hooks.test.mjs`](../../../tests/checks/install-hooks.test.mjs) 配齐单测与误删保护测试；
  3. Gate 7b 增设客户端 LOC 90%（`2,700 / 3,000`）提前预警输出（`clientBudgetNotice` 随 `pnpm verify` / `pnpm verify:fast` 显性告警余量不足），[`.agents/skills/semantic-drift-audit/SKILL.md`](../../../.agents/skills/semantic-drift-audit/SKILL.md) 固化阶段收口 60 秒快检表，同步 [`docs/policy.md`](../../../docs/policy.md)；
  4. 收紧 `tsconfig.scripts.json`（全局启用 `useUnknownInCatchVariables`、`noUnusedLocals`、`noImplicitReturns` 等，修正 17 处隐患），新增严格型配置 [`tsconfig.scripts.strict.json`](../../../tsconfig.scripts.strict.json)（`strict: true` + `noImplicitAny: true`）并串联进 `pnpm typecheck`，配合 [`probes/cdp/frozen-journeys-core.mjs`](../../../probes/cdp/frozen-journeys-core.mjs) `FrozenCdpPage` 契约与 [`probes/cdp/cdp-driver.mjs`](../../../probes/cdp/cdp-driver.mjs) 内联 `settle`，确保类似调用缺失方法（如临时注入 `await page.nonExistentProbeMethod()`）在 `--noEmit` 当场红灯阻断；在 [261130 归档卡](261130-dsh-test-ladder-adoption-and-gap-closure.md) 补充历史索引注记。
- **端到端验证条件**：`pnpm check` 全绿、新增负控/hook 单测通过、`pnpm cdp:journeys` 5/5 绿、`pnpm probe:gates` 全通过、`vendor/dsh` 保持只读。

## 问题与期望结果

1. **先改后立卡 / 不立卡**：多文件修复或治理工作若先改十几个文件再补卡，协作方中途无法看见边界、方案与进展。
2. **本地与 CI 间仍有时间差**：高爆面（改 `package.json`/`bootstrap.mjs`/`cordis.patch.yml`/`src/client/`/`probes/cdp/`）需要比 `pnpm verify:fast` 更精准的推前提醒与可装卸本地 `pre-push` hook。
3. **无“黄灯预警带”**：Gate 7b 只在 `> 3,000` 行才红，2,984 行虽绿但余量已极其脆弱；同理 `_dist/` 新鲜度与文档慢腐化需要收口 1 分钟快检动作。
4. **脚本 `.mjs` 类型隐式 `any` 盲区**：`tsconfig.scripts.json` 允许隐式 `any` 且缺严格契约时，`.mjs` 漏返回或调用缺失方法未能被 `--noEmit` 提前捕获。

## 方案与取舍

| 候选方向 | 取舍 | 理由 |
|---|---|---|
| Git `pre-push` hook 做成强制自动安装 | 弃用 | 自动篡改开发者 `.git/hooks` 易与个人工作流冲突；提供显式 `pnpm install-hooks` 可开关脚手架 + 严格单测覆盖 |
| Client LOC 超过 90%（2,700 行）直接硬报错阻断 | 弃用 | 3,000 是现行合同硬 ceiling；90% 设可观测预警（提前抛给维护者收口重构信号）而不误伤紧急小修 |
| 一次性把全部历史 `.mjs`（43 文件 ~447 处隐式 `any`）强开 `noImplicitAny` 还是分层收紧 | 分层收紧 | 全局启用非 `any` 严格检查（`useUnknownInCatchVariables`、`noUnusedLocals`、`noImplicitReturns` 等），同时以 `tsconfig.scripts.strict.json` 对高价值 probe/gate/维护入口强制 `strict + noImplicitAny` 并串联进 `pnpm typecheck` |
| 对外更新已有 `notes/implemented/process/2026-12-03-anti-drift-guardrails.md` 还是再建新 note | 就地补充 | 同一主题「防漂移机械与流程纪律」，遵循「已有 owner 就地更新、不建重复 note」原则 |

## 切片台账

| ID | 范围与内容 | 状态 |
|---|---|---|
| `AD-S1` | 先立卡硬规则（`AGENTS.md` + `_backlog/AGENTS.md`）+ `pre-push-evidence` 改动面补强表 | 已落地 |
| `AD-S2` | 可选 `pre-push` hook 安装器（`tools/maintenance/install-hooks.mjs`、`package.json`、`tests/checks/install-hooks.test.mjs`、文档同步） | 已落地 |
| `AD-S3` | 慢腐化预警（Gate 7b 90% 余量告警 + `v2-gates.test.mjs`、`semantic-drift-audit` 60 秒快检表、`docs/policy.md`） | 已落地 |
| `AD-S4` | `tsconfig.scripts.json` + `tsconfig.scripts.strict.json` 收紧（确保缺失方法真红）+ 历史归档卡注记 + 全量验证 + 更新防漂移 Note + 归档与提交 | 已落地 |

## 验收与实跑证据

- **缺失方法红→绿负控**：在 [`probes/cdp/webui-frozen-journeys.mjs`](../../../probes/cdp/webui-frozen-journeys.mjs) 临时注入 `await page.nonExistentProbeMethod()` 后，`./node_modules/.bin/tsc -p tsconfig.scripts.strict.json --noEmit` 立即捕获 `error TS2339: Property 'nonExistentProbeMethod' does not exist on type 'FrozenCdpPage'`（exit 2），还原后转绿。
- **`pnpm check`**：`typecheck`（含 `tsconfig.scripts.json` + `tsconfig.scripts.strict.json`）0 错、`pnpm test` 334/334 通过（53 通过文件 + 1 无 Key 自跳 `live` 文件）、`pnpm verify` 17/17 通过（输出 `warn gate 07b headroom: client source tree is 2984/3000 LOC`）。
- **`pnpm probe:gates`**：7/7 反向探针全红捕获符合预期；
- **`pnpm cdp:journeys`**：5/5 冻结旅程全绿（`consoleProblems=0, exceptions=0, assistantCalls=4, activeSessions=3`）；
- **`pnpm pack-parity` & `pnpm release-smoke`**：42 文件对等与真 Web 启动活跃（`/api/cabinet.state ok=true, seats=4`）全部通过；
- **`vendor/dsh`**：`git -C vendor/dsh status --porcelain` 为空；
- **Agent Notes 收口体检**：遵循 `owner-first` 原地更新 [`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（保留现存全部 note，新建 0 篇、删除 0 篇、冻结归档 0 篇；Gate 16 通过）。

## 仍未取

无（`AD-S1`～`AD-S4` 全部落地）。

可关闭：是
