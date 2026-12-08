# Packages

`packages/` 下采用**纯核 + 宿主壳**双包物理分层，一刀切清边界：**是否需要认识 DSH（`import '@deepseek-ai/...'`）**。

## 包总表

| 包 | 定位 | `@deepseek-ai/*` 依赖 | 发包形态 | 施工规则 |
|---|---|---|---|---|
| [`cabinet-core/`](cabinet-core/README.md) | 零 DSH 依赖纯领域核（安全围栏、名册/专事、知识索引、能力成长、文件脑、IFC、核验） | 零依赖（Gate 01 硬守） | `private: true`，不单发；`pnpm build` 内联进 `dsh-smart-assistant/lib/` | 通用规则见 [`../AGENTS.md`](../AGENTS.md) |
| [`dsh-smart-assistant/`](dsh-smart-assistant/README.md) | 极薄 DSH 插件壳与客户端槽位 UI（`cabinet-host`、`cabinet-roster`、预设、蓝图、技能） | 全部走 `peerDependencies` | **对外唯一 npm / tgz 分发包** | [`dsh-smart-assistant/AGENTS.md`](dsh-smart-assistant/AGENTS.md) |

## 依赖与构建方向

```text
packages/cabinet-core/ (private: true, 0 @deepseek-ai/* 依赖)
        │
        │  pnpm build (tsdown.node.config.ts: alwaysBundle + dts.resolve)
        ▼
packages/dsh-smart-assistant/lib/ (自闭 ESM + .d.ts，Gate 12 守零残留导入)
                                + lib/client/index.js (Browser CJS module factory, classic-script safe)
```

## 改动落点速判与镜像模块对照

- **进 `cabinet-core/`**：不碰 `@deepseek-ai/*`，属纯业务规则、文件格式、路径围栏、核验算法或数据结构，纯 Node 即可跑单测。
- **进 `dsh-smart-assistant/`**：需要接 DSH `Context`、Hook、Tool、Session、HTTP 路由、前端槽位、预设 `cordis.patch.yml`、示范蓝图 `packs/` 或策展技能 `presets/`。

两边子目录看似镜像，实为**纯逻辑 ↔ DSH 接线**的一一对应关系：

| `cabinet-core/src/`（纯规则与数据结构） | `dsh-smart-assistant/src/host/`（DSH 宿主接线） |
|---|---|
| [`safety/`](cabinet-core/src/safety/) — 安全路径围栏、严格解析、原子写 | [`host-fs-gateway.ts`](dsh-smart-assistant/src/host/host-fs-gateway.ts) — 宿主受控目录、交付物与记忆写门面 |
| [`ifc/`](cabinet-core/src/ifc/) — 纯同步守卫、污点/写审批规则、离线 `calc` | [`ifc-hooks.ts`](dsh-smart-assistant/src/host/ifc-hooks.ts) — 挂接 `tools/pre-execute` 与 `ctx.tools.guard` |
| [`verify/`](cabinet-core/src/verify/) — 交付物读取、算术/引用/备忘录核验、文档提取 | [`verify-tool.ts`](dsh-smart-assistant/src/host/verify-tool.ts) — 注册 `read_document`、`verify_deliverable`、`cabinet_calc`、`session_recall` |
| [`brain/`](cabinet-core/src/brain/) — 文件脑种子、中文 2-gram 召回、200 行守卫、记忆提案与巩固 | [`brain-hooks.ts`](dsh-smart-assistant/src/host/brain-hooks.ts) — 注入 DSH `systemPrompt` 与后台巩固 |
| [`roster/`](cabinet-core/src/roster/) — 声明式名册、蓝图包锁、专事/派单/例程数据结构与状态机 | [`roster-bridge.ts`](dsh-smart-assistant/src/host/roster-bridge.ts) + 4 个 `*-coordinator.ts` — 绑定真实 DSH Session、`ScheduleService` 与 `/api/cabinet.*` |
| [`knowledge/`](cabinet-core/src/knowledge/) — 一等知识集合目录、SQLite FTS5 / JS 回落索引 | [`verify-tool.ts`](dsh-smart-assistant/src/host/verify-tool.ts)（`kb_search`）与 [`cabinet-routes.ts`](dsh-smart-assistant/src/host/cabinet-routes.ts) |
| [`growth/`](cabinet-core/src/growth/) — 统一能力成长提案状态机、技能安全与避坑补丁、遥测账本与事件驱动睡眠综合 | [`growth-coordinator.ts`](dsh-smart-assistant/src/host/growth-coordinator.ts)（`propose_skill` / `ingest_knowledge`）与 [`routes/growth-routes.ts`](dsh-smart-assistant/src/host/routes/growth-routes.ts) |

## 相关入口

- 系统分层与运行面总览：[`docs/architecture.md`](../docs/architecture.md)
- 全仓常驻规则：[`AGENTS.md`](../AGENTS.md)
- DSH 插件适配层施工约束：[`dsh-smart-assistant/AGENTS.md`](dsh-smart-assistant/AGENTS.md)
