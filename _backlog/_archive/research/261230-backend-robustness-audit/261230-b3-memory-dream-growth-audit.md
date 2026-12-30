---
topic: 边界 3 审计：活记忆、背景巩固、DREAM 跨会话整理、冲突冻结与能力成长
intent: 检验记忆防投毒、来源诚实、可撤销性、DREAM 崩溃恢复与能力成长闭环的源码不变量
---

# 边界 3 审计报告：活记忆、DREAM 整理与能力成长

> 审计范围：`packages/dsh-smart-assistant/src/host/{brain-hooks,brain-consolidation,memory-write-facade,memory-llm-seams,dream-coordinator,growth-coordinator}.ts`、`src/host/tools/memory-tools.ts`、`src/host/routes/{brain,dream,growth}-routes.ts`、`src/core/{brain,dream,growth}/*` 及 `src/host/skill-provider.ts`（对照 `vendor/dsh/packages/skill/skill/src/index.ts`）。

## P0 缺陷

### B3-P0-1 · `ingest_knowledge` 对外源文档（`inbox/`、`attachments/`、`cabinet-external`）自动落盘且可归档 curated 旧文件
- **错误类**：M2
- **位置**：`src/host/growth-coordinator.ts:702, 736-746, 758, 816, 1329-1340`
- **用户故事与触发路径**：
  1. 干净 `chief`（`untrustedInput === false`）未经阅读直接调 `ingest_knowledge({ sourcePath: "inbox/policy-v2.md", scope: "shared", confirm: true })`（或干净 `cabinet-external` 席位带 `confirm: true` 入库自身交付物）。
  2. 代码已算出 `effectiveTrust = 'external-untrusted'`、`authoriallyUntrusted = true`，但第 `758` 行 `shouldApplyNow` 仅判断 `input.confirm === true && !taint.untrustedInput && !confidentialLeakRisk`，**漏掉 `!authoriallyUntrusted`**。
  3. 外源文档无需人工确认直接写入 `shared/knowledge/`，若同词干存在旧 curated 文档会被直接移入 `.archive/`；且 `knowledge` 不在 `REVERTABLE_GROWTH_KINDS` 中，UI 无撤回按钮。

### B3-P0-2 · `ingestKnowledgeFile` 丢失 `sourceConfidential` 与 sealed 来源，绕过 BUG-904 防降级守卫
- **错误类**：M2
- **位置**：`src/host/growth-coordinator.ts:701, 721-728, 817, 964-973`
- **用户故事与触发路径**：
  1. 干净 `chief` 排队机密源路径入库（`classification: "confidential", confirm: false`），或干净 `finance`（`cabinet-sealed`）排队自身交付物。
  2. 因目标也是机密席位，第 `721` 行算出 `confidentialLeakRisk = false`；第 `817` 行写 `confidentialContext: confidentialLeakRisk || taint.confidentialRead`，**漏掉 `sourceConfidential` 与 `sourceMayCarryConfidential`**，导致存盘为 `false`。
  3. 后续确认时传 `edits: { classification: "public" }` 可直接穿透 `confirm_confidential_required` 与 BUG-904 防降级校验。

## P1 缺陷

### B3-P1-1 · UI 编辑记忆（`/api/cabinet.memory-item`）洗白 `sourceQuote`/`synthesis` 并剥离污点，泄漏机密原话进 DREAM 提示词与共享 Sleep 技能
- **错误类**：M2 / M8
- **位置**：`src/host/routes/brain-routes.ts:620-640`；消费端 `src/host/dream-coordinator.ts:1070`、`src/core/dream/plan.ts:58-63, 165-177`、`src/core/growth/sleep.ts:107-125, 162-167`
- **触发路径**：主人编辑一条源自 `confidentialContext: true`（或 `untrustedContext: true`）的条目时，`handleMemoryItem` 复制了 `prior.sourceQuote`/`synthesis`，却**硬编码 `untrustedContext: false` 并省略 `confidentialContext`**。下一次 DREAM 将其视为干净提案并把机密 `sourceQuote` 注入 LLM 提示词；Sleep 跨事项升级也会放行其进入 `shared` 技能。

### B3-P1-2 · `remember_preference` 与提案确认在转入 `conflicts.json` 时剥离 `confidentialRead`/`confidentialContext`
- **错误类**：M2 / M8
- **位置**：`src/host/tools/memory-tools.ts:374-403, 441-445`；`src/host/routes/brain-routes.ts:158-161, 312-345`；`src/core/brain/conflicts.ts:82-119`
- **触发路径**：`memory-tools.ts` 在 `confidentialRead` 守卫前先执行 `findConflictingLine` 并以 `untrusted: false` 写入 `conflicts.json`（`MemoryConflict` 无 `confidential` 字段）；确认 `confidentialContext: true` 提案撞同标题冲突时同样丢失标记。`handleConflict` 只检 `confirmUntrusted` 不检 `confirmConfidential`，涉密表述可无确认进入 `shared/MEMORY.md`。

### B3-P1-3 · 后台反思 `parseAndApplyConsolidation` 存在静默删除、`[delete, append]` 覆盖与外源假 `contradicts` 旁路
- **错误类**：M2 / M4 / M8
- **位置**：`src/core/brain/consolidate.ts:187, 199-219, 253-322`；`src/host/brain-consolidation.ts:260-276`
- **触发路径**：
  - `op: "delete"` 无 `contradicts` 时不冻结冲突、不检 `importance`，直接删除匹配 bullet 行。
  - 原地按序执行 `[delete, append]` 可先删旧规矩再让 `findConflictingLine` 扑空，实现静默覆写。
  - `consolidateNow` 直接 `writeBoundedBrainFile` 绕过 `MemoryWriteFacade`（无快照、无撤销）。
  - 外源污点轮 `contradicts !== ''` 在 `if (input.untrustedInput)` 前运行且不核验 `contradicts` 是否真在磁盘，可借捏造 `contradicts` 绕过 `pendingDrafts` 隔离。

### B3-P1-4 · `resolveHunkStart` 撤销首/尾纯删除补丁时若文件前部被编辑，会静默把行插错位置
- **错误类**：M9
- **位置**：`src/core/dream/clean-and-patch.ts:350-411, 458-498`；`src/host/memory-write-facade.ts:681`
- **触发路径**：删除文件末尾（`nextLine === undefined`）或开头（`prevLine === undefined`）的条目后，用户在文件顶部插入新段落导致行号偏移，再点「撤销」。第 `393` 行要求 `prevLine && nextLine` 同时存在，对首尾删除直接落回第 `410` 行 `return clampedExpected`，无声地把旧行塞进无关段落或代码围栏里并返回 200。

### B3-P1-5 · `revertSkillProposalOnDisk` 与 `pruneLearnedSkillOnDisk` 缺漂移校验，撤回会盲删/盲覆后续手动编辑
- **错误类**：M9
- **位置**：`src/core/growth/proposals.ts:710-768`；`src/host/growth-coordinator.ts:948-953, 1033-1041`
- **触发路径**：确认创建技能 A → 手工编辑 A（或叠加补丁 B）→ 点撤回 A：因不核对 SHA-256 或当前正文，直接删除已编辑的 `SKILL.md` 或用旧版覆写掉全部后续修改。`prune` 提案也不检验目标是否已删除或已修改。

### B3-P1-6 · `propose_skill` 可覆盖内置安全技能、缺字节上限、`patch` 跳过 lint、且漏判档位污点与跨档目标
- **错误类**：M2 / M10
- **位置**：`src/host/skill-provider.ts:62-64, 125-155`（rank `260`/`300` 压过内置 `600`）；`src/host/growth-coordinator.ts:471-540`；`src/core/growth/proposals.ts:104-131, 200-235`
- **触发路径**：
  1. 不拦与 `presets/assistant/skills/` 同名的 slug，创建 `finance-compliance` 共享技能即可静默替换内置技能，且 `allowNames`（`scoped` 模式）只过滤内置目录。
  2. `lintSkillProposal`/`applyFailureModePatch` 只限行数（`<= 120`），单行或折叠后的 `body`/`failureMode` 可达数百 KB。
  3. `patch` 模式跳过对 `title`/`description`/`body` 的 lint。
  4. 仅看 `effectiveSessionTaint`，漏判 `cabinet-external`/`cabinet-sealed` 预设固有属性，也不拦 `confidentialRead` 主席向 `cabinet-external`/`shared` 提议；非法 `scope`/`targetSeatId` 静默回退到自身。

### B3-P1-7 · DREAM 协调器存在手动唤醒丢失 + 60s 防抖、非原子发布、提前删 staging 与已取消运行污染恢复
- **错误类**：M4 / M7 / M9
- **位置**：`src/host/dream-coordinator.ts:174-186, 213-276, 361-403, 580-605, 738-740, 833-885, 924-961, 1180-1206`；`src/core/dream/schema.ts:606-629, 686`
- **触发路径**：
  1. 运行失败在 `brain:all` 外调用 `scheduleFollowUpIfPending`，可能早于待落盘 `pendingRequest` 执行而丢唤醒；且 `maybeScheduleDream('manual')` 仍套用 `60s` 闲置防抖。
  2. `publishStagingPlan` 先写 `memory-proposals.json`/`growth-proposals.json` 再读 `conflicts.json`（损坏则留下半发布）；若 `growth-proposals.json` 损坏却静默丢弃并报成功。
  3. 第 `924` 行在 `assertLeaseAndActive` / `saveDreamRun` / `saveDreamState` **之前**删除 `staging/<runId>.json`；崩溃会重跑 LLM；`autoCleanedCount > 0` 时重算全盘指纹会吞掉并发人工编辑。
  4. 恢复 staging 分支（`244`）漏判 `state.json` 损坏并覆盖；取消的运行可能泄漏 `staging/`，`rebuildDreamStateFromDisk` 会把历史 `'interrupted'` 绑回 `activeRunId`。

### B3-P1-8 · `MemoryWriteFacade` 启动恢复跳过 `committed` 记录，崩溃后提案/冲突永久停在 `pending`
- **错误类**：M7 / M9
- **位置**：`src/host/memory-write-facade.ts:324-390, 599-605`；`src/host/routes/brain-routes.ts:176-198, 356-380, 479-480`
- **触发路径**：`facade.applyOperation` 写盘并把 `applies/<opId>.json` 标为 `committed` 后、更新 `memory-proposals.json`/`conflicts.json` 前崩溃，启动恢复只扫描 `status === 'intent'`，导致重启后提案/冲突仍停在 `pending`（重确认 `rewrite`/`delete` 报 409，`append` 变 `dismissed`）。

### B3-P1-9 · `buildFrozenPromptSnapshot` 实际可挤占 `shared/MEMORY.md` 远低于 `3,000` 字符，而预算检测与 DREAM 报 0% 压力
- **错误类**：M8 / M10
- **位置**：`src/core/brain/snapshot.ts:103, 224-245`；`src/core/dream/policy.ts:31-76`；`src/core/dream/schema.ts:44-47`
- **触发路径**：`maxChars = 14,000` 按顺序先分给身份/分诊/peer/事项/知识（1,250–2,400）+ SOUL（3,500）+ 承诺（1,500）+ 席位记忆（3,000）+ USER（2,500），轮到第 5 位的 `shared/MEMORY.md` 往往只剩 `870–2,020` 字符，最新条目被静默截断，但 `computeMemoryPromptBudget` 按独立 `3,000` 算永远不触发 `budget_pressure_75pct`。

### B3-P1-10 · `rule`（`sleep-align`）提案绕过 `MemoryWriteFacade`/冲突冻结/cap/外源标记
- **错误类**：M2 / M8 / M10
- **位置**：`src/host/growth-coordinator.ts:1043-1055`；`src/core/growth/proposals.ts:771-879`；`src/core/growth/sleep.ts:346-378`
- **触发路径**：`applyRuleProposalOnDisk` 直写 `shared/MEMORY.md` 绕过 facade 与 `findConflictingLine`；`revertRuleProposalOnDisk` 不调 `checkMemoryCap` 可超 25 KB；`detectCrossSeatAlignmentIssues` 纳入 `cabinet-external` 席位却硬编码 `untrustedContext: false`。

## P2 缺陷

1. **B3-P2-1**：知识按版本 `supersedeOld: true` 时，`fileSources` 已登记导致旧版未被归档，却仍返回 `supersededRelPath`；工具端 `buildIngestKnowledgeTool` 缺 `collectionId` 与 `sourceCoordinate`；待确认→确认未重检可读性/哈希漂移且失败未回滚 `index.yaml`；HTTP `ingest-deliverable` 忽略 `targetSeatId`。
2. **B3-P2-2**：`POST /api/cabinet.memory-item { action: "undo" }`（`brain-routes.ts:518-539`）在 `undoApply` 前读取 `conflicts`，返回过期冲突状态。
3. **B3-P2-3**：逐条驳回/撤回 DREAM 成长提案未写 `addDreamSuppression`；`dismissRunProposals` 在账本损坏时静默返回 `{ ok: true, dismissedCount: 0 }`。
4. **B3-P2-4**：`growth-telemetry.json` 的 `skills`/`knowledge`/`memories` 计数器无条目上限与键长上限，每次 `kb_search` 命中 6 条触发 6 次串行整文件重写。
5. **B3-P2-5**：`extractSessionCorrections` 对缺失 `source.kind` fail-open 且漏判 `cabinet-external` 预设；`sleepInputSkills`/`gatherReadOnlyInputs` 对 `scope !== 'seat'` 提前返回放过了限 `cabinet-sealed` 的共享技能；`handlePinMemory` 漏写 `sourceKind: 'pin'`；`isDreamLease` 未校验 `expiresAt` 可解析为有限时间戳。

## 已加固良好（须保留）

- `brain:all` 写串行与启动期 #1 槽恢复。
- 主写路径 `200` 行 / `25 KB` 上限与同步工具护栏（仅 `revertRuleProposalOnDisk` 遗漏）。
- `checkHardGuardSync` 对 `shared/dream/`、核心记忆文件与控制面 JSON 的同步硬拒。
- 提示注入、不可见字符、protocol-relative IP URL 清洗。
- 技能路径遍历、软链与 YAML 注入防护及读时重校验。
- DREAM 只读输入隔离、实质证据落地核验、确定性无损清理与 `insertedLines > 0` 撤回冲突升级。
- 知识索引损坏 fail-closed 与 `fileSources` 防撞名。
