# Agent Note: 桌面记忆体验重构与 DREAM 可恢复跨会话整理

Status: implemented

## Problem

改版前桌面幕僚团在记忆与成果面上存在四类结构性失真：
1. 记忆查看与改动分散在对话副视图 `TA 记得的`、`记忆与成果` 7 个并行页签以及 `幕僚工作室` 共识文件/冲突页签之间，用户在一次提问中无法判断应从哪处核对，且承诺与交付被错误塞进记忆弹窗；
2. 记忆写入通道分裂在对话内工具、浏览器单行编辑、外源冲突裁决与磁盘直接写入之间，缺少统一的串行锁与可撤销边界，直接改写易在并发修改时静默丢内容或留下半截写入；
3. 主理人与共用记忆条目随对话累积、重复或覆盖出厂占位语，但缺少不碰加密席位、可中断恢复、又能让用户按条放行高风险合并的后台整理机制；
4. 用户在对话里直接纠正或要求忘掉一条长期记忆时，模型缺少专用改忘工具，只能重走新增或模糊覆写，既易错改相似条目也难以提供一键撤回。

## Decision

1. **信息架构做减法与单点归位**：全局退场对话副视图 `TA 记得的`，全会话统一收束为 `对话 | 进展与成果`（专席会话在 `进展与成果` 首行显式披露单席能力边界并提供返回与入口直达）；左栏 `记忆` 入口收敛为双透镜 `它记得的 | 学会的打法与资料`，并将 `后台整理记录与恢复` 与 `原始文件（高级）` 收纳在底部二级视图；`幕僚工作室` 退场共用文件与记忆冲突页签；交付文档、承诺待办与逾期复核归位到 `进展与成果`、右侧阅读器及 `例行事务`；左栏与记忆页显式披露 `USER.md`（`2,500` 字符）与 `shared/MEMORY.md`（`3,000` 字符）注入预算及实装字符占比，并诚实说明仅主理人对话全量注入与外联席位知情范围。
2. **统一记忆写门面与行级逆补丁撤销**：宿主侧 `packages/dsh-smart-assistant/src/host/memory-write-facade.ts` 作为 `USER.md` 与 `shared/MEMORY.md` 的唯一写入口，串行化磁盘读写、维护 `file_modified` / `same_heading_conflict` / `needs_attention`（409）并发契约，并把每次真实变更（含手动编辑 `manual_edit` 与整理落地）记录到具备 `opId` 与行级逆补丁 `linePatch` 的持久操作账本，支持最近变化栈中的独立多步撤销。
3. **可恢复、双桶克制的 DREAM 跨会话整理**：`packages/dsh-smart-assistant/src/core/dream/schema.ts`、`packages/dsh-smart-assistant/src/core/dream/policy.ts`、`packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts`、`packages/dsh-smart-assistant/src/core/dream/plan.ts` 与 `packages/dsh-smart-assistant/src/host/dream-coordinator.ts` 组成后台整理链路：
   - 仅当存在未处理增量信号，且非空会话触发（启动首槽滞后补偿或闲置节流）达到双源合计数 / 注入预算 75% / 新信号阈值时运行；
   - 输入严格限定为 `USER.md`、`shared/MEMORY.md` 与仅限非 `cabinet-sealed` 隔离档的 `primary` 席位 `MEMORY.md`，永不读取其他专席 `MEMORY.md`、高密 `cabinet-sealed` 席位或整段对话 JSONL 历史，也不把污染上下文送入整理提示；
   - 低风险确定性去重、清除出厂占位与受控合并直接执行且支持单步撤销；需模型参与的重排或删改按 `attention` 分为必须拍板的 `decision` 与可忽略/可逆的 `optional`，支持三级模型回退、低推理预算与 8 断点崩溃恢复，并在 `packages/dsh-smart-assistant/src/client/panels/dream-tab.tsx` 提供 7 态、索引重建与双终态退出面板。
4. **整树防旁路守卫与对话内安全改忘**：`packages/dsh-smart-assistant/src/core/ifc/paths.ts`、`packages/dsh-smart-assistant/src/core/ifc/guard.ts`、`packages/dsh-smart-assistant/src/core/ifc/calc.ts` 对 `<dataDir>/shared/dream` 全目录实施整树硬拒绝（覆盖所有席位、`cabinet_calc` 及父目录递归列举/搜索）；`packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts`、`packages/dsh-smart-assistant/src/core/roster/capabilities.ts` 与 `packages/dsh-smart-assistant/src/host/brain-hooks.ts` 为主理人提供 `revise_memory`，命中多条时返回 `ambiguous` 候选列表绝不静默改写，污点会话直接拒绝，命中单条经 `MemoryWriteFacade` 落盘并在 `packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx` 附带 `[为什么][撤回]` 回执。

## Alternatives considered

- **外置 SQLite / 向量记忆服务端方案**：曾考虑另建嵌入索引进程托管桌面记忆，但违背 V2「零重外部依赖 + 可核查 Markdown 文件底座」契约，已归档拒选，继续以双 Markdown 文件 + 结构化 JSON 账本为唯一事实源。
- **使用 `ctx.schedule` 轮询定时触发整理**：周期唤醒在无增量信号时白白占用额度并污染用户例行日程列表；改由 `DreamCoordinator` 结合启动一次补偿 + 闲置防抖及信号门限按需触发，同时保留 HMR 单重入租约与断电状态机恢复。
- **整文件快照 SHA-256 覆盖撤销**：在多步连续整理或用户交叉编辑场景下，整文件恢复会连带覆盖后续合法变更；改用带上下文锚点的行级逆补丁 `linePatch`（先核行指纹再回退），确保中间某步撤销不破坏相邻新条目，无法安全应用时显式报冲突止血。
- **带冒号短语一律自动合并标题**：把含中文或英文冒号的普通句子强行归一化成加粗标题容易打坏 `BULLET_HEADING_RE` 语义边界；确定性清洗仅剥离出厂占位和逐字精确重复，任何涉及措辞重写的判断一律交由带差异对比的提案流处理。

## Consequences

- 正向收益：全插件只剩一个日常记忆面板（双透镜）与一条对话内改忘工具，记忆条目去除出厂占位、内联长引文噪音与无意义的 1 条分组头，同时实现可崩溃恢复、可独立按条撤销、对模型隐形的 DREAM 后台整理。
- 运行约束与成本：新增 `<dataDir>/shared/dream/` 持久目录及对应后台 API（`/api/cabinet.dream`、`/api/cabinet.memory-item`），宿主在未启用模型或无增量信号时零 LLM 调用，但在大量积压信号进入整理阶段时会额外发起一次独立低推理整理请求；全目录路径禁止模型侧任何工具触达。
- 验证矩阵与守护面：核心策略、行补丁与整树守卫由 `tests/core/dream-core.spec.ts` 与 `tests/core/dream-guard-matrix.spec.ts` 锁定；写门面并发与 8 断点崩溃恢复由 `tests/host/dream-coordinator-and-facade.spec.ts` 与 `tests/host/cabinet-host-and-roster.spec.ts` 锁定；前端双透镜、多步撤销、DREAM 7 态面板与 `[为什么][撤回]` 回执由 `tests/client/memory-hub-redesign.spec.ts` 与 `tests/client/dream-tab.spec.ts` 锁定；合同基线见 `docs/contracts/product.md`、`docs/contracts/data-model.md`、`docs/contracts/security.md` 与 `docs/contracts/presets.md`。
