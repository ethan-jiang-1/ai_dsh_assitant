# cabinet-core

`dsh-smart-assistant` V2 的**零 `@deepseek-ai/*` 依赖纯领域核**（`private: true`），构建期由 Node `tsdown` 完整内联进外层分发包 [`../dsh-smart-assistant/`](../dsh-smart-assistant/README.md)。双包对照总图见 [`../README.md`](../README.md)。

- **什么时候来这里**：实现或修改不认识 DSH 的纯业务规则、文件格式、安全路径围栏、IFC 污点规则、核验算法或知识索引（单测可在纯 Node 下直接运行）。
- **什么时候去隔壁 `../dsh-smart-assistant/`**：涉及 Cordis 插件入口、DSH 钩子/工具/Session/HTTP 路由、客户端槽位 UI、预设组合（`cordis.patch.yml`）、示范蓝图（`packs/`）或策展技能（`presets/`）。

## 模块清单

| 目录 | 职责 | 主要宿主消费方（`../dsh-smart-assistant/src/host/`） |
|---|---|---|
| [`src/safety/`](src/safety/) | `SafeBoundaryFs`、branded paths、严格 JSON/YAML 解析、原子写与 5 态 `ReadResult` | [`host-fs-gateway.ts`](../dsh-smart-assistant/src/host/host-fs-gateway.ts) |
| [`src/roster/`](src/roster/) | 声明式名册、`cabinet.yaml` 乐观锁、蓝图包校验与 `.pack-lock.json`、两层能力模型、安全克隆、6 步轮转、`matters` / `dispatches` / `routines` 状态机 | [`roster-bridge.ts`](../dsh-smart-assistant/src/host/roster-bridge.ts) 与 4 个 `*-coordinator.ts` |
| [`src/knowledge/`](src/knowledge/) | 一等知识集合目录与 L0 摘要（`catalog.ts`）、惰性 `node:sqlite` FTS5 / 纯 JS 词法索引（`index-engine.ts`） | [`verify-tool.ts`](../dsh-smart-assistant/src/host/verify-tool.ts) 与 [`cabinet-routes.ts`](../dsh-smart-assistant/src/host/cabinet-routes.ts) |
| [`src/growth/`](src/growth/) | 统一能力成长提案、技能安全/预算 Linter 与避坑补丁（`proposals.ts`）、宿主权威遥测（`telemetry.ts`）与事件驱动睡眠综合/脱敏导出（`sleep.ts`） | [`growth-coordinator.ts`](../dsh-smart-assistant/src/host/growth-coordinator.ts) 与 [`routes/growth-routes.ts`](../dsh-smart-assistant/src/host/routes/growth-routes.ts) |
| [`src/brain/`](src/brain/) | 幂等种子（`.cabinet-desk`）、文件脑、中文 2-gram 召回、200 行写守卫、来源分轨提案、记忆巩固与冻结快照 | [`brain-hooks.ts`](../dsh-smart-assistant/src/host/brain-hooks.ts) |
| [`src/ifc/`](src/ifc/) | 纯同步 `checkHardGuardSync`、动态密级与污点隔离、5 条件 `WriteApprover`、写预算、侧文件审计与离线 `node:vm` `calc` | [`ifc-hooks.ts`](../dsh-smart-assistant/src/host/ifc-hooks.ts) |
| [`src/verify/`](src/verify/) | 交付物读取、算术/引用/备忘录核验、脏源追踪与只读文档提取 | [`verify-tool.ts`](../dsh-smart-assistant/src/host/verify-tool.ts) |

## 包契约与边界

- **零 DSH 依赖**：`package.json` 与 `src/` 严禁引入任何 `@deepseek-ai/*` 包（Gate 01 硬守）；运行期唯一第三方依赖为 `yaml`。
- **零示范席位硬编码**：运行时严禁硬编码示范席位 ID（Gate 01 硬守）；默认 4 席蓝图仅住 [`../dsh-smart-assistant/packs/executive-cabinet/`](../dsh-smart-assistant/packs/executive-cabinet/pack.yaml)。
- **单一公开入口与自闭内联**：包外仅通过 [`src/index.ts`](src/index.ts) 导出；本包不单独发布，由 [`../dsh-smart-assistant/tsdown.node.config.ts`](../dsh-smart-assistant/tsdown.node.config.ts) 在 `pnpm build` 时内联 JS 与 `.d.ts`（Gate 12 守零残留导入）。
- **测试目录**：纯核单测与混沌测试位于 [`../../tests/core/`](../../tests/README.md)，无需启动 DSH Harness。
