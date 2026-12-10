# Agent Note: 幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）

Status: implemented

## Problem

高管日常使用幕僚团时，能力增长同时横跨记忆（偏好与口径）、知识（内部文档与口径库）、技能（可复用打法 `SKILL.md`）与规矩四条线。若要求用户手写 YAML/Markdown 配置或进入重型能力管理 IDE，日常使用阻力过高；反之若允许模型在对话中静默改写自身指令层，又会打开提示词投毒、技能漂移与 KV Prompt Cache 频繁击穿的缺口。

与此同时，上游 `vendor/dsh` 存在若干硬线缆约束：`dsh-tool-skill` 仅向模型发布 `[name, description]` 且只允许 ASCII kebab-case `name`；`ui-chat` 在 `transcriptView: compact` 下折叠普通工具卡片；`deliverables.file.actions` 只传 `actionUrl` 坐标而非本地路径；宿主跨插件访问可选服务须走 `ctx.get(...)`；`ignorable: true` 会话插件记录不得承载权威状态。

## Decision

采用**「85% 轨道 A 对话即养成 + 15% 轨道 B 极薄资产抽屉兜底」的 DSH-Native 双轨架构**，全部能力成长逻辑按物理分层落位：

1. **纯核与独立单责协调器**：
   - 纯规则、提案状态机、安全 lint、权威遥测与睡眠综合引擎住 `packages/dsh-smart-assistant/src/core/growth/proposals.ts`、`packages/dsh-smart-assistant/src/core/growth/telemetry.ts` 与 `packages/dsh-smart-assistant/src/core/growth/sleep.ts`（零 `@deepseek-ai/*` 依赖、零席位 ID 硬编码）；
   - 宿主侧由通用 `cabinet-host` 独立安装 `packages/dsh-smart-assistant/src/host/growth-coordinator.ts`（提供 `cabinetGrowth` 服务并在 `dispose()` 时完整清理，不向 `roster-bridge.ts` 增加易失状态），Web 与 Headless（含 `checks/eval/`）共享同一套工具与校验。
2. **轨道 A 对话即养成（托管工具 + 不折叠提案卡 + 确定性溯源）**：
   - 对全部非 `ephemeral` 根会话（覆盖主理人与 1v1 专席）挂载 `propose_skill`（强制待确认 `pending` 卡片、ASCII kebab-case `name`、`description <= 500` 含触发条件、`metadata.title` 中文显示名、支持新建与 `+ Known Failure Mode` 补丁 Diff 及 `<= 120` 行预算）与 `ingest_knowledge`（接管会话 `FileBlock` 附件 / `inbox/` / `deliverables/`，经 `inspectKnowledgeDocumentReadability` 诚实拒收不可提取扫描 PDF，同题旧版自动归档至 `.archive/`）；
   - `packages/dsh-smart-assistant/src/host/skill-provider.ts` 接入 `control.invalidate()` 动态解析最新席位并统一托管 `<dataDir>/skills/` 与 `advisors/<id>/skills/` 的三档/席位过滤，技能批准或微调后下一轮经 `agent/pre-step` 热刷新而不击穿 System Prompt KV Cache；
   - `packages/dsh-smart-assistant/src/client/conversation/growth-slots.tsx` 通过 `conversation.chat.turnTail` 渲染不折叠提案卡与当前轮 `skill`/`kb_search` 确定性溯源脚标（零 `appendPluginRecord`，命中与负反馈落 `<cabinetHome>/shared/growth-telemetry.json`），并通过 `deliverables.file.actions` 仅传 `actionUrl` 坐标由宿主安全反查；
   - `packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts` 升级至 SQLite FTS5 schema v2，保留词频（TF）、基于完整 `extractDocumentLines` 做章节分块与 0-Token L1 骨架。
3. **事件驱动睡眠综合（零轮询、零噪声）**：
   - 仅由专事归档（`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`）与 `compaction/summary`（经公开 `ownEvents()`）触发 `runSleepCycle`，执行跨事项纠偏晋升、负反馈避坑补丁、过时/高频负反馈技能瘦身，以及 0% 误报门控的跨席同限定语数值口径冲突检测与知识盲区汇总；无干货时零写入、零弹窗，有提案时合入客厅 `ambient-dock` 批处理胶囊。
4. **轨道 B 极薄资产抽屉（守住 Gate 2/7b 纯净度与双语契约）**：
   - 复用并升级 `packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx`（保留全部既有 `all / memory / commitments / deliverables` 页签，新增 `kb` 4ms 本地即时试搜与 `skills` 人话卡片、按席微调、脱敏导出及交付标杆标记），先去重 `panels/cabinet-panel.tsx` 冗余技能输入并复用 Layer 0 `contract/` 薄原语，满足 Gate 2 域边界与 Gate 7b CSS Modules / 依赖纯净度要求（`0` `!important`、完整 `en-US` 双语零中文泄漏）。

## 线缆与原生机制约束（负知识）

- **Cordis 严格注入边界**：`cabinet-roster` 路由（`packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`、`packages/dsh-smart-assistant/src/host/routes/growth-routes.ts`）与 `packages/dsh-smart-assistant/src/host/matter-coordinator.ts` 读取可选服务 `cabinetGrowth` 必须统一使用 `ctx.get('cabinetGrowth')`，绝不可直接点读 `ctx.cabinetGrowth`——单测普通对象 mock 不会报错，但真实 DSH Cordis 运行时会抛出 `cannot get property "cabinetGrowth" without inject` 导致 `/api/cabinet.state` 500。
- **底层写围栏与附件读围栏**：`packages/dsh-smart-assistant/src/core/ifc/guard.ts` 必须同步硬拒对 `skills/` 与保留 `knowledge/` 目录（含空目录）的底层 `write`/`edit`，迫使所有能力变更经过托管工具与人工确认；外源附件只放行当前会话 `ownEvents()` 中真实出现的 `FileBlock` 路径并标记 `untrustedInput`。
- **禁止 `ctx.schedule` 睡眠轮询与 `appendPluginRecord` 状态存储**：定时轮询在空转期制造无意义噪音与并发写锁竞争；`ignorable: true` 插件记录会被上游迁移丢弃，权威状态统一归 `<cabinetHome>/shared/growth-proposals.json` 与 `<cabinetHome>/shared/growth-telemetry.json`。

## Alternatives considered

### 为什么不选纯轨道 A（完全静默改写指令与零面板）？

纯对话驱动无法承受误触发或外源网页投毒直接改写 `SKILL.md` 的安全风险，且高管在需要查验「某份资料是否真的可搜」「某条打法为何命中」或做脱敏导出时缺少兜底入口。因此指令层与外源入库始终保持人工确认，并以极薄页签复用既有 `panels/memory-hub-panel.tsx` 兜底。

### 为什么不另起独立「能力工作室」重型 UI 或接入外置向量库？

新建平行能力管理 IDE 会突破极薄客户端定位并与既有「记忆与成果」产生导航分裂（见 [平行 UI 壳与双聊天框否决](../../rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)）；引入外置向量数据库或第三方重型依赖违背本仓零外部服务架构（见 [V1 外置服务否决](../../rejected/architecture/2026-11-27-v1-pivot.md)）。升级内置 `node:sqlite` FTS5 至 schema v2（保留 TF + 章节分块）即可在 4ms 内完成纯本地高信噪比检索。

### 为什么不把睡眠进修挂在定时 `ctx.schedule` 轮询或浏览器内实时双路 LLM A/B 试跑？

定时轮询在无新工作流时反复扫描磁盘产生空转与误报打扰，改由专事归档与 `compaction/summary` 事件驱动天然绑定真实工作边界；浏览器内实时双路 LLM A/B 对比成本高且易误导，标杆回归验证转由 `checks/eval/cases/cluster_capability_growth.yaml` 离线评测闭环承担。

## Consequences

- **换来**：日常对话、拖入文件、交付定稿与专事归档形成完整低摩擦养成闭环，同时保持指令层 100% 人工把关、热加载不破 KV Cache、4ms 本地检索可自证、客户端预算与 10 条真实 Chromium CDP 旅程全绿。
- **代价与维护义务**：通用 `cabinet-host` 对非 `ephemeral` 根会话增加了 `propose_skill` 与 `ingest_knowledge` 两个工具 schema，后续变更其参数需同步刷新 `tests/fixtures/prompt-snapshots/` 金样；客户端源码受 Gate 2 域分层与 Gate 7b 依赖/CSS Modules 卫生门禁约束，后续新增 UI 须先抽共用原语再增量。

## Testing

- 底座与安全单测：`tests/core/v6-slice1-foundations.spec.ts`、`tests/host/v6-slice1-host-wiring.spec.ts`；
- 成长核、协调器与睡眠/负控单测：`tests/core/v6-slice2-growth-core.spec.ts`、`tests/host/v6-slice2-growth-coordinator.spec.ts`、`tests/core/v6-slice3-sleep-and-hub.spec.ts`；
- 客户端槽位与双语纯度单测：`tests/client/v6-growth-slots.spec.ts`、`tests/client/slot-runtime-integration.spec.ts`、`tests/composition/v2-bundle.spec.ts`；
- 离线评测与真实浏览器端到端：`checks/eval/cases/cluster_capability_growth.yaml` 与 `probes/cdp/webui-frozen-journeys.ts`。
