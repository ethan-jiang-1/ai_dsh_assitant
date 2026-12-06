---
status: 已结
opened: 2026-12-06
---

# 收口卡：V6 幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）

> 立卡：2026-12-06 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) ｜ 审查：agent ｜ 可关闭：是
> 授权来源：用户于 2026-12-06 审阅 [可行性实证与原型](../research/261206-conversational-capability-growth/README.md) 后明确授权按「Phase 0 → Slice 1（清偿 `BUG-441`–`BUG-444` 选方案 A）→ Slice 2 → Slice 3a → Slice 3b → 收口」自主静默推进落地。

## 外部结果三要素

- **触发**：高管在日常对话中随口纠偏偏好/口径、直接拖入文件（或经 `inbox/` 投喂）、点击满意交付卡上的「沉淀」动作，或在专事归档 / 长对话压缩后进入主理人客厅；以及在「记忆 · 资料 · 打法 · 承诺与成果」兜底面板查验、试搜或停用既有能力。
- **用户得到**：
  1. **85% 轨道 A 对话即养成**：零口头空答应（宿主工具确定性落盘 + 冲突冻结 + 1-click 撤销）、零 YAML 拖文件喂资料（`.archive/` 旧版替代 + FTS5 章节分块与 0-Token L1 骨架 + 扫描 PDF 诚实告警）、交付定稿一键沉淀/打补丁为单文件自包含打法（`description <= 500` + ASCII kebab-case `name` + `metadata.title` 中文名，批准后热刷新不破 KV Prompt Cache）、每轮 `conversation.chat.turnTail` 确定性工具溯源脚标（诚实区分 B8 同步/词法关联记忆），以及事件驱动的 30 秒客厅「睡眠进修汇报」批处理卡（跨事项晋升 / 踩坑补丁 / 主动瘦身）；
  2. **15% 轨道 B 极薄兜底台**：保留既有「承诺与成果」页签，先去重 `cabinet-panel.ts` 冗余技能输入腾出 Gate 7b 预算，补齐按席记忆与过时体检、资料库 4ms 纯本地试搜自证、打法库人话卡片与按席装配开关、离线标杆标记与脱敏导出（0 新增 CSS `!important`，完整 `en-US` 双语）。
- **完成条件**：Slice 1–3a（及 3b 实验项在 Eval 0 误报门控达标后）代码、五级台阶测试、`checks/eval/` 能力增长评测、合同文档与 `notes/implemented/` 正本同仓落地；`BUG-441`–`BUG-444` 全部验证归档进 `_archive/fixed_bugs/`；`pnpm check` + 变更面补充门禁全绿。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已核对 `docs/architecture.md`、`docs/contracts/{product,presets,security,data-model}.md`、`docs/guides/customization.md` 直链正本（含 [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) 与 [薄宿主单责协调、结构防呆与真接缝验证转向](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)）；
  - 已核对 [`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：严守不引入外置向量库/第三方重包、不另起平行重型 UI 壳（Gate 7b 硬守）、不禁用 `ui-sidebar`、绝不触碰 `vendor/dsh/`。
- **二阶源码交叉评审核销**：完整吸收 [可行性实证与架构蓝图](../research/261206-conversational-capability-growth/261206-dsh-native-capability-growth-feasibility.md) 中的 5 项 P0、4 项 P1 与 3 项 P2 修订意见。

## 方案与取舍

- **取**：A（对话即养成 85%）+ 极薄 B（资产抽屉兜底 15%），100% 复用 DSH 原生原语（`dsh-skill` `agent/pre-step`、`AttachmentStore`、`deliverables.file.actions`、`conversation.chat.turnTail` + `useChat`、`compaction/summary` + `ownEvents()`）。
- **舍**：放弃纯 A 静默写指令层（防投毒与漂移）、放弃另建重型独立能力 IDE（撞 Gate 7b）、放弃 `appendPluginRecord` 写权威状态（违反上游与 `observability.ts` 红线）、放弃浏览器内双路实时 LLM A/B 试跑 UI（转交 `checks/eval/` 与 `cabinet-cli.mjs`）、放弃 `ctx.schedule` 睡眠轮询（改纯事件驱动）。
- **已落归属 Note**：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)（已从 `docs/contracts/product.md` 与 `docs/contracts/data-model.md` 原地入链）。

## 验收标准

1. **安全与底座（Slice 1，覆盖 `BUG-441`–`BUG-444`）**：
   - `checkHardGuardSync` 同步硬拒所有对 `<cabinetHome>/skills/**`、`advisors/*/skills/**`、`shared/knowledge/**`、`advisors/*/knowledge/**`（含空目录）的底层 `write`/`edit`；
   - 外源附件读围栏仅精确放行当前会话 `ownEvents()` 中真实出现的 `FileBlock` 路径，且读取未定级为 `curated` 的拖入附件/`inbox/` 新文件置位 `untrustedInput`；
   - `skill-provider.ts` 接入 `control.invalidate()` 动态读最新 `SeatSpec`、`parseSkillFrontmatterMeta` 校验 `SKILL_NAME` 单条容错、`<dataDir>/skills/` 统一按 `tiers`/`requires-tools` 过滤且 `cordis.patch.yml` / `headless.patch.yml` / `profile-patch-headless.yml` 三处同源过 Gate 8；
   - `index-engine.ts` 保留 FTS5 词频（TF）、改调 `extractDocumentLines` 做章节分块与 0-Token L1 骨架（SQLite schema v2 自动重建）、标记扫描 PDF 不可提取告警；
   - `brain-hooks.ts` `bindPreStepDelta` 放行 V5 预绑定专席子代理且不重复注入首轮已冻结内容；
   - `BUG-441`–`BUG-444` 全部验证通过并归档至 `_archive/fixed_bugs/`。
2. **轨道 A 对话即养成主闭环（Slice 2）**：
   - 通用 `cabinet-host` 对全部非 `ephemeral` 根会话挂载 `propose_skill`（触发条件进 `description <= 500`、严格 ASCII kebab-case `name`、`metadata.title` 中文名、支持新建与 `+ Known Failure Mode` 避坑补丁 Diff + 行数预算检查）与 `ingest_knowledge`（接管 `FileBlock`/`inbox/`、支持同题旧版自动归档至 `.archive/`、PDF 可读性诚实回报）；
   - 新增独立单责协调器 `host/growth-coordinator.ts`（带 `dispose()`，绝不向 `roster-bridge.ts` 增加易失状态，写盘全走 `cabinet-core` / `host-fs-gateway.ts` 过 Gate 2）；
   - `deliverables.file.actions` 挂「收入资料库 / 提炼成打法」（仅传 `actionUrl` 坐标由宿主安全反查）；
   - 长提案卡经 `conversation.chat.turnTail`（`compact` 模式不折叠）+ `tool.call.toolview` 双挂，短提案走 `ambient-dock`；
   - `conversation.chat.turnTail` 经 `useChat` 直接扫描本轮 `skill`/`kb_search` 节点渲染确定性溯源脚标（记忆部分诚实标注 B8 新同步/相关习惯，负反馈与命中计数落 `shared/growth-telemetry.json`）。
3. **极薄 Track B 资产抽屉 + 事件驱动睡眠主干 + Eval（Slice 3a）**：
   - 先去重 `cabinet-panel.ts` 冗余技能输入腾出预算；`memory-hub-panel.ts` 保留全部既有页签（`all / memory / kb / skills / commitments / deliverables`），新增按席记忆与过时体检、资料库 4ms 试搜框、打法库人话卡片（按席开关/正文微调/标杆案例标记/脱敏安全导出），全量 `en-US` 双语，Gate 7b 字符远离预警线且 `!important <= 20`；
   - 专事归档与 `compaction/summary`（纯事件驱动，经 `ownEvents()`）触发「跨事项晋升 / 踩坑补丁 / 主动瘦身」只读复盘，合并为 1 张客厅 `ambient-dock` 30 秒批处理卡（无干货 0 弹出）；
   - `checks/eval/` 新增能力增长用例并通全套验证。
4. **实验演进项与收口（Slice 3b & Stage Close）**：
   - 跨席口径对齐与 `[待补数据]` 知识盲区扫描通过负控 0 误报单测/Eval 验证后接入；
   - 合同文档（`docs/`）、正式 `notes/implemented/`、全量 `pnpm check` 与补充门禁全绿，收口归档。

## 切片台账

| 切片 | 内容 | 状态 | 证据 / 锚点 |
|---|---|---|---|
| Slice 1 | 安全与底座清偿（`BUG-441`–`BUG-444` + 附件读围栏与防投毒） | 已完成 | `pnpm check`（481/481, 17 gates）+ `pack-parity` + `release-smoke` + `bootstrap-guards-smoke` 全绿；`BUG-441`–`BUG-444` 已归档 `_archive/fixed_bugs/` |
| Slice 2 | 轨道 A 对话即养成主闭环（`cabinet-core/src/growth/` + `growth-coordinator` + 托管工具 + `turnTail` 不折叠提案与工具溯源） | 已完成 | `pnpm check`（489/489, 17 gates）+ `v6-slice2-growth-core` + `v6-slice2-growth-coordinator` + `v6-growth-slots` + `route-invariants-matrix` + `v2-bundle` 全绿 |
| Slice 3a | 极薄 Track B 资产抽屉（先去重再增量，保既有页签 + 双语）+ 事件驱动睡眠主干 + 标杆回归 Eval | 已完成 | `pnpm check`（494/494, 17 gates）+ `capability_growth` Eval replay（pass@1=1.000, pass^3=1.000, Mb=0）+ `pnpm cdp:journeys`（10/10 全绿, 0 exceptions） |
| Slice 3b | 实验演进项（跨席口径对齐 + 知识盲区雷达，Eval/负控 0 误报门控后接 UI） | 已完成 | `detectCrossSeatAlignmentIssues` + `extractKnowledgeGapCandidates` 落地并接入零命中 `kb_search` 埋点与睡眠扫描；`v6-slice3-sleep-and-hub.spec.ts`（6/6）证实跨年/跨区/预算vs实际/单次噪音/已收录文档 0 误报 |
| 收口 | 合同同步、`notes/implemented/` 正本、Note 体检与语义漂移审计、归档 | 已完成 | 落地 `notes/implemented/feature/2026-12-06-conversational-capability-growth.md` 并从 `docs/contracts/{product,data-model}.md` 入链；阶段 Note 语料全量体检（活跃 `implemented/` 19 篇保留、`rejected/` 5 篇保留无复活、删除 0、归档 0，洁净无边界项）；全量 `pnpm check` + `pack-parity` + `release-smoke` + `bootstrap-guards-smoke` + `cdp:journeys` + `capability_growth` Eval replay 全绿，零碰 `vendor/dsh/` |

## 仍未取

- 暂无未决阻断项；本轮全部验收标准已达成。
