---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-288：`CabinetHostService` 启动在 `bootstrapCabinetHome` 前仅拦截 `'corrupt'` 而放行 `'escaped'`，悬空软链可借模板初始化覆写外部文件

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（当 `<dataDir>/cabinet.yaml` 或种子目标为悬空符号链接时，`bootstrapCabinetHome` 通过 `copyFileSync` 穿出数据目录创建外部文件后才报错）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/service.ts`、`packages/cabinet-core/src/brain/seed.ts`））｜状态：排查中

## 现象与现场证据

1. [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L142-L156) 仅拦截 `loaded.kind === 'corrupt'`，允许 `loaded.kind === 'escaped'` 与 `'unreadable'` 跑向 `bootstrapCabinetHome(...)`。
2. [seed.ts](../../../packages/cabinet-core/src/brain/seed.ts#L103-L106) 用 `existsSync(dstPath)` 判断存在性（对悬空符号链接返回 `false`），紧接着直接 `copyFileSync(srcPath, dstPath)` 穿透软链向外部目标写盘。

## 根因（读码确认）

- 启动前状态分类判断漏收 `'escaped'`/`'unreadable'`，`copyFileSync` 前缺少 `lstatSync` 符号链接检查。

## 复现

1. 建立悬空符号链接 `<dataDir>/cabinet.yaml -> /tmp/outside.yaml` 并启动 `CabinetHostService`。
2. 抛出错误之前 `/tmp/outside.yaml` 已被写入默认 `cabinet.yaml` 内容。

## 修复方案（候选，未选定）

- **方案 A**：在 `service.ts` 对 `'escaped'` / `'unreadable'` 与 `'corrupt'` 同样提前阻断启动；并在 `seed.ts` 用 `lstatSync` 检查任何已有（含悬空）符号链接，禁止透过软链复制或新建。
- **方案 B**：只在目标目录通过 `resolveCanonicalSync` 验证且逐项拒绝对软链覆盖写入（代价：同 A，改动极小）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
