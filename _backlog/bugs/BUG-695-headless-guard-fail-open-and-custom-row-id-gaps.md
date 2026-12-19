---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-695：headless-guard 在 exec.agent === undefined、缺省 loader/system-prompt 或自定义 row ID 场景 fail-open

> 严重级别：P1（headless 模式安全组合护栏可被短路或改名绕过）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
