---
topic: 底层逻辑健壮性审计跨四边界去重总览与 L1 重构轨道
intent: 将四路源码读码审计结果去重、映射到错误类别与四条 L1 重构轨道，并给出按用户故事逐项敲打的建议顺序
---

# 底层逻辑健壮性审计总览（2026-12-30）

## 审计方法与证据边界

- **只看真实源码，不猜不脑补**：四路独立只读审计员分别覆盖工作流/生命周期（B1）、安全/IFC（B2）、记忆/DREAM/成长（B3）、核验/文档/例程/前后端同步（B4），并按需对照只读上游 `vendor/dsh/`（`dsh-v0.3.0-rc.4`）核验具体符号（如 `SubagentManager.finishDisposal` / `deliverToMember`、`HttpFetchProvider`、`SkillRegistry` rank 语义、`approval/decided` 枚举）。
- **核心发现已二次直读复核**：`tool-catalog.ts`、`taint.ts`、`seed.ts`、`calc.ts`、`guard.ts`、`paths.ts`、`dispatch-settlement.ts`、`dispatch-coordinator.ts`、`seat-lifecycle.ts`、`seat-state-kernel.ts`、`manager.ts`、`matter-coordinator.ts`、`growth-coordinator.ts`、`brain-routes.ts`、`consolidate.ts`、`clean-and-patch.ts`、`snapshot.ts`、`deliverable-routes.ts`、`verification-trust.ts`、`arithmetic-gate.ts`、`matter-cards.tsx` 均已逐行核对。
- **零改码**：本轮未修改 `packages/`、`docs/`、`notes/`、`vendor/`，未触碰 `runtime/` 或 `~/.dsh`。

## 10 项去重 P0 总表

> 说明：B2 的 `P1-5`（`ingest_knowledge` 外源自动落盘与 sealed 溯源丢失）与 B3 的 `#1` / `#2` 同根（且 B2 额外抓出 `readHostDeliverableProvenance` 未接入 `sourceMayCarryConfidential`），下表合并计入 `#9`–`#10`，去重后共 **10 项 P0**。

| 编号 | 边界 | 核心缺陷 | 错误类 | 所属轨道 | 详证 |
|---|---|---|---|---|---|
| **P0-1** | B2 | 原生 `send_message` / `list_agents` 完全绕过跨档 Lite-IFC、air-gap 与 `<untrusted_external_data>` 包裹（含 `cabinet-sealed → cabinet-external` 直传） | M2 | Track B | [B2](261230-b2-security-ifc-audit.md) |
| **P0-2** | B2 | `cabinet_ask` 向非 external 的 `cabinet-general` 专席（如 `secretary`）派单不做正向污点传导，同时 `effectiveSessionTaint` 清空祖先链，可洗白致命三要素直调 Playwright MCP | M2 | Track B | [B2](261230-b2-security-ifc-audit.md) |
| **P0-3** | B2 | 第三方蓝图包未经过滤直拷控制面文件（`tool-policies.yaml` 提权为 `user` 层、影子 `cabinet.yaml` 绕过 BUG-685、`deskDir` 未过 `validateDeskDir`） | M2/M3 | Track B | [B2](261230-b2-security-ifc-audit.md) |
| **P0-4** | B2 | `cabinet_calc` Worker 侧注入 `vm` 的 `hostBridge` 与 `makeReadHelper` 缺异常隔离（跨 realm Error 逃逸风险），且缺 `resourceLimits`、主线程 `Atomics.wait` 阻塞事件循环 | M2/M10 | Track B | [B2](261230-b2-security-ifc-audit.md) |
| **P0-5** | B1 | 旧根会话 `cabinet_ask(wait: true)` 在同专席有第二单排队时，`hasOtherOpenDispatch` 丢弃自身事件并死锁 90s，最终永久泄漏 `running` 派单与 `active` 事项 | M7/M9 | Track A | [B1](261230-b1-workflow-lifecycle-audit.md) |
| **P0-6** | B1 | `relocateDeskDir` 与 `openMatter`/`reopenMatter`/`ensureSeatSession` 无互斥，且 `pruneStaleCabinetWorkspaces` 会删除含归档事项的旧 workspace，重开后永久撞围栏 | M7/M9 | Track A | [B1](261230-b1-workflow-lifecycle-audit.md) |
| **P0-7** | B1 | `isSeatBusy` 与 `finalizeSeatUpdate` 只看 `seat.currentSessionId`，完全忽略懒席位活跃子代理；停用或改安全边界可直接发生在子代理执行途中 | M7/M8 | Track A | [B1](261230-b1-workflow-lifecycle-audit.md) |
| **P0-8** | B4 | 交付包内席位可写的 `verification.json` 可在主机回执 SHA-256 失效后回落接管并掩盖篡改，且纯字面量 `script: "100"` 可零运算伪造 `host-recomputed` 绿标并绕过引用/链接/新鲜度核验 | M2/M8 | Track D | [B4](261230-b4-verify-routines-client-sync-audit.md) |
| **P0-9** | B3/B2 | `ingest_knowledge` 的 `shouldApplyNow` 漏检 `!authoriallyUntrusted`，干净会话带 `confirm: true` 可把 `inbox/`/`attachments/`/`cabinet-external` 外源文档直接落盘并归档旧 curated 文件 | M2 | Track C | [B3](261230-b3-memory-dream-growth-audit.md) · [B2](261230-b2-security-ifc-audit.md) |
| **P0-10** | B3/B2 | `ingestKnowledgeFile` 的 `confidentialContext` 漏记 `sourceConfidential` 与 `sourceMayCarryConfidential`（且未查 `deliverable-provenance.json`），确认期可把机密/sealed 交付物降级为 `public`/`internal` | M2 | Track C | [B3](261230-b3-memory-dream-growth-audit.md) · [B2](261230-b2-security-ifc-audit.md) |

## P1 与 P2 分布概览

| 边界 | P0 | P1 | P2 | 核心主题 |
|---|---:|---:|---:|---|
| **B1 工作流与生命周期** | 3 | 6 | 5 | DSH 0.3.0 `finishDisposal` 让 `sendMessage` 续聊归零、`rotateSeat` 并发、`wait: true` 覆盖 `interrupted`、HMR `drainWrites` 僵尸工具泄漏、Routine 孤儿日程、`dispatches.json`/`cabinet.yaml` CAS 死锁 |
| **B2 安全与隔离** | 4 | 6（含与 B3 合并的 1 项） | 4 | `excludedRoots` 递归检索失效、`isForbiddenAuthorizedDir` 非规范边界旁路、`session_recall` 漏检 `clearance` 与 LRU 污点驱逐、`.cabinet-dispatches/` 桌面明文溢写、SSRF DNS TOCTOU 边界 |
| **B3 记忆、DREAM 与成长** | 2 | 10 | 5 | UI 编辑洗白 `sourceQuote` 泄漏进 DREAM/Sleep、`conflicts.json` 丢保密级、`consolidate` 静默删除与 `[delete, append]` 旁路、首尾纯删除撤销错位、`revertSkillProposalOnDisk` 无漂移校验、`propose_skill` 覆盖内置技能/无字节上限、`DREAM` 非原子发布与唤醒丢失、`MemoryWriteFacade` 启动跳过 `committed`、`buildFrozenPromptSnapshot` 预算失真、`rule` 提案绕过 facade |
| **B4 核验、文档、例程与前后端** | 1 | 8 | 1（含多子项） | `%`/`‰`/`bp`/`bps` 100–10,000x 错配与零值容差、开放 Reader 不失效/源漂移不存/多文件回执互覆、文本异常未捕获/多行单元格行号错位/`sharedStrings` 越界、Routine 停删席拖垮收件箱与重叠运行、`DeskInboxWatcher` 复制竞态/静默死机/重启丢件、`useBusyLock` 急切求值连击重复提交、`MatterCard` 索引 key、批量归档撤销误跳与绿 toast、`/api/cabinet.*` 错误契约分裂 |

## 四条系统性 L1 重构轨道

为什么建议按轨道做 L1 调整而不是逐条打补丁？对照 [错误类别注册表](../../../ledgers/mistake-classes.md)，本次几乎所有问题都落在反复触发熔断的类别里——根本模式是**「同一件事有两份事实源或两个入口，后加的守卫只覆盖了其中一个」**：

1. **Track A · 单主权运行态生命周期与并发收敛（B1 + B4 Routine/Inbox）**：把席位、搬家、轮转、事项、懒唤醒与 HMR `disposed` 收进统一的生命周期锁与存活态；让 `isSeatBusy` 以「所有运行在该席位语义下的会话（含活跃子代理）」为单一定义；对 DSH 0.3.0 `SubagentManager` 销毁语义做出显式产品/架构抉择。
2. **Track B · 完整污点与信道闭环（B2）**：所有模型间通信（`cabinet_ask`、`cabinet_open_matter`、`send_message`、`session_recall`、`@session`）与控制面文件落点（`.cabinet-dispatches/`、蓝图包播种、`authorizedDirs`/`deskDir`、`cabinet_calc` 桥接）必须服从同一份 Lite-IFC 与边界谓词。
3. **Track C · 统一记忆 / 知识 / 成长可信度与撤销不变量（B3）**：所有写入（UI 编辑、`remember_preference`、`consolidate`、冲突裁决、`rule` 提案、DREAM）收敛进同一套「带污点元数据 + 经 `MemoryWriteFacade` 可恢复 + 不可无依据覆盖/静默删」不变量；统一 `ingest_knowledge` 与 `propose_skill` 的源污点、密级、预算与漂移守卫。
4. **Track D · 诚实核验、文档解析与 Client↔Host 交互原语（B4）**：主机回执成为 `host-recomputed` 的唯一真源（`verification.json` 降级为自报材料）；数值与单位解析收成单源；文档行号模型与 Reader 契约对齐；`useBusyLock` 全部改为惰性 thunk，统一 `/api/cabinet.*` 错误信封。

## 四边界已加固良好（重构必须保留的不变量）

- **B1**：`KeyedSerialQueue` 异常隔离与无环锁序；同轮多事项立卡的 `turnSiblings` 防误拦与失败回滚；重启中断派单恢复（`markInterruptedDispatchesOnBoot`）；原生归档/取消归档快切防逆转与客户端按 `updatedAt`/`lastSeenAt` 幂等合并；`createSeat`/`cloneSeat` 预校验与回滚；`validateDeskDir` 与 `migrateDeskContents` 软链防护；`inbox-watcher` 的 `tryClaimInboxArrival` 互斥；`installPresetSelectGuard` 的卸载复原。
- **B2**：`headless-guard.ts` fail-closed 全检；`WriteApproverState` 5 条件收口；事务性 `tools.restrict` 先装后拆与失败锁死；`ToolPolicy` 单调合并、不可推翻红线、20,000 节点 BFS 预算与 `apply_patch` 拒绝；Layer 1 SSRF 与代理判定语义对齐；`TaintTracker` 损坏 fail-closed 与报错路径传导污点；单席导入导出 `portability.ts` 严格剥离与拒软链；`document-reader` 15MB/20MB/XFD/400k 预算；`@session` 引用先判密级再判直接子代。
- **B3**：`brain:all` 序列化与启动期槽位 #1 恢复；主写路径 `200` 行 / `25 KB` 上限与同步工具护栏；`checkHardGuardSync` 保护 `shared/dream/`、核心记忆文件与控制面 JSON；注入/不可见字符/protocol-relative IP URL 清洗；技能路径遍历/软链/YAML 注入防护；DREAM 只读输入过滤与确定性无损清理；知识索引损坏 fail-closed 与 `fileSources` 防撞名；所有核心账本走 `SafeBoundaryFs`。
- **B4**：ZIP/Flate 炸弹与 XXE 防护；`SafeBoundaryFs` 软链穿越防护与 `verification-receipts.json`/`deliverable-provenance.json` 原型污染防护；`request-schema.ts` 全 POST 请求严格校验；`RoutineCoordinator` 同步节流与 cron 规范化；`useVersionedAsync`/`useKeyedSingleFlight` 与 `CabinetPanel` 的 `expectedRevision` 并发防护。

## 建议逐项敲打顺序（对应推敲卡 T1–T12）

1. **先打安全底线（P0 隔离面）**：`T1`（`send_message` 与正向污点） → `T2`（蓝图包播种与 `cabinet_calc` 沙箱）
2. **再打多事务/并发骨架（P0 生命周期面）**：`T3`（搬家/轮转/停用互斥与忙碌定义） → `T4`（DSH 0.3.0 续聊失效与 `wait: true` 死锁）
3. **打剩余安全与稳定性 P1**：`T5`（桌面溢写/`excludedRoots`/macOS 规范化/`session_recall`） → `T6`（归档中断/HMR 泄漏/CAS 死锁）
4. **打记忆、知识与成长可信度**：`T7`（`ingest_knowledge` P0） → `T8`（污点洗白/静默删改/撤销错位） → `T9`（`propose_skill` 与 DREAM/快照预算）
5. **打核验诚信、文档读取与 UI 交互原语**：`T10`（`verification.json` 伪绿/单位容差/多文件回执） → `T11`（文档读取/Routine/Inbox） → `T12`（`useBusyLock`/批量撤销/API 契约）
