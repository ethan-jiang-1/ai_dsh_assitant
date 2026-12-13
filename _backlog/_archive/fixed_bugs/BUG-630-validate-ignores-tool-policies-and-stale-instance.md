---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-630：pnpm cabinet:validate 漏检无效 tool-policies.yaml（放行会炸毁宿主启动的配置），且 tools/dev/instance.ts 修改策略后仍复用旧进程

> 严重级别：P1（离线校验给假绿导致运行时直接崩死；开发态修改策略后 `pnpm start` 复用旧服务器导致规则不生效）｜发现：2026-12-13（Phase 2 CLI 验证 + Phase 3 实盘 dev 实例检查）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
1. **假绿校验 vs 启动崩溃**：在 `<cabinetHome>/tool-policies.yaml` 写入含未知字段及超限通配符（`unknownKey: true`, `match: "*a*b*c*d*"`）的坏配置，运行 `pnpm cabinet:validate` 返回 **exit code 0（`Status: OK`）**；随后在同目录构造 `CabinetHostService` 直接抛出致命异常崩溃：

```text
Status: OK | Pack: executive-cabinet | Topology: hub-and-spoke | Primary: chief | AutoConnect: true
validateExitCode: 0
hostBootError: "cabinet-host: refusing to start with invalid tool-policies.yaml (tool-policies.yaml.rules[0] has unknown key \"unknownKey\")"
```

2. **开发态热复用陈旧服务器**：在真实启动的隔离 Web 服务运行期间改写 `<home>/cabinet/tool-policies.yaml`（mtime 晚于 `startedAt`），调用 `tools/dev/instance.ts` 的 `instanceReusable()` 仍返回可直接复用：

```json
{
  "reusable": true,
  "reasons": []
}
```

（而 [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L278-L279) 只在构造期读一次 `readonly userToolPolicies`，后续没有任何热重载。）

## 根因（读码确认）
1. [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L698-L750) 的 `inspectCabinetWorkspace` 在 `dataDir` 模式下检查了 `cabinet.yaml`、`pack.yaml`、`routines.json`、`seat.yaml`，唯独从未调用 `loadHomeToolPolicies(rootDir)`，而 [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L273-L277) 在宿主初始化时会因此直接 `throw`。
2. [instance.ts](../../../tools/dev/instance.ts#L212-L223) 的 `artifacts` mtime 检查清单只检查 `lib/`、`patches/`、`packs/`、overlay 和 profile patch，遗漏 `<home>/cabinet/tool-policies.yaml`。

## 复现
1. 向任意有效 `<cabinetHome>/tool-policies.yaml` 写入非法字段，运行 `pnpm cabinet:validate <cabinetHome>`（退出 0），再以该 `dataDir` 初始化 `CabinetHostService`（直接崩溃）。
2. 启动 dev 实例记下 `startedAt` 后修改 `<home>/cabinet/tool-policies.yaml`，调用 `instanceReusable()` 检查仍返回 `reusable: true`。

## 修复方案（候选，未选定）
- 方案 A：在 `inspectCabinetWorkspace`（`dataDir` 模式）加入 `loadHomeToolPolicies(rootDir)`（并在需要时纳入 `compileToolPolicySnapshot` 警告检查）使 `validate`/`inspect` 同步拦截坏配置；同时将 `join(cabinetHome, 'tool-policies.yaml')`（或默认 `join(home, 'cabinet', 'tool-policies.yaml')`）纳入 `tools/dev/instance.ts` 的 `artifacts` mtime 失效判据。（优点：校验与开发复用立刻对齐真实启动边界；缺点：无。）
- 方案 B：除方案 A 外，同时在 `CabinetHostService` 内监听 `<cabinetHome>/tool-policies.yaml` 变更并热更新 `userToolPolicies` + 触发 `recomputeToolPolicySnapshot()`。（优点：修改用户策略无需重启实例；缺点：需处理并发编辑半成品文件引发的短暂 parse 错误回退策略，复杂度高于方案 A。）

## 修好定义
- 选用方案 A：`pack.ts:inspectCabinetWorkspace`（`home` 模式）调用 `loadHomeToolPolicies(rootDir)` 并将校验失败纳入 `errors`；
- `tools/dev/instance.ts:instanceReusable` 将 `join(home, 'cabinet', 'tool-policies.yaml')` 纳入 `artifacts` mtime 失效检查清单；
- 单测与 CLI 检查证明坏 `tool-policies.yaml` 令 `cabinet:validate` 退出码非 0 且修改后 `instanceReusable()` 返回 `reusable: false`。

## 落地结果

- 已在 `inspectCabinetWorkspace`（`home` 模式）补全 `loadHomeToolPolicies` 校验并上报错误，并在 `tools/dev/instance.ts` 的 `artifacts` 加入 `<home>/cabinet/tool-policies.yaml`（不盯运行期可变 `cabinet.yaml`）。经 `roster-and-rotation.spec.ts` 与 `dev-instance-registry.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
