---
status: 已修
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-695：headless-guard 在 exec.agent === undefined、缺省 loader/system-prompt 或自定义 row ID 场景 fail-open

> 严重级别：P1（headless 模式安全组合护栏可被短路或改名绕过）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S8 回归 2+5 绿 · headless/composition/role suite 28+13 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/security.md` 的 Headless fail-closed 合同与 `ifc-hooks.ts` / `headless-guard.ts`，静态确认 `exec.agent === undefined` 早退、按 row id 而非包名检测及服务缺失时 fail-open。

## 现象与现场证据
- 读码检查 [ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L131-L135)：L132 `if (exec.agent === undefined) return undefined` 排在 L133 `headlessOverlayRefusal(ctx)` 之前。
- 读码检查 [headless-guard.ts](../../packages/dsh-smart-assistant/src/host/headless-guard.ts#L94)：按固定行 ID 而非包名检测违规插件，且缺少 `loader`/`system-prompt` 时 fail-open。

## 根因（读码确认）
- 前置短路顺序错误，且对组合层的检测绑定于可任意改名的 YAML row `id` 而非包名 `name`。

## 复现
1. 构造无 `exec.agent` 的工具执行上下文调用 `evaluateHardGuard`（在违规 headless 组合下仍返回 `undefined`）。
2. 在 headless overlay 中以自定义 `id: my-shell` 插入 `@deepseek-ai/dsh-tool-bash`，观察 `headlessOverlayRefusal` 未拦截。

## 修复方案（候选，未选定）
- 方案 A：将 `headlessOverlayRefusal(ctx)` 提到 `evaluateHardGuard` 第一行，并改为按插件包名 `name` 检测违规插件、headless 缺 `loader` 时 fail-closed（代价：极简 mock Context 单元测试需补 `loader`）。
- 方案 B：同时校验 row `id` 与包名 `name`，并在插件启动期直接抛错拒绝违规 headless 组合（代价：故障更早表现为硬启动失败）。

## 修好定义

1. evaluateHardGuard 首先调用 headlessOverlayRefusal，即使 exec.agent===undefined 也拒绝缺失 overlay 的 headless 调用。
2. headlessOverlayLoaderProblem：缺 loader / entries 读取失败 / 无 system-prompt 证据均 fail-closed；编码行按 options.name 的包名集检测（同时保留 id 兼容），改名 row id 仍能抓到。
3. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/host/ifc-hooks.ts` `evaluateHardGuard` 把 `headlessOverlayRefusal(ctx)` 移到 `exec.agent === undefined` 之前；`src/host/headless-guard.ts` `headlessOverlayLoaderProblem` 在 loader 缺失/不可读/无 system-prompt 时 fail-closed，编码行检测加入 `options.name` 的包名集合（`@deepseek-ai/dsh-tool-bash` 等 11 个）并保留 id 键。
- 回归：`tests/host/headless-overlay-guard.spec.ts` 增缺失 loader/system-prompt、改名 row id 按包名检测；`tests/host/round1-s8-headless-preset.spec.ts` 证明 `agent===undefined` 时仍 headless 拒；`cabinet-composition` 13/13 绿。
