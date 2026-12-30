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
