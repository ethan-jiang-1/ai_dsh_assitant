# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-955，Next BUG ID = 956。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 28 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 38 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 5 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 2 |

说明：本批 73 张卡（`BUG-883`–`BUG-955`）来自 2026-12-23 Round-6 对抗审计（消化 RE-31 动态验证五重武器与 RE-51 Tests-as-Data/双投影/三域保护/元验证，全仓 5 分队 + 主会话直读与 Node 24 实跑探针）：8 P0 + 65 P1 + 0 P2（只报不修，停 `排查中`）。Round-5 的 35 张（`BUG-848`–`BUG-882`）、Round-4 的 74 张（`BUG-774`–`BUG-847`）、Round-3 的 33 张（`BUG-741`–`BUG-773`）、Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-883](BUG-883-growth-skill-yaml-frontmatter-injection.md) | P0 | contract | 排查中 | composeSkillMarkdown 未校验 seats/tiers 换行，HTTP save-skill 可注入任意 YAML frontmatter |
| [BUG-884](BUG-884-growth-prune-symlink-and-arbitrary-advisor-delete.md) | P0 | contract | 排查中 | growth/proposals.ts resolveContainedPath 零软链校验且 pruneLearnedSkillOnDisk 可删除 advisors/<id>/MEMORY.md |
| [BUG-885](BUG-885-growth-lint-cf-and-scheme-bypass.md) | P0 | contract | 排查中 | growth/proposals.ts 防注入与禁 URL 过滤被 \p{Cf} 隐形字符与无 :// 协议绕过 |
| [BUG-886](BUG-886-ingest-knowledge-case-variant-index-yaml-overwrite.md) | P0 | contract | 排查中 | ingestFileIntoKnowledgeDir 大小写敏感拦截 index.yaml，macOS/Windows 可入库 INDEX.YAML 成为安全元数据 |
| [BUG-887](BUG-887-kb-search-cross-seat-confidential-mount-leak.md) | P0 | contract | 排查中 | 跨席 kb_search 漏算他席机密挂载 excludedRoots，external 席可零污点读取 confidential 内容 |
| [BUG-888](BUG-888-seat-knowledge-downgrades-pack-or-sibling-mount.md) | P0 | contract | 排查中 | seat.knowledge 可将 pack.yaml 或兄弟 seat.knowledge 的 confidential/external-untrusted 挂载降级并丢弃 untrustedFiles |
| [BUG-889](BUG-889-matter-specialist-child-cross-tier-reuse.md) | P0 | audit | 排查中 | matter.specialistChildren[to] 未随降档/撤权/轮转失效，cabinet_ask 仍复用旧档位存活子代理（RES-REM） |
| [BUG-890](BUG-890-untrusted-wrapper-closing-tag-breakout.md) | P0 | contract | 排查中 | wrapUntrustedExternalContent 未中和闭合标签 </untrusted_external_data>，全链路外源隔离框可逃逸 |
| [BUG-891](BUG-891-kb-search-unframed-path-and-section-heading.md) | P1 | audit | 排查中 | kb_search 将不可信文档的 relativePath 与 sectionPath 置于 <untrusted_external_data> 隔离框之外 |
| [BUG-892](BUG-892-tool-policy-allows-disabling-untrusted-on-web-mcp.md) | P1 | contract | 排查中 | ToolPolicy clampToPhysicalCeiling 允许伴生插件/用户规则将浏览器/Web/MCP 设为 producesUntrusted: false |
| [BUG-893](BUG-893-mcp-unkeyed-relative-path-bypass.md) | P1 | contract | 排查中 | looksLikeLocalPath 漏检相对敏感路径，非键名参数 MCP 工具可绕过 5a/5a-2/5b/5c/5d 全部路径围栏 |
| [BUG-894](BUG-894-mcp-non-http-schemes-bypass-ssrf-and-confidential-gate.md) | P1 | contract | 排查中 | 非浏览器 MCP 遗漏 ws://、wss://、ftp:// 等协议，绕过 SSRF 与 confidentialRead 外联硬拒 |
| [BUG-895](BUG-895-forbidden-authorized-dir-allows-other-advisor-and-audit.md) | P1 | contract | 排查中 | isForbiddenAuthorizedDir 仅拒 covers(advisors) 而放行 advisors/<other> 与 audit/ 作为授权根或挂载根 |
| [BUG-896](BUG-896-taint-tracker-eviction-and-corrupt-fail-open.md) | P1 | contract | 排查中 | TaintTracker 200 条驱逐静默抹除活跃根会话污点，且 session-taint.json 损坏时 fail-open 返回空 Map |
| [BUG-897](BUG-897-ssrf-layer2-dns-error-fails-open.md) | P1 | audit | 排查中 | ifc-hooks.ts Layer 2 SSRF 在 dnsLookup 抛错时静默 continue fail-open |
| [BUG-898](BUG-898-recursive-search-misses-untrusted-reverse-containment.md) | P1 | audit | 排查中 | ifc-hooks.ts 递归 grep/glob 仅对 confidential 根做反向包含污点，遗漏 untrusted 知识集合 |
| [BUG-899](BUG-899-turn-write-budget-parallel-bypass.md) | P1 | audit | 排查中 | TurnWriteBudget 缺失在途预留，单步并发 10 个 write/edit 可整体绕过 hardLimit 与审批 |
| [BUG-900](BUG-900-session-ref-and-verify-taint-upward-gap.md) | P1 | audit | 排查中 | sessionReferenceResolver.prepare 漏向上传播污点，且 read_document 漏 expandTildePath / verify_deliverable 漏检自身目标污点 |
| [BUG-901](BUG-901-headless-guard-accepts-disabled-system-prompt.md) | P1 | audit | 排查中 | headless-guard.ts 接受 disabled: true 的 system-prompt 行作为人设替换证据 |
| [BUG-902](BUG-902-apply-patch-path-not-trimmed-and-run-code-unsafe-case.md) | P1 | contract | 排查中 | scanApplyPatchPaths 未 trim 路径前导空白，且 guard.ts 仅按大小写敏感拦截 run_code_unsafe |
| [BUG-903](BUG-903-pin-memory-omits-confidential-context.md) | P1 | audit | 排查中 | handlePinMemory 遗漏 confidentialContext，机密会话内容被喂给外部 DREAM LLM 并放行入共享记忆 |
| [BUG-904](BUG-904-resolve-proposal-allows-confidential-into-shared-kb.md) | P1 | audit | 排查中 | resolveProposal 允许将 confidentialContext: true 知识提案确认进 shared 非机密知识库 |
| [BUG-905](BUG-905-ingest-inbox-missing-containment-and-mutex.md) | P1 | audit | 排查中 | handleGrowth ingest-inbox 缺失 canonical inboxRoot 围栏与 inboxDispatchInFlight 互斥锁 |
| [BUG-906](BUG-906-dispatch-circuit-broken-settlements-stranded.md) | P1 | audit | 排查中 | 熔断滞留的 pendingSettlements 永不刷新（onHumanMessage 未调用 flushSettlements） |
| [BUG-907](BUG-907-host-ledgers-corrupt-fail-open-overwrite.md) | P1 | audit | 排查中 | 多宿主账本（conflicts/memory-proposals/routines/matters）损坏时按 [] 覆盖活文件 |
| [BUG-908](BUG-908-noop-applied-proposal-revert-deletes-standing-memory.md) | P1 | audit | 排查中 | 重复确认/remember_preference noop 仍标 applied 且无 applyRecord，revert 误删既有常驻记忆 |
| [BUG-909](BUG-909-deliverable-receipt-stamped-on-other-bundle-file.md) | P1 | audit | 排查中 | handleDeliverable 把 README.md 的 host-recomputed 收据错盖到同包内未核验的其他文件 |
| [BUG-910](BUG-910-delete-routine-sync-race-orphan-schedule.md) | P1 | audit | 排查中 | deleteRoutine 未与 runSyncRoutineSchedules 串行化，竞态留下永不消失的孤儿原生 ctx.schedule 任务 |
| [BUG-911](BUG-911-legacy-async-dispatch-followup-throw-sticks-active.md) | P1 | audit | 排查中 | 旧版根会话异步 cabinet_ask 在 followup() 同步抛错时无回滚，派单永久卡死 queued/running |
| [BUG-912](BUG-912-dream-coordinator-truncated-apply-history-window.md) | P1 | audit | 排查中 | DreamCoordinator 仍以 listRecentApplies(100/200) 截断历史，导致旧 needs_attention 消失与 revertRunApplies 假成功 |
| [BUG-913](BUG-913-matter-answer-pending-post-await-archived-race.md) | P1 | audit | 排查中 | MatterCoordinator.answerMatterPendingItems 在 await resolveAgent 后未复检 status === archived |
| [BUG-914](BUG-914-citation-resolve-vs-check-parsegap.md) | P1 | contract | 排查中 | resolveCitationWorkspacePath 与 checkCitations 存在 ParseGap，dir%20a 目录可掩护 dir a 文件绕过硬拒与污点 |
| [BUG-915](BUG-915-verification-trust-si-finance-suffix-spoof.md) | P1 | contract | 排查中 | extractDocumentNumbers 将 $5k/$5m/$5b/$5T/$5bn/$5mn/$5MM 误解析为 5，假数字获 host-recomputed |
| [BUG-916](BUG-916-verification-trust-paren-unit-and-note-marker.md) | P1 | contract | 排查中 | extractDocumentNumbers 将 (-500)万元 错判为 -500 且将 注(1)/附录(2) 改写为负数 |
| [BUG-917](BUG-917-verification-trust-ym-usdate-and-ratio-parse.md) | P1 | contract | 排查中 | extractDocumentNumbers 从 YYYY-MM 与 MM/DD/YYYY 漏出年份/数字，且将 1200/12 吞作日期 |
| [BUG-918](BUG-918-ooxml-extract-xml-elements-quadratic-dos.md) | P1 | contract | 排查中 | extractXmlElements 面对未闭合 OOXML 标签存在 O(N²) 同步正则 DoS |
| [BUG-919](BUG-919-pdf-non-zlib-0x78-stream-poisons-inflate-budget.md) | P1 | contract | 排查中 | PDF 中单个以 0x78 ("x") 开头的非 zlib 流毒死 InflateBudget，静默丢弃后续全部页面 |
| [BUG-920](BUG-920-ingest-target-corrupt-index-fails-open.md) | P1 | audit | 排查中 | resolveKnowledgeIngestTarget 在损坏 index.yaml 或全非法 collections[] 上 fail-open（与 catalog.ts 分歧） |
| [BUG-921](BUG-921-kb-index-unbounded-read-and-wal-unlink.md) | P1 | audit | 排查中 | CabinetKnowledgeIndex.syncFiles 与 freshness.ts 无界同步 readFileSync 致 OOM，且 SQLITE_BUSY 时删除活 WAL 库 |
| [BUG-922](BUG-922-citations-from-record-drops-links-tables-h4.md) | P1 | contract | 排查中 | citationsFromRecord 丢弃同条第 2 个起链接且忽略 Markdown 表格与 #### 证据子节 |
| [BUG-923](BUG-923-memo-gate-early-break-hides-bare-placeholders.md) | P1 | contract | 排查中 | checkDecisionMemo 同行首个占位匹配即 break，合规 TBD 回填掩盖同行裸 X% / TODO |
| [BUG-924](BUG-924-export-seat-leaks-confidential-seat-knowledge.md) | P1 | audit | 排查中 | exportSeatPackage 忽略 seat.yaml 中的 confidential 声明，整树泄漏席位本地机密知识库 |
| [BUG-925](BUG-925-import-seat-symlink-memory-overwrite-and-routines-wipe.md) | P1 | audit | 排查中 | importSeatPackage 零软链校验、静默覆写遗留 MEMORY/SOUL，且 unreadable/escaped routines 回落 [] 清空 |
| [BUG-926](BUG-926-routines-silent-strip-schedule-and-drop.md) | P1 | contract | 排查中 | loadRoutines/parseRoutineSpec 静默剥离非法 schedule（含 GMT/+08:00）并丢弃畸形元素（BUG-861 邻格） |
| [BUG-927](BUG-927-matters-load-silently-drops-malformed-records.md) | P1 | contract | 排查中 | loadMatters 静默跳过字段异常条目，下次 saveMatters 无隔离永久删除专事 |
| [BUG-928](BUG-928-growth-telemetry-corrupt-fail-open-wipe.md) | P1 | contract | 排查中 | growth/telemetry.ts 损坏或数组 JSON fail-open 为空库，任意写操作无隔离清空全部遥测与范例 |
| [BUG-929](BUG-929-dream-schema-corrupt-wipes-suppressions-journal-snapshots.md) | P1 | audit | 排查中 | dream/schema.ts 损坏/异常时静默清空 90 天屏蔽、审计 journal 与 apply 备份快照 |
| [BUG-930](BUG-930-dream-rebuild-state-advances-watermark-on-degraded.md) | P1 | audit | 排查中 | rebuildDreamStateFromDisk 用 degraded 轮次推进 lastSourceFingerprint（绕过 BUG-811） |
| [BUG-931](BUG-931-dream-lossless-clean-deletes-nested-bullets-and-misplaces-undo.md) | P1 | contract | 排查中 | computeDeterministicLosslessClean 静默删除不同父节点/章节或大小写不同的 bullet 且 Undo 错放文末 |
| [BUG-932](BUG-932-consolidate-delete-prose-bypass-and-append-no-conflict.md) | P1 | contract | 排查中 | parseAndApplyConsolidation 误删非 bullet 正文/标题（BUG-699 绕过）且 append 漏检冲突冻结 |
| [BUG-933](BUG-933-dream-validator-weak-evidence-and-ungrounded-contradicts.md) | P1 | audit | 排查中 | validateDreamModelOutput 放行 1 字符 evidence、未核验 contradicts 存在且纳入已拒绝提案 |
| [BUG-934](BUG-934-safe-boundary-fs-throws-enotdir-eacces.md) | P1 | audit | 排查中 | SafeBoundaryFs 在 ENOTDIR/EACCES 下直接抛未捕获异常，违背全类型化 ReadResult 契约 |
| [BUG-935](BUG-935-dream-tab-optional-growth-drops-risk-warning.md) | P1 | audit | 排查中 | dream-tab.tsx 可选成长提案丢失全部 untrusted/confidential 警示，单点即激活 |
| [BUG-936](BUG-936-ambient-dock-untrusted-memory-truncated-32-chars.md) | P1 | audit | 排查中 | ambient-dock.tsx 将外源不可信记忆提案截断至 32 字，双击即可不看全文写入 USER.md/MEMORY.md |
| [BUG-937](BUG-937-chat-growth-card-bypasses-risk-confirm-modal.md) | P1 | audit | 排查中 | 对话内联 GrowthProposalCard 对外源/涉密建议绕过 NRiskConfirm 必填泄露确认勾选框 |
| [BUG-938](BUG-938-memory-hub-empty-draft-sha-disables-409.md) | P1 | audit | 排查中 | memory-hub-panel.tsx 捕获 draftShas[key] = "" 永久禁用 409 file_modified 乐观并发校验 |
| [BUG-939](BUG-939-persona-editor-overwrites-saved-sha-on-disk-update.md) | P1 | audit | 排查中 | cabinet-panel.tsx 人设编辑器在磁盘已更新为 v2 时保留 v1 草稿却静默把 savedSha 改为 sha256(v2) |
| [BUG-940](BUG-940-memory-hub-open-raw-editor-discards-dirty-draft.md) | P1 | audit | 排查中 | openRawEditor 绕过脏草稿保护与 isReady 守卫，切换页签/打开原始文件静默丢弃编辑 |
| [BUG-941](BUG-941-dream-tab-conflict-queued-shows-false-success.md) | P1 | audit | 排查中 | dream-tab.tsx 忽略 conflictQueued: true 返回值，无写入却弹绿色「已采纳整理建议」 |
| [BUG-942](BUG-942-dream-tab-optional-actions-swallow-errors.md) | P1 | audit | 排查中 | dream-tab.tsx 4 个可选建议操作走 useBusyLock 无 catch，失败静默为 unhandled rejection |
| [BUG-943](BUG-943-reader-tab-keeps-stale-host-recomputed-on-error.md) | P1 | audit | 排查中 | reader-tab.tsx 重载/切文件失败时仍保留旧 host-recomputed 绿标、算术表与旧正文 |
| [BUG-944](BUG-944-reader-wide-view-hides-unverified-warning.md) | P1 | audit | 排查中 | SourceLinkedReader 宽屏/全屏模式在无 verification 元数据时隐藏「未经系统复算」警示 |
| [BUG-945](BUG-945-reader-guide-mark-golden-swallows-errors.md) | P1 | audit | 排查中 | 右栏交付指引「设为范例」静默吞掉全部写入错误（() => {}） |
| [BUG-946](BUG-946-dream-tab-batch-run-id-mismatch.md) | P1 | audit | 排查中 | dream-tab.tsx batchRunId 在仅有 optionalGrowth 时错指 lastRun.runId，批量忽略静默 0 命中却报成功 |
| [BUG-947](BUG-947-handoff-scan-skips-large-shipped-js-bundles.md) | P1 | toolchain | 排查中 | handoff-scan.ts 512 KB 上限静默跳过两个最大发布 JS 产物，发版凭据扫描假绿 |
| [BUG-948](BUG-948-e2e-world-runtime-e2e-symlink-bypass.md) | P1 | contract | 排查中 | assertIsolatedE2ePath 对 expected.root 执行 realpath 仍被 runtime/e2e 自身软链绕过（BUG-870 残留） |
| [BUG-949](BUG-949-stage-isolated-credentials-follows-symlink.md) | P1 | toolchain | 排查中 | stageIsolatedCredentials 写入 live .credentials.yaml 时跟随既有软链并修改目标权限为 0600 |
| [BUG-950](BUG-950-bootstrap-cleanup-legacy-path-traversal.md) | P1 | contract | 排查中 | bootstrap.mjs --cleanup-legacy 绕过 PROFILE_NAME 与目录包含校验，可穿越重写任意 cordis.patch.yml |
| [BUG-951](BUG-951-bootstrap-windows-shell-true-command-injection.md) | P1 | toolchain | 排查中 | bootstrap.mjs Windows 下 shell: true + 无效 "" 转义与未转义 command 导致命令注入 |
| [BUG-952](BUG-952-sweep-collect-open-paths-fails-open.md) | P1 | toolchain | 排查中 | sweep.ts collectOpenPaths 在 lsof 超缓冲/信号终止/status > 1 且空 stderr 时 fail-open 返回空列表 |
| [BUG-953](BUG-953-gate8-misses-headless-coding-rows.md) | P1 | gate | 排查中 | Gate 8（composition.ts）漏检 headless.patch.yml 的 tool-bash/tool-web/tool-workflow/tool-subagent-fork 等核心隔离行 |
| [BUG-954](BUG-954-env-sh-and-bootstrap-node-range-drift.md) | P1 | toolchain | 排查中 | tools/dev/env.sh 与 bootstrap.mjs 放行不满足 engines.node（^24.22.3 || >=26.13.1）的 Node 版本 |
| [BUG-955](BUG-955-gate4-tier-forbidden-plugin-slugs-incomplete.md) | P1 | gate | 排查中 | TIER_FORBIDDEN_PLUGIN_SLUGS 漏列 dsh-command-compact 与 dsh-tool-jobs/workflow/agent-team，Gate 4 拦不住回加 |

## 缺陷卡模板

```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
source: contract
---

# BUG-<编号>：<一句话标题>

> 严重级别：P2（…）｜发现：YYYY-MM-DD（证据来源）｜状态：排查中

## 抓法
怎么抓到的（`source` 说来源类别，见上方「来源分类」；`contract` 写实跑脚本/命令，`audit` 写对照的合同与源码）。

## 现象与现场证据
- 读过什么、跑过什么命令、看到什么输出（没跑过的不写）。

## 根因（读码确认 / 假设）
- 已确认证据或待验证假设；被证伪的假设保留在卡上，不擦掉。

## 复现
1. …

## 修复方案（候选，未选定）
- 方案 A：…（代价：…）
- 方案 B：…（代价：…）

## 修好定义
<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节。
     每轴给测试 id 或「不适用 + 理由」，不能只贴原复现或“回归覆盖”：
     ・值域：undefined / null / [] / "" / 未知枚举 / 错类型 / 解析失败 各自的结果
     ・表示：同一语义的别名 / 包装 / 大小写 / 全半角 / 编码 是否同判
     ・时序：失败 / 取消 / 撤销 / 重试 / 重启后的状态与副作用（预算、staging、锁、文件）
     ・相反证据：用 rg 找到的现有测试/合同句子；改旧断言须写合同依据与处置 -->
- 值域：…
- 表示：…
- 时序：…
- 相反证据：…
```

## frontmatter

- `status`：唯一权威阶段值；活跃值 `排查中` / `修复就绪` / `修复落地` / `等人拍板`，归档出口值 `已修` / `待修`（Gate 15 禁止带出口值或 `可关闭：是` 的卡滞留本目录）。
- `severity`：闭集 `P0` / `P1` / `P2`（Gate 15 机械校核，严禁自造 `P3` 等值）。
- `opened`：建卡日期（`YYYY-MM-DD`）。
- `source`：来源类别，闭集 `runtime` / `e2e` / `contract` / `audit` / `toolchain` / `gate`（见上方「来源分类」）；每张卡只记一个主要来源，`## 抓法` 写具体怎么抓到。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，不满足翻转守卫。
- **`## 修好定义` 的三轴 + 相反证据**：至少逐条回答上节四轴（值域、表示、时序、相反证据）——每轴给 `it()` id 或写「不适用 + 理由」，不能只贴原始复现；`rg` 命中的旧测试/合同逐条裁决（合同赢 / 有例外写清 / 改旧断言写依据）。
- **例外（severity 的消费方）**：P0，或修复触及 根 [`AGENTS.md`](../../AGENTS.md) 常设指令 / 入口链 / 门禁与验收合同 / [`docs/`](../../docs/AGENTS.md) 合同 / 包的公开行为 / 已记录决定（notes）→ 不自授权，翻 `等人拍板` 走本人，或并进问题卡。P1/P2 修复型自授权。
- **根因纪律**：「根因（假设）」到确认要有证据——一个 bundle、一段 git 历史、一次对照；被证伪的假设留在卡上，不擦掉。
- **审查**：`修复落地` 出口前在状态行记 `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`；机械检查不跳，`跳过` 不写成 verified，P0 不跳。
- **去向**：`修复落地` 出口前在状态行记 `去向：implemented | proposed | rejected | deferred | none`（默认 `none`，本地判据出处见 [Note 收件去向默认 none 与 owner 优先](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)；若排查实证证伪一类诱人绕行或平台假设，就地补充所属 owner Note 或按 [`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md) 吐出负知识并挂回活 `docs/`）；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
- **riding 依赖**：验证若随另一件工作走（如沿用某张卡的判据），在 `## 修好定义` 里点名那件工作，不写即兴句子。

## 状态怎么翻

frontmatter `status` 是当前阶段的唯一家；状态行镜像它（`状态：` 记号）并拥有历史。守卫到位才翻，翻的人与记录如下：

| From | 守卫 | To | 谁 |
|---|---|---|---|
| （开卡） | 分诊后——确认是缺陷、决定这次不修 | 排查中 | agent |
| 排查中 | 根因有证据确认 + 修复路径已选 + `## 修好定义` 已写；P1/P2 修复型 | 修复就绪 | agent（翻转即票即授权） |
| 排查中 | 同样就绪，但 P0 或触及上面例外清单 | 等人拍板 | agent（把通道问题写清楚） |
| 排查中 | 查明但决定不修/延后 | 待修（归档） | agent |
| 排查中 | 查明**不是缺陷**（症状为测量/环境假象等） | 待修（归档）——卡首行必须写明「查明为非缺陷」与证伪证据 | agent |
| 修复就绪 | 修复落进树 | 修复落地 | agent |
| 修复就绪 / 修复落地 | 根因或路径被证伪——验收失败或新证据 | 排查中（向后翻，撤回留在卡上） | agent |
| 修复落地 | `## 修好定义` 满足、证据已记、`审查：` 与 `去向` 已记 | 已修（归档） | agent |
| 任意活跃值 | 下一步是本人的选择 | 等人拍板 | agent（🔒 仅本人可判时） |
| 任意活跃值 | 本人叫停、无结论 | 待修（归档） | 仅本人 |
| 等人拍板 | 本人明确答复 | 回等待前状态，或出口 | 仅本人 |
| 已修 | 永不重开——回归/复发＝引用旧卡开新卡 | — | — |

**「查明为非缺陷」不是第三个终态**：出口越少越守得住，它记 `待修`，含义由卡首行那句话限定（首行必须写明「查明为非缺陷」与证伪证据）。

**沉默不翻转；出口值只在归档的那次改动里翻。** 共享翻转法在[入口 README](../README.md#卡的生命周期)。

修完就 `git mv` 到 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)，文件名不变，frontmatter 的 `status` 改成 `已修`，状态行补修复结论与 `审查：`（优先用 `pnpm backlog:close-bug -- BUG-NNN --date YYYY-MM-DD` 一次完成 frontmatter + 状态行 + 搬卡 + 两处索引；先确保卡已是 `修复落地` 且状态行已记 `审查：`/`去向：`）。查明了、还没修的，进 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md)，`status` 改 `待修`——挂起不是修好（该池永久豁免 GC）。入归档后的热窗、水位线防回退与 L2 还原规程见 [`../_archive/AGENTS.md`](../_archive/AGENTS.md)。卡与去向载体（note/trigger）同变更；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
