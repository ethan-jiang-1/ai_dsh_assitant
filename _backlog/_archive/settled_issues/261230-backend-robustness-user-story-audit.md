---
status: 已结
opened: 2026-12-30
---

# 收口：底层逻辑健壮性审计与四波 L1 重构落地

> 立卡：2026-12-30 ｜ 结案：2026-12-31 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — 四波 fresh-context 4 枪对抗审查（同厂模型）并闭环修绿 + `pnpm check` 1931/1931 tests、17/17 gates ｜ 去向：none ｜ 可关闭：是

**问题与期望结果：** UI/UX 趋稳后，系统性敲打支撑它的底层逻辑（工作流与并发、安全隔离与 Lite-IFC、活记忆/DREAM/能力成长、核验可信度/文档读取/Client↔Host 同步）在真实与对抗用户故事下是否健壮，并以四波 L1 边界重切与单源不变量收敛所有经源码证实的漏洞与隐患。
**当前情况：** 四路源码读码审计与四波方案（T1–T12，分叉点 F1=A / F2=A / F3=A / F4=A）全部拍板收敛并**全部实现、验证、审查、提交**：最新 `pnpm check` 1931/1931 tests、17/17 gates 全绿（Wave 1 另跑过 `pack-parity`/`release-smoke`/`bootstrap-guards-smoke`）。Wave 1–4 均经 fresh-context 4 枪对抗审查并闭环修复 P1/P2（详见 [Wave 1 定论](../research/261230-backend-robustness-audit/261230-wave1-security-core-design.md)、[Wave 2 定论](../research/261230-backend-robustness-audit/261230-wave2-runtime-lifecycle-design.md)、[Wave 3 定论](../research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md)、[Wave 4 定论](../research/261230-backend-robustness-audit/261230-wave4-verify-routines-client-design.md) 的实施补遗）。
**未决问题：** 无；已知边界/未修 P2 已如实记入各波定论 §6.2/§6.3 与 §5.2/§5.3。
**下一步：** 无；本卡关闭并随研究题归档。

## 外部结果三要素

- **触发**：在 UI/UX 趋稳后，用户或对抗性输入穿过工作流/派单/席位轮转、Lite-IFC/工具策略/蓝图包/离线计算、记忆/知识/DREAM/成长提案、以及交付核验/文档解析/例程收件箱/前后端同步四条主链路。
- **用户得到**：跨档通信旁路与正向污点泄漏被彻底封死，蓝图包播种与 `cabinet_calc` 沙箱 fail-closed 且不阻塞宿主主循环；运行态锁序无环且冷恢复续聊与搬家重开行为一致；外源知识与活记忆/冲突/成长撤销守住单源不变量；仅宿主回执授核验绿标，文档解析、例程孤儿日程、收件箱持久化与前端防连击原语不再假绿或丢状态。
- **完成条件**：Wave 1–4 全部落地提交，每波均经 `pnpm check`、对应专项门禁（如 `patches/` 变更时的 `pack-parity`/`release-smoke`/`bootstrap-guards-smoke`，`src/client/` 变更时的 `cdp:journeys`/`walk:dirty`）以及 fresh-context 4 枪 `commit-adversarial-review` 通过，且 `vendor/dsh` 保持零改动。

## 验收标准

- **Wave 1（T1+T2）**：三档预设与 `headless.patch.yml` 均移除/禁用 `tool-subagent-control`，`ToolPolicy` 与 `guard.ts` 无条件硬拒 `send_message`/`list_agents`/`wait_agent`/`interrupt_agent`；`cabinet_ask` 向非 external 专席在 spawn、续聊、旧根三条路径均正向传导污点；`classifyBlueprintPackPath` 在 `compilePackDirectory`/`bootstrapCabinetHome`/`planPackUpgrade` 三处单源生效且 `manifest.deskDir` 通过 `validateDeskDir` 校验；`runOfflineCalc` 双向隔离跨 realm 异常、配 `resourceLimits`、升级为单一异步实现且不阻塞宿主事件循环。
- **Wave 2（T3+T4+T6，F1=A/F2=A）**：跨协调器锁序无环无自死锁；`isSeatBusy` 与 `finalizeSeatUpdate` 覆盖懒席位活跃子代理；搬家后重开归档事项透明迁新会话（F1=A）；DSH 0.3.0 原生冷恢复 `sendMessage` 接通（F2=A）；并发 spawn 回滚、旧根 `wait: true` 自锁、归档覆盖 `interrupted`、HMR drain 与 CAS 收口均有回归证明。
- **Wave 3（T5+T7+T8+T9，F3=A）**：安全 P1（桌面溢写、`excludedRoots`、macOS 规范化、`session_recall` 密级与 LRU 保护）闭环；`ingest_knowledge` 禁自动落盘外源文档并保留 `confidentialContext`；活记忆/冲突/背景反思/首尾删除撤销/`rule` 旁路与 `propose_skill`/DREAM 原子发布收口；`buildFrozenPromptSnapshot` 预算提升至 `18_000` 并预留核心头（F3=A）；`docs/contracts/security.md` 与 `_backlog/triggers.md` 记录 SSRF 上游边界。
- **Wave 4（T10+T11+T12，F4=A）**：仅宿主回执授 `host-recomputed`，`verification.json` 永为 `seat-declared` 且历史回执失配时 fail-closed（F4=A），同步更新 `docs/contracts/security.md` 与 `docs/contracts/data-model.md`；金融单位/量级/容差、多文件复合键回执、源漂移与 Reader 刷新、`document-reader`、Routine 孤儿日程/重入/disposed、Inbox 稳定采样与持久化、`useBusyLock` 惰性 thunk、`MatterCard` 稳定 key、批量归档撤销与 API 错误契约均经验证。

## 切片台账

| 片 | 范围 | 状态 | 关键提交 / 证据 |
|---|---|---|---|
| Wave 1 | T1（`B2-P0-1`/`B2-P0-2`）+ T2（`B2-P0-3`/`B2-P0-4`）：跨档信道闭环、正向污点传导、蓝图包白名单与 `deskDir` 校验、`cabinet_calc` 异步隔离 | 已验证 | `pnpm check`（1844/1844 tests、17/17 gates）、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke` 全绿；Rung-5 金标双次 `DSH_SNAPSHOT=replay` 通过；fresh-context 4 枪审查的 P1/P2 已修复并补回归（见 Wave 1 定论补遗） |
| Wave 2 | T3 + T4 + T6（已拍板 F1=A/F2=A）：无环锁序、DSH 0.3.0 冷恢复续聊、HMR drain 与 CAS 收口 | 已验证 | `pnpm check` 1856/1856 tests、17/17 gates 全绿；新增 `tests/host/wave2-lifecycle-hardening.spec.ts`（7 例）与 dispatch/rotation/CAS 回归；3 份 fresh-context 4 枪审查的 P1（中断记录阻塞搬家、真实事件序下 wait:true FIFO、rotation/relocation reload）与 P2 已修复并补测（见 Wave 2 定论 §6.3） |
| Wave 3 | T5 + T7 + T8 + T9（已拍板 F3=A）：安全 P1、`ingest_knowledge` 污点、活记忆撤销、DREAM 原子发布与快照预算对齐 | 已验证 | `pnpm check` 1885/1885 tests、17/17 gates 全绿；新增 `wave3-security-hardening` / `wave3-recall-and-spill` / `wave3-t8-t9-invariants` / `ingest-provenance-pending` 回归；两路 fresh-context 4 枪审查的 P1（单向 excludedRoots 围栏、接受冲突后的 edit 洗白）与关键 P2 已修复并补测（见 Wave 3 定论 §6.3） |
| Wave 4 | T10 + T11 + T12（已拍板 F4=A）：核验单一信任源、文档解析、Routine/Inbox 与前端防连击原语 | 已验证 | `pnpm check` 1931/1931 tests、17/17 gates 全绿；新增 `wave4-verify-units-reader` / `wave4-routines-inbox-routes` / `wave4-t12-client-invariants` / `wave4-receipt-workspace-root` 回归；两路 fresh-context 4 枪审查的 P1（宿主 archive 失败静默、runRoutineNow 重入窗口、授权目录 sourceFingerprints 失配、scanNow 绕过稳定门）与关键 P2 已修复并补测（见 Wave 4 定论 §5.3） |

## 已知与未决

- 历史 ADR 与否决边界核对：已查 [docs/architecture.md](../../../docs/architecture.md)、[product.md](../../../docs/contracts/product.md)、[security.md](../../../docs/contracts/security.md)、[data-model.md](../../../docs/contracts/data-model.md)、[agent-behavior.md](../../../docs/contracts/agent-behavior.md)、[notes/rejected/AGENTS.md](../../../notes/rejected/AGENTS.md)、[triggers.md](../../triggers.md) 与 [错误类别注册表](../../ledgers/mistake-classes.md)。
- **上游只读约束**：`vendor/dsh`（`dsh-v0.3.0-rc.4`）只读严禁打补丁；`SubagentManager.finishDisposal`、`HttpFetchProvider`、`WorkspaceRegistry` 等上游语义一律在 `packages/dsh-smart-assistant/` 侧适配或明确合同边界。
- **熔断纪律**：对照 [mistake-classes.md](../../ledgers/mistake-classes.md)，`M2`–`M11` 均远超 3 次熔断阈值；每波坚持 L1 边界重切与单源不变量，不堆叠局部 `if`。

## 方案与取舍

四条系统性 L1 重构轨道（详证见 [审计总览](../research/261230-backend-robustness-audit/261230-story-audit-overview.md)）：

- **Track A（单主权运行态生命周期与并发收敛 · M7/M8/M9）**：打通搬家/轮转/停用/开事项/懒唤醒跨协调器互斥；`isSeatBusy` 与 `finalizeSeatUpdate` 覆盖懒席位活跃子代理；适配 DSH 0.3.0 `SubagentManager` 语义；修复旧根会话 `wait: true` 自锁与归档态覆盖 `interrupted`；给 `syncDispatchTools` 补 `disposed` 守卫并纳入 teardown drain；补齐 Routine 孤儿日程与 `agent/disposed` 清理、exposed `rehydrateDispatches()` 与 `cabinet.yaml` 重载、以及 Inbox 写入稳定与持久。
- **Track B（完整污点与信道闭环 · M2/M3/M4）**：物理移除 `tool-subagent-control` 并设 `send_message`/`list_agents`/`wait_agent`/`interrupt_agent` 红线；补 `cabinet_ask` 向非 external 专席的正向污点传导；`.cabinet-dispatches/` 溢出移出共享桌面并改走 `SafeBoundaryFs`；`session_recall` 对齐 `seat.clearance` 并扩展 LRU `protectedSessionIds`；`guard.ts` 补齐 `excludedRoots` 递归检索拦截；`isForbiddenAuthorizedDir` 全量 canonicalize 并补齐 `reservedSystemRootOf`；蓝图包播种与升级改白名单并校验 `manifest.deskDir`；`cabinet_calc` 双向跨 realm 异常隔离、`resourceLimits` 与单一异步实现。
- **Track C（统一记忆 / 知识 / 成长可信度与撤销不变量 · M2/M7/M8/M9/M10）**：`ingest_knowledge` 禁自动落盘外源文档并保留 `confidentialContext` 与交付物溯源；`handleMemoryItem` 编辑保污点；`conflicts.json` 保密级并补 `confirmConfidential`；`consolidate.ts` 禁静默 `delete` 与 `[delete, append]` 旁路并校验外源 `contradicts`；`resolveHunkStart` 修复首尾纯删除撤回错位；`revertSkillProposalOnDisk`/`pruneLearnedSkillOnDisk` 补内容漂移检查；`propose_skill` 防覆盖内置技能、补字节上限、`patch` lint 与档位污点；DREAM 原子发布/取消/唤醒/租约与启动恢复 `committed`；`buildFrozenPromptSnapshot` 提升至 `18_000` 并预留核心记忆头（F3=A）；`rule` 提案经由 facade 与冲突冻结。
- **Track D（诚实核验、文档解析与 Client↔Host 交互原语 · M5/M6/M8/M9/M11）**：仅宿主 `verify_deliverable` 回执可授 `host-recomputed`（F4=A），历史回执失配无条件 fail-closed；对齐 `%`/`‰`/`bp`/`bps` 量级、中文单位与 `numbersMatchWithinTolerance`；多文件回执改复合键 `(dir, fileName)`、开放 Reader 响应失效并持久化 `sourceFingerprints`；`document-reader.ts` 补文本异常兜底、折叠多行单元格换行、`sharedStrings` 超限止损；`useBusyLock` 改惰性 thunk、`MatterCard` 稳定 key、批量归档撤销防误跳/错色与 `archiveSession` 去重；统一 `/api/cabinet.*` `reason`/`error`/`errorCode` 契约。

## 逐项敲打队列

| 序 | 议题 | 轨道 | 严重级 | 进度 | 材料入口 |
|---|---|---|---|---|---|
| T1 | 跨档 `send_message`/`list_agents` 旁路与 `cabinet_ask` 正向污点传导 | B | P0 | **Wave 1 已拍板** | [Wave 1 定论](../research/261230-backend-robustness-audit/261230-wave1-security-core-design.md) |
| T2 | 蓝图包播种白名单、`deskDir` 校验与 `cabinet_calc` `hostBridge`/异步化 | B | P0 | **Wave 1 已拍板** | [Wave 1 定论](../research/261230-backend-robustness-audit/261230-wave1-security-core-design.md) |
| T3 | `relocateDeskDir`/`rotateSeat`/`toggleSeatDisabled` 互斥与子代理忙碌判定 | A | P0 | **Wave 2 已拍板（F1=A）** | [Wave 2 定论](../research/261230-backend-robustness-audit/261230-wave2-runtime-lifecycle-design.md) |
| T4 | DSH 0.3.0 `sendMessage` 续聊失效、并发 spawn 回滚与旧根会话 `wait: true` 自锁 | A | P0/P1 | **Wave 2 已拍板（F2=A）** | [Wave 2 定论](../research/261230-backend-robustness-audit/261230-wave2-runtime-lifecycle-design.md) |
| T5 | 桌面溢写 `.cabinet-dispatches/`、`excludedRoots`、macOS 规范化边界与 `session_recall` 密级 | B | P1 | **Wave 3 已拍板** | [Wave 3 定论](../research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md) |
| T6 | 归档中断状态覆盖、HMR `drainWrites` 僵尸工具泄漏与 CAS 死锁（`dispatches.json`/`cabinet.yaml`） | A | P1 | **Wave 2 已拍板** | [Wave 2 定论](../research/261230-backend-robustness-audit/261230-wave2-runtime-lifecycle-design.md) |
| T7 | `ingest_knowledge` 外源自动落盘、`confidentialContext` 丢失与交付物溯源 | C | P0/P1 | **Wave 3 已拍板** | [Wave 3 定论](../research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md) |
| T8 | 活记忆/冲突/背景反思的污点洗白、静默删改、`rule` 旁路与首尾删除撤销错位 | C | P1 | **Wave 3 已拍板** | [Wave 3 定论](../research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md) |
| T9 | `propose_skill` 覆盖内置技能/预算/lint 与 DREAM 原子发布/取消/唤醒 + 快照预算失真 | C | P1 | **Wave 3 已拍板（F3=A）** | [Wave 3 定论](../research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md) |
| T10 | `verification.json` 伪绿、`%`/`bp`/`‰` 容差、多文件回执与 Reader/源漂移失效 | D | P0/P1 | **Wave 4 已拍板（F4=A）** | [Wave 4 定论](../research/261230-backend-robustness-audit/261230-wave4-verify-routines-client-design.md) |
| T11 | `document-reader` 崩溃/换行错位/`sharedStrings` 与 Routine 孤儿日程 / Inbox 丢失 | A/D | P1 | **Wave 4 已拍板** | [Wave 4 定论](../research/261230-backend-robustness-audit/261230-wave4-verify-routines-client-design.md) |
| T12 | `useBusyLock` 急切求值连击、`MatterCard` 索引 key、批量归档撤销与 API 错误契约 | D | P1/P2 | **Wave 4 已拍板** | [Wave 4 定论](../research/261230-backend-robustness-audit/261230-wave4-verify-routines-client-design.md) |

## 关闭条件

- Wave 1–4 切片台账全部为 `已验证`，对应测试、门禁与 `commit-adversarial-review` 证据完整落卡。
- 合同变更（`docs/contracts/security.md`、`docs/contracts/data-model.md`）与边界记录（`_backlog/triggers.md`）同步落地。
- 研究题 [261230-backend-robustness-audit](../research/261230-backend-robustness-audit/README.md) 随本卡关闭一并归档进 `_backlog/_archive/`（硬规则 14）。
