---
topic: Wave 3 敲打方案（T5 + T7 + T8 + T9）：安全 P1 收口、知识入库污点、活记忆撤销与 DREAM/预算对齐
intent: 统一落盘数据的污点、密级、撤销与提示词预算不变量，给出 Track B(P1) 与 Track C 全量 L1 设计方案
---

# Wave 3 敲打定论：数据污点、活记忆撤销与 DREAM/预算对齐（已拍板）

> 状态：设计已拍板（F3=A：`maxChars` 扩至 `18_000` 并前置预留 `USER.md` / `shared/MEMORY.md`）｜ 覆盖：T5（`B2-P1-1`–`P1-4`、`P1-6`、`P2-1`–`P2-4`）+ T7（`B3-P0-1`、`B3-P0-2`、`B2-P1-5`、`B3-P2-1`）+ T8（`B3-P1-1`–`P1-5`、`P1-8`、`P1-10`、`P2-2`）+ T9（`B3-P1-6`、`P1-7`、`P1-9`、`P2-3`–`P2-5`）｜ 依据：[B2 安全审计](261230-b2-security-ifc-audit.md) · [B3 记忆与成长审计](261230-b3-memory-dream-growth-audit.md)

## 一、T5 · 安全 P1 与围栏纵深收口

1. **`.cabinet-dispatches/` 迁出共享桌面（`B2-P1-4`）**：
   - 经 `SafeBoundaryFs` 落 `<dataDir>` 并按密级/可信度物理分仓：
     - 机密 / `cabinet-sealed` 溢写 → `<dataDir>/shared/confidential/dispatches/<safeId>.md`（自动落入 `confidentialCanonical` 围栏与 `confidentialRead` 污点保护）；
     - 外源 / `web-tainted` 溢写 → `<dataDir>/shared/dispatches/untrusted/<safeId>.md`（纳入 `getUntrustedRootsForTaint` / `isUntrustedReadTarget` 与 `read_document` 外源包裹）；
     - 干净内部溢写 → `<dataDir>/shared/dispatches/<safeId>.md`。
   - `guard.ts` 将上述全部溢写目录设为宿主只读并禁止 `cabinet-external` 访问，根治桌面明文外泄与预植软链风险。
2. **`excludedRoots` 递归检索拦截（`B2-P1-1`）+ 他席机密 `authorizedDirs` 地板（`B2-P2-3`）**：
   - `guard.ts` 第 5c 段拒绝 `isSubtreeTool`（`grep` / `glob`）覆盖 `matchedKnowledge.collection.excludedRoots` 或他席机密 `authorizedDirs` / 挂载根。
   - `resolveSeatKnowledge` 与 `resolveSeatKnowledgeWithSiblings` 将其他席位的机密 `authorizedDirs` 纳入单调密级地板与 `excludedRoots`。
3. **`isForbiddenAuthorizedDir` 规范化边界与系统根（`B2-P1-2`）**：
   - 在 `src/core/ifc/paths.ts` 对 `resolvedPath` 与全部非空 `boundaries.{userHome,dshHome,dataDir}` 统一执行 `resolveCanonicalSync` 后再比较（修复 macOS `/var`→`/private/var` 与软链 `DSH_HOME` 绕过）。
   - `validateAuthorizedDirs` 与 `guard.ts` 统一补齐 `reservedSystemRootOf` 检查。
4. **`session_recall` 密级对齐与 LRU 污点水位线（`B2-P1-3`）**：
   - 保留 `BUG-144(c)/204` 既有契约：`clearance === 'confidential'` 席位仍可召回历史并按规则传播 `touchedSealed`/`touchedExternal`；
   - 对 `seat.clearance !== 'confidential'` 席位，严格过滤掉 `cabinet-sealed`、机密席位、`confidentialRead` 污点与非 cabinet/未知预设命中；任意非 cabinet 预设（如 `standard`/`chat`）一律 fail-closed 视同双污点。
   - `protectedSessionIds()` 纳入 `retiredSessionIds`、30 天内可重开归档事项与活跃 `primary-topic`；`maxPersistedSessions` 提至 `2000` 并在 `session-taint.json` 记 `evictedBeforeIso` 水位线，对早于水位线的被驱逐历史会话 fail-closed。
5. **SSRF DNS TOCTOU 上游边界（`B2-P1-6`）**：
   - `vendor/dsh` `HttpFetchProvider` 只读不可补丁；明确写入 `docs/contracts/security.md` 为架构边界（高安全部署须依赖网络层/出口 HTTP(S) 代理钉 IP），并在 `_backlog/triggers.md` 登记 `pnpm sync-dsh` 核验触发器。
6. **P2 纵深打包（`B2-P2-1`–`P2-4`）**：
   - `guard.ts` `hostOwned` 增加 `<dshHome>/{skills,profiles,packs}`，并匹配 `<dshHome>` 下任意 `.credentials*` 路径段（覆盖 `.credentials/<file>`）。
   - `findSymlinkBelowRoot` 在 `path.resolve()` 折叠 `..` 前按原始路径段逐级 `lstatSync`。
   - `read_mcp_resource` 携带 `https://` URL 在 `confidentialRead` 下同步硬拒（与 `mcp__*` 对齐）。
   - `applyMatterContextAndOriginTaint` 补 `expandTildePath` 与 `isUntrustedReadTarget`。
   - `fileTrustForCollection` / `collectFilesForCollection` 补 macOS/Windows 大小写折叠；`ensurePromptGuard` 的 `tool:<group>` 同步校验 `disableNativeTools`。

## 二、T7 · `ingest_knowledge` P0 收口（`B3-P0-1`、`B3-P0-2`、`B2-P1-5`、`B3-P2-1`）

1. **接入交付物溯源**：当 `sourceKind === 'deliverable'` 时查询 `readHostDeliverableProvenance(dataDir, relDir)`——若 `creatorSeatId` 或 `contributorSeatIds` 含 `cabinet-sealed` / `clearance: 'confidential'` 席位则置 `provenanceConfidential = true`；含 `cabinet-external` 则置 `provenanceUntrusted = true`。
2. **修复 `shouldApplyNow`（`B3-P0-1`）**：非主人直控调用时，只要 `taint.untrustedInput || authoriallyUntrusted || provenanceUntrusted || effectiveTrust === 'external-untrusted'` 任一为真，强制降入 `pending` 人工确认队列，严禁自动落盘或归档旧 curated 文档。
3. **修复 `confidentialContext`（`B3-P0-2` + `B2-P1-5`）**：持久化完整 `sourceMayCarryConfidential`（`taint.confidentialRead || sourceConfidential || provenanceConfidential || sealed-deliverable`），彻底封死确认期降级绕过 `BUG-904` 与 `confirm_confidential_required`。
4. **工具与 HTTP 一致性及确认期校验（`B3-P2-1`）**：
   - `buildIngestKnowledgeTool` 暴露 `collectionId` 并传入规范 `sourceCoordinate`；HTTP `ingest-deliverable` 消费 `targetSeatId`。
   - pending→confirm 重跑 `inspectKnowledgeDocumentReadability` 与源哈希漂移检查；`saveGrowthProposals` 失败时同时回滚写入文件与 `index.yaml`。
   - 仅在真正发生替代归档时记录 `supersededRelPath`（并在显式 `supersedeOld: true` 时正确处理同词干已登记旧版）。

## 三、T8 · 活记忆、冲突、背景反思、撤销、`rule` 与启动恢复

1. **UI 编辑保污点（`B3-P1-1`）**：`handleMemoryItem` 复制 `prior.sourceQuote`/`prior.synthesis` 时必须同步保留 `prior.confidentialContext` 与 `prior.untrustedContext`（或编辑重写后剥离涉密原话），严禁将机密原话洗白进 DREAM 提示词与共享 Sleep 技能。
2. **`conflicts.json` 补 `confidential?: boolean`（`B3-P1-2`）**：`remember_preference` 与 `handleMemoryProposal` 转入冲突队列时完整传递 `confidentialRead`/`confidentialContext`；`handleConflict` 在 `target.confidential === true` 且缺少 `confirmConfidential: true` 时返回 409 `confirm_confidential_required`。
3. **`parseAndApplyConsolidation` 收口（`B3-P1-3`）**：
   - `op: "delete"` 与 `rewrite` 一致，一律冻结为冲突（禁静默删）；
   - `findConflictingLine` 统一对照初始快照 `currentText`，封堵 `[delete, append]` 覆盖旁路；
   - 外源污点轮必须先验证 `contradicts` 真存在于磁盘 bullet 中才可入 `conflicts.json`（对齐 DREAM `BUG-933`），否则进 `pendingDrafts`；
   - `BrainConsolidator.consolidateNow` 改走 `MemoryWriteFacade` 获得快照与撤销。
4. **首尾纯删除撤销锚点（`B3-P1-4`）**：`resolveHunkStart` 在 `insertedLines.length === 0` 时对 BOF/EOF 单侧锚点做唯一匹配搜索——已复原返回 `noop`，锚点丢失或歧义返回 `undefined` 升级 `needs_attention`（409），绝不回退 `clampedExpected` 盲插。
5. **技能撤回/修剪漂移校验（`B3-P1-5`）**：应用/提案时记录 `appliedContentSha256` / `expectedSha256`；`revertSkillProposalOnDisk` 与 `pruneLearnedSkillOnDisk` 检测到文件已改动返回 409，拒绝盲删或盲覆。
6. **`MemoryWriteFacade` 启动恢复 `committed`（`B3-P1-8`）**：`recoverOnBootInternal` 除 `status === 'intent'` 外，幂等扫描近期 `status === 'committed'` 且关联 `proposalId`/`conflictId` 仍为 `pending` 的记录并补完 `finalizeLinkedRecordsOnRecoveredCommit`。
7. **`rule` 提案收敛与撤销返回一致（`B3-P1-10`、`B3-P2-2`）**：`applyRuleProposalOnDisk` / `revertRuleProposalOnDisk` 统一经由 `MemoryWriteFacade`（自带 `checkMemoryCap` 与快照）并在应用前查 `findConflictingLine`；`detectCrossSeatAlignmentIssues` 对源自 `cabinet-external` 的声明设 `untrustedContext: true`；`handleMemoryItem { action: 'undo' }` 改为在 `undoApply` 之后再读 `loadConflicts`。

## 四、T9 · `propose_skill`、DREAM 原子性与快照预算对齐

1. **`propose_skill` 防护（`B3-P1-6`）**：
   - 拒绝与 `presets/assistant/skills/` 内置技能同名的 slug（防止 rank `260`/`300` 静默压过内置 `600`）；
   - `lintSkillProposal` 与 `applyFailureModePatch` 增补字节/字符上限（`body <= 8000`、`failureMode <= 600`、`description <= 300`、`title <= 80`）；
   - `patch` 模式同步 lint `title` / `description` / `failureMode`；
   - 纳入 `callerSeat.preset`（`external` / `sealed`）固有污点，拒绝跨档提议与非法 `scope`/`targetSeatId`（不再静默回落自身）。
2. **DREAM 原子状态机（`B3-P1-7`、`B3-P2-3`、`B3-P2-5`）**：
   - `finishRunFailed` + `scheduleFollowUpIfPending` 收进 `brain:all`，`manual` 触发跳过 60s 闲置防抖立即执行；
   - `publishStagingPlan` 写前全检全部目标账本可读性（`growth-proposals.json` 损坏 fail-closed），严格按 `assertLeaseAndActive` → `saveDreamRun(doneRun)` → `saveDreamState` → **最后** `deleteDreamStaging` 顺序收尾；
   - `autoClean` 后仅替换被清理文件正文重算指纹，不吞并发人工编辑；
   - 补齐 staging 恢复路径的 `state.json` 损坏守卫、`markRunErrorSafe` 进锁删 staging、`pruneDreamRetention` 清理无 staging 的 `'interrupted'` 运行、`rebuildDreamStateFromDisk` 不把 `'interrupted'` 绑回 `activeRunId`、`isDreamLease` 校验 `expiresAt` 为有限时间戳；
   - 单条驳回/撤回 DREAM 成长提案补 `addDreamSuppression`；`dismissRunProposals` 账本损坏 fail-closed 且先存提案再写抑制；
   - `extractSessionCorrections` 缺失 `source.kind` fail-closed 并判 `cabinet-external`；`sleepInputSkills`/`gatherReadOnlyInputs` 对任意 scope 均排除限 `cabinet-sealed` 技能；`handlePinMemory` 写入 `sourceKind: 'pin'`。
3. **`growth-telemetry.json` 有界化与批写（`B3-P2-4`）**：`skills`/`knowledge`/`memories` 计数器设 LRU 上限 `256` 条、键长上限 `160` 字符；`kb_search` 多命中合并为单次落盘。
4. **`buildFrozenPromptSnapshot` 与 DREAM 预算对齐（`B3-P1-9` · 分叉点 F3）**：见下方拍板表。

## 五、已拍板分叉点（2026-12-30）

| 分叉点 | 最终拍板 | 被否备选 |
|---|---|---|
| **F3 · 快照预算与 DREAM 75% 阈值对齐** | **A：扩至 `maxChars = 18_000` 并前置预留 `USER.md`/`shared/MEMORY.md`**（确保 `2,500`/`3,000` 字符预算永不被静默截断，与 `computeMemoryPromptBudget` 100% 数学一致） | B：保持 `14_000` 总上限，压缩 `soulSection`（`3,500 → 2,500`）与 `seatSection`（`3,000 → 2,000`）腾出固定槽位 |

## 六、实施与对抗审查补遗（Wave 3 落地记录）

> 落地范围：T5 安全 P1（`.cabinet-dispatches` 迁出、`excludedRoots`/他席机密目录围栏、canonical/系统根、`session_recall` 密级与 LRU 水位线、SSRF 文档边界、P2 纵深）、T7 `ingest_knowledge` 溯源污点与 pending 队列、T8 记忆/冲突/撤销/规则、T9 `propose_skill`/DREAM 原子/遥测有界、F3 `18_000` 冻结快照预算。

### 6.1 已落地实现（摘要）

- **T5**：`spillOversizedDispatchReply` 迁至 `<dataDir>/shared/{confidential/dispatches, dispatches/untrusted, dispatches}/<safeId>.md`（机密 > 外源 > 干净），返回 canonical 绝对指针；`guard.ts` 将三仓纳入宿主只读/外源拒读，`taint` 将 untrusted 溢写根纳入 `isUntrustedReadTarget`；`dispatch-settlement` 传 dataDir 并更新测试。
- **T5 围栏**：`guard.ts` 对 `isSubtreeTool`（grep/glob/verify/本地 MCP）覆盖 `excludedRoots`、他席机密 `authorizedDirs`/挂载根直接拒；`resolveSeatKnowledge*` 将他席机密 `authorizedDirs` 纳入密级地板与排他根；`isForbiddenAuthorizedDir` 对候选与 `userHome/dshHome/dataDir` 统一 canonicalize、并保留 reserved system roots 检查；`session_recall` 对非机密席位过滤 sealed/机密席位/污点/非 cabinet 预设/无主会话，`protectedSessionIds` 扩入 retired/30 天内可重开归档事项/活跃 primary-topic；taint sidecar `maxPersistedSessions=2000` + `evictedBeforeIso` 水位线（缺时间戳的旧调用保持状态语义）；`docs/contracts/security.md` 与 `_backlog/triggers.md` 记录只读上游 HttpFetchProvider DNS TOCTOU 边界与 `sync-dsh` 触发器；P2 包 `.credentials*` 段、`<dshHome>/{skills,profiles,packs}`、`findSymlinkBelowRoot` 原始段扫描、`read_mcp_resource` https 硬拒、`applyMatterContextAndOriginTaint`、casefold、`ensurePromptGuard` 组级检查。
- **T7**：`ingestKnowledgeFile` 对 deliverable 读 `readHostDeliverableProvenance`（creator+contributor）：sealed/confidential 席 → `provenanceConfidential` → `sourceMayCarryConfidential` 持久化为 `confidentialContext`；external 席 → `provenanceUntrusted` → `effectiveTrust=external-untrusted` 且 `untrustedContext=true`；`shouldApplyNow` 在 `principalInitiated !== true` 且 `taint.untrustedInput || authoriallyUntrusted || provenanceUntrusted || effectiveTrust==='external-untrusted'` 任一为真时强制 `pending`（不落盘/不归档旧版）。新回归 `tests/host/ingest-provenance-pending.spec.ts`（sealed verifier 贡献者 & external 作者）并更新旧自动 applied 期望。
- **T8**：UI memory-item edit 保留 `untrustedContext`/`confidentialContext`，undo 后重读 conflicts；`conflicts.json` 增 `confidential?`，`remember_preference`/`handleMemoryProposal` 传递，`handleConflict` 缺 `confirmConfidential` 返 409；`consolidate`：delete 与 rewrite 同冻结为冲突、`findConflictingLine`/contradicts 用初始快照、untrusted 伪造 contradicts 入 pendingDrafts、`BrainConsolidator` 走 `MemoryWriteFacade`；`resolveHunkStart` 纯删除 BOF/EOF 锚点唯一匹配/已复原 noop/失配升级 409；skill/prune 记 `appliedContentSha256`/`expectedSha256` 漂移拒 409；`recoverOnBootInternal` 补扫 committed 但 proposal/conflict 仍 pending 的日志；rule confirm/revert 经 facade + `findConflictingLine` + cap/snapshot；跨席 alignment 外源声明 `untrustedContext:true`。
- **T9**：`propose_skill` 拒与内置技能同名 slug、校验长度上限（body 8000/description 300/title 80/failureMode 600）含 patch 模式、按 caller preset 固有污点拒跨档与非法 scope/targetSeatId；DREAM：`finishRunFailed`/follow-up 调度进 `brain:all`、manual 跳 60s 防抖、staging 损坏守卫、`publishStagingPlan` 预检全部账本并按 `lease → saveDreamRun → saveDreamState → deleteDreamStaging` 收尾、autoClean 仅替换被清理正文重算指纹、`dismissRunProposals` fail-closed 且先提案后抑制、单条驳回/撤回加 suppression、sleep input 排除 sealed 技能、`extractSessionCorrections` 缺失 source.kind fail-closed、`handlePinMemory` 写 `sourceKind:'pin'`、`isDreamLease` 有限 expiresAt、rebuild 只绑 running、prune 含无 staging interrupted；telemetry LRU 256/键 160 与 `kb_search` 批量落盘。
- **F3=A**：`buildFrozenPromptSnapshot` 默认 `maxChars=18_000`，`pack.ts` `FROZEN_SNAPSHOT_DEFAULT_BUDGET=18_000`；`budgetLeft >= 5_500` 时**先预留** `USER.md` 2,500 与 `shared/MEMORY.md` 3,000（SOUL/seat 在之后；tiny 显式预算沿用 SOUL-first 以保 BUG-349）；新增 `tests/core/brain-and-verify.spec.ts` F3 回归（USER/SHARED tail marker 不截断）；`tests/host/prompt-and-schema-snapshot.spec.ts` `maxBrainChars: 18_000`，Rung-5 金标因 `propose_skill` description 更新已刷新；`checks/eval/suite.yaml` `prompt_sha` 更新为 `5866f38b…`。

### 6.2 诚实未竟 / 边界

- T5：`evictedBeforeIso` 对无会话创建时间的旧旁路调用只能保持原状态语义（无法判定水位线）；`ensurePromptGuard` 组级 disableNativeTools 无独立新测；`checks/eval/cases/cluster_lobby_matter_handoff.yaml` 仍残留旧 `.cabinet-dispatches/` 注释/ignored_prefixes（无害）。
- T7：provenance 仅取 deliverable 目录顶层 `deliverables/<slug>` 键（嵌套子目录键查不到时的行为等同于“无归属”，不会额外 pending —— 这是已记录的落地取况；而**存在但损坏/不可读的 provenance 账本**已改为 fail-closed：同时视作 confidential+untrusted、强制 pending，并新增回归）。`principalInitiated === true` 仍可无视 untrusted 风险自动 applied（原 HTTP 人控语义保留）。
- T8：旧版无 `appliedContentSha256` 的 skill/prune 提案保持旧无漂移检测行为（向后兼容）；DREAM auto-clean 部分指纹重算、manual 防抖跳过、sealed skill 排除、`handlePinMemory sourceKind` 等实现未逐一独立断言（仅有间接覆盖）。
- T9：DREAM 无 staging 的 interrupted 运行进入 terminal retention（保留最近 20）而非立即删除。

### 6.3 两路 fresh-context 对抗审查与修复（2026-12-30）

- **审查**：`wave3-review-t5` 与 `wave3-review-t789` 各跑 4 枪（同厂 deepseek-v4.1-flash fresh context；非跨厂），初判均 FAIL。
- **已修复的 P1/P2**：
  - T5-P1：`guard.ts` 的 excludedRoots/他席机密目录围栏原先是单向的（只拒祖先目标），导致 `authorizedDirs` 覆盖父目录时对 `secret/board.md` 的 `read`/`grep` 绕过 → 改为 `inside(root, canonical) || inside(canonical, root)` 双向覆盖，并补 descendant read/grep 红→绿断言（`wave3-security-hardening.spec.ts`）。
  - T8.1-P1：接受冲突后（无 `MemoryProposalRecord` 的 applied 行）再做 memory-item `edit` 时 taint 丢失 → `brain-routes.ts` 回退查询 `status === 'accept_proposed'` 的同文件冲突（proposed/existing claim 归一化比对），继承 `untrusted`/`confidential`；补回归（接受冲突 → edit → 新 proposal.confidentialContext=true）。
  - T7-P2：损坏的 `deliverable-provenance.json` 原先 `readHostDeliverableProvenance` fail-open 返回 undefined → 新 `isDeliverableProvenanceLedgerUnreadable()`，损坏时把 deliverable 视作双风险强制 pending（并补 corrupt-ledger 回归）；`supersededRelPath` 改为只取 `ingestFileIntoKnowledgeDir` 实际返回的 `res.supersededRelPath`（dedupe 不再假报归档）。
  - T8.3-P2：同一 batch 内同标题 append 被 initial-snapshot 规则误放过 → append 冲突同时对照 `initialText ?? working`（仍阻断 `[delete, append]`，恢复 batch 内 append 仲裁）。
  - T8.4-P2：纯删除 hunk 在 clampedExpected 恰逢重复 anchor 对时绕过唯一搜索 → `insertedLines.length === 0` 时不再走 clamped 快速路径，统一唯一 anchor 搜索/歧义升级 needs_attention。
  - F3-P2：`budgetLeft >= 5_500` 未计 header 长度且极大 fixed header 会挤占 → 以精确 `CORE_MEMORY_RESERVE`（两个 header + 2,500 + 3,000 + 分隔）判定，并在 fixed header 过长时先 clamp header 以保住 USER/shared 全量预算。
- **未修/保留**（明确不声称已解决）：T7.4 pending→confirm 可读性/源哈希漂移重检、失败回滚 index.yaml、`buildIngestKnowledgeTool` `collectionId`/`sourceCoordinate`、HTTP `ingest-deliverable` 的 `targetSeatId` 仍未实现；provenance 顶层键假设与 512 条 eviction 遗忘历史归属未改；`evictedBeforeIso` 对无 createdAt 的直接 taint 调用只能保持状态语义；`verify-deliverable-tool.ts` 自带 guard ctx 未接 `otherSeatSensitiveRoots`（当前只读，潜在）；`notes/implemented/..`、`probes/diagnose/nightly-invariants.ts`、eval 用例 YAML 仍残留旧 `.cabinet-dispatches` 文案（无运行时影响；改 eval cases 会牵动 dataset_sha，本波未动）。
- **验证**：见 issue 切片台账；最终以实际跑的 `pnpm check` / `pnpm verify:fast` 为准。
