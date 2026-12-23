# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-1013，Next BUG ID = 1014。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 21 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 28 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 2 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 7 |

说明：本批 58 张卡（`BUG-956`–`BUG-1013`，已顺利跨入四位编号）来自 2026-12-23 Round-7 对抗审计（消化 RE-31 动态验证五重武器与 RE-51 Tests-as-Data/双投影/Runner 元验证，覆盖 Round-6 未触及巨石文件、跨层 ParseGap、代数往返与元门禁自审；6 支只读实证分队）：4 P0 + 54 P1 + 0 P2（只报不修，停 `排查中`）。Round-6 的 73 张（`BUG-883`–`BUG-955`）、Round-5 的 35 张（`BUG-848`–`BUG-882`）、Round-4 的 74 张（`BUG-774`–`BUG-847`）、Round-3 的 33 张（`BUG-741`–`BUG-773`）、Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-956](BUG-956-mem-proposal-confidential-gate-bypass.md) | P0 | contract | 排查中 | `MemoryProposalRecord` 确认路径全端缺失 `confidentialContext` 二次确认门禁，可跨档泄漏至外联席 |
| [BUG-957](BUG-957-kb-index-dropped-sibling-leaks-confidential.md) | P0 | contract | 排查中 | `index.yaml` `collections[]` 丢弃非法兄弟项后丢失 `excludedRoots`，机密子目录以 `public` 泄漏给外联席 |
| [BUG-958](BUG-958-export-nested-confidential-kb-leak.md) | P0 | contract | 排查中 | `exportSeatPackage` 泄漏嵌套 `confidential` 子知识集合（并在软链 `dataDir` 下静默丢文件） |
| [BUG-959](BUG-959-nightly-invariants-tool-result-parse-gap.md) | P0 | audit | 排查中 | `nightly-invariants` 的 `checkTraceInvariants` 对真实 DSH v4 `tool/result` 结构 100% 失明且 `approvalCredits` 不绑定调用 |
| [BUG-960](BUG-960-protocol-relative-and-bare-ftp-ssrf-confidential-bypass.md) | P1 | contract | 排查中 | 协议相对 IPv4-mapped/十进制/十六进制/`localhost.` URL 与裸 `ftp:`/`ftps:`/`sftp:` 绕过 SSRF 与 `confidentialRead` 门控 |
| [BUG-961](BUG-961-ssrf-layer2-invisible-proto-rel-and-double-dot-no-proxy-bypass.md) | P1 | contract | 排查中 | `//host` 前置隐形字符静默跳过 SSRF Layer 2 DNS 检查，双尾点 `example..` 绕过 `NO_PROXY` 匹配 |
| [BUG-962](BUG-962-mcp-unkeyed-relative-control-plane-bypass.md) | P1 | contract | 排查中 | `looksLikeLocalPath` 漏认 `shared/verification-receipts.json`、`memory-proposals.json`、`commitments.md` 等相对路径，绕过 MCP 控制面写围栏 |
| [BUG-963](BUG-963-mcp-destructive-verbs-shadowed-by-read-verbs.md) | P1 | contract | 排查中 | `classifyMcpToolName` 中宽泛读词掩蔽 `clear`/`destroy`/`wipe`/`erase`/`overwrite` 等破坏性动词，绕过 `fsMode: read-only` |
| [BUG-964](BUG-964-ifc-hooks-mcp-path-read-and-iserror-taint-gap.md) | P1 | audit | 排查中 | `tools/post-execute` 对 `mcp__*` 路径读取与 `READ_TOOLS` 的 `isError: true` 返回均跳过路径污点传导 |
| [BUG-965](BUG-965-calc-cross-root-symlink-traversal-bypass.md) | P1 | contract | 排查中 | `runOfflineCalc` 跟随从一个允许根指向另一允许根的软链，绕过自身软链拒读防线 |
| [BUG-966](BUG-966-taint-detect-sensitive-brief-anchor-and-corrupt-entry-fail-open.md) | P1 | contract | 排查中 | `detectSensitiveBriefPayload` 漏检中文冒号/括号/等号/`file://`/`.env` 敏感路径；`TaintTracker` 静默丢弃单条损坏会话污点 |
| [BUG-967](BUG-967-write-approver-nested-readonly-and-case-sensitive-lite-ifc.md) | P1 | contract | 排查中 | `WriteApproverState` 自动放行写入嵌套 `read` 只读授权子目录，且对小写 `lite-ifc` 升级原因静默放行 |
| [BUG-968](BUG-968-host-fs-gateway-corrupt-receipts-overwrite-and-multi-col-miss.md) | P1 | contract | 排查中 | `recordHostVerificationReceipt` 静默覆写损坏的 `verification-receipts.json`；`ingestFileIntoKnowledgeDir` 多集合未命中 `indexEntryId` 时漏棘轮 |
| [BUG-969](BUG-969-read-json-array-ledger-parent-symlink-escape.md) | P1 | contract | 排查中 | `readJsonArrayLedger` 仅 `lstat` 叶子文件，软链 `shared/` 目录可逃逸 `<cabinetHome>` |
| [BUG-970](BUG-970-memory-guard-variation-selector-url-bypass.md) | P1 | contract | 排查中 | `stripInvisibleMemoryChars` 与 `UNTRUSTED_URL_RE` 被变体选择符 `\uFE0F`、C1 控制符与 `//localhost` 等绕过 |
| [BUG-971](BUG-971-dream-rewrite-merge-skips-heading-conflict.md) | P1 | contract | 排查中 | `validateDreamModelOutput` 对 `rewrite` 与 `merge` 跳过 `findConflictingLine`，允许 DREAM 静默覆盖或制造重复冲突规则 |
| [BUG-972](BUG-972-dream-clean-codefence-reparent-and-undo-reorder.md) | P1 | audit | 排查中 | `computeDeterministicLosslessClean` 篡改代码围栏并重挂嵌套子项；`applyInverseLinePatch` 破坏合并/占位行撤销往返 |
| [BUG-973](BUG-973-dream-schema-corrupt-suppression-and-rebuild-fail-open.md) | P1 | audit | 排查中 | `loadDreamSuppressions` 静默丢弃损坏 `expiresAt` 条目；`rebuildDreamStateFromDisk` 跳过损坏 `runs/*.json`；`isDreamStagingPlan` 缺元素校验 |
| [BUG-974](BUG-974-growth-telemetry-prototype-key-and-shape-crash.md) | P1 | audit | 排查中 | `growth/telemetry.ts` 允许原型键（`toString`/`constructor`）写入 `NaN→null` 并在畸形数组元素上抛出未捕获 `TypeError` |
| [BUG-975](BUG-975-growth-proposals-symlink-load-and-patch-heading-injection.md) | P1 | audit | 排查中 | `loadGrowthProposals` 跟随软链读取外部文件；`applyFailureModePatch` 允许注入多行 Markdown 标题 |
| [BUG-976](BUG-976-kb-index-stale-empty-collection-and-nontransactional-sync.md) | P1 | audit | 排查中 | `CabinetKnowledgeIndex.search` 在集合变空时残留旧索引行；`syncFiles` 非事务提前提交 `content_hash` |
| [BUG-977](BUG-977-sleep-escalation-feeds-on-model-synthesized-memory.md) | P1 | audit | 排查中 | `analyzeCrossMatterEscalation` 未排除 `dream`/`reflection` 来源，模型自产记忆可跨轮自我放大为 `SKILL.md` |
| [BUG-978](BUG-978-snapshot-clamp-splits-surrogate-pairs.md) | P1 | audit | 排查中 | `brain/snapshot.ts` 的 `clampSection` 按 UTF-16 码元截断，向冻结系统提示注入孤立高代理对 |
| [BUG-979](BUG-979-export-symlink-index-yaml-leak.md) | P1 | contract | 排查中 | `exportSeatPackage` 跟随软链 `knowledge/index.yaml` 并将外部目标文件全文打进导出包 |
| [BUG-980](BUG-980-markdown-scan-indented-backtick-fence-bypass.md) | P1 | audit | 排查中 | `scanMarkdownLines` 将 4 空格缩进反引号误判为围栏起始，静默吞没后续全部核验（死链/占位符/引用） |
| [BUG-981](BUG-981-verification-trust-endash-range-and-paren-forgery.md) | P1 | contract | 排查中 | `extractDocumentNumbers` 把 en-dash 价格区间与非财务括号（`编号(100)`/`例(50)`）伪造成负数，签发假 `host-recomputed` |
| [BUG-982](BUG-982-deliverable-contract-void-banner-overrides-draft.md) | P1 | contract | 排查中 | `isDeliverableClosedOrVoid` 在代码块或历史说明命中“作废”字样时覆写显式 `状态：草稿`，误标为 `delivered` |
| [BUG-983](BUG-983-save-cabinet-manifest-missing-boundaries.md) | P1 | contract | 排查中 | `saveCabinetManifest` 缺失 `boundaries` 校验可写入 `<dshHome>/sessions`；`validateCabinetManifest` 拒绝包格式 `activePack` |
| [BUG-984](BUG-984-validate-desk-dir-allows-dsh-runtime-dirs.md) | P1 | contract | 排查中 | `validateDeskDir` 放行 `<dshHome>/attachments`、`<dshHome>/agents` 与 `<dshHome>/.credentials` 作为工作台 |
| [BUG-985](BUG-985-write-seat-yaml-silent-routine-wipe.md) | P1 | audit | 排查中 | `writeSeatYaml` 在既有 `seat.yaml` 含任一非 routine 校验错误时静默抹除全部内嵌 `routines` |
| [BUG-986](BUG-986-desk-relocation-disabled-seat-drops-retired-id.md) | P1 | audit | 排查中 | `executeDeskRelocation` 搬家时丢弃禁用席位的 `currentSessionId` 且未记入 `retiredSessionIds` |
| [BUG-987](BUG-987-links-citations-parse-gaps.md) | P1 | audit | 排查中 | `checkRelativeLinks`、`citationsFromRecord` 与 `checkCitations` 存在 5 处 Markdown 链接 ParseGap |
| [BUG-988](BUG-988-growth-list-skills-follows-symlink.md) | P1 | contract | 排查中 | `listCabinetSkills()` 跟随软链 `SKILL.md` / `.md`，绕过 BUG-701 软链拒读防线 |
| [BUG-989](BUG-989-growth-ingest-dedup-rollback-deletes-existing-file.md) | P1 | audit | 排查中 | `ingestKnowledgeFile()` 在 `res.deduped === true` 时的回滚分支会永久删除既有知识库文件 |
| [BUG-990](BUG-990-dispatch-onconsult-resurrects-terminal.md) | P1 | audit | 排查中 | `onConsultMessage()` 将终态（`interrupted`/`done`/`error`）及已取消派单复活为 `running`，永久锁死 `activeDispatchBySession` |
| [BUG-991](BUG-991-dispatch-flush-drops-on-wake-failure.md) | P1 | audit | 排查中 | `runFlushSettlements()` 在 `resolveAgent` 失败或 `followup` 抛错前就弹出队列，永久丢失已完成的派单结果 |
| [BUG-992](BUG-992-dispatch-sync-missing-taint-provenance.md) | P1 | audit | 排查中 | `settleSyncDispatchRecord()` 未更新 `taintProvenance`，同步 `cabinet_ask(wait: true)` 染污后仍落盘 `'local-trusted'` |
| [BUG-993](BUG-993-pin-memory-misses-external-preset-taint.md) | P1 | contract | 排查中 | `handlePinMemory()` 计算 `untrustedContext` 漏了 `cabinet-external` 预设回退，可洗白外源污点并保留裸外链 |
| [BUG-994](BUG-994-routine-sync-delete-before-create.md) | P1 | audit | 排查中 | `runSyncRoutineSchedules()` 在创建新日程前先删除旧日程（失败时还重复删除两次并留悬垂 `scheduleId`） |
| [BUG-995](BUG-995-roster-tool-result-clears-pending-question.md) | P1 | audit | 排查中 | 无关 `tool/result` 在内存 `pendingInteractions` 无 `question:` 键时会误清 `matter.pendingQuestion = false` |
| [BUG-996](BUG-996-memory-parse-nested-and-fence-wrong-delete.md) | P1 | audit | 排查中 | `memory-parse.ts` 忽视代码围栏并拍平缩进，行内删改会删错嵌套兄弟项并破坏层级 |
| [BUG-997](BUG-997-memhub-409-load-latest-stale-draftsha.md) | P1 | audit | 排查中 | Memory Hub 遇 `409` 点击「载入最新」未更新 `draftShas`/`draftText`，陷入永久 409 死循环 |
| [BUG-998](BUG-998-cabinet-panel-savefile-stale-sha-and-draft-loss.md) | P1 | audit | 排查中 | `cabinet-panel.tsx` `saveFile` 丢弃服务端返回的 `sha256` 且在途键入会被无条件清空 |
| [BUG-999](BUG-999-seat-mutate-missing-expected-revision.md) | P1 | audit | 排查中 | 席位修改请求缺失 `expectedRevision`，陈旧页签保存会静默覆写他端收紧的安全边界 |
| [BUG-1000](BUG-1000-api-set-turn-intent-concurrency-race.md) | P1 | audit | 排查中 | `api.ts` `setTurnIntent` 并发回滚与整表覆盖竞态会静默抹掉已提交意图 |
| [BUG-1001](BUG-1001-routines-commitments-silent-error-empty-lie.md) | P1 | audit | 排查中 | `routines-panel.tsx` `refreshCommitments` 吞掉全部读取错误并谎报「暂无待跟踪的承诺事项」 |
| [BUG-1002](BUG-1002-reader-tab-stale-truncated-and-subfile-wipe.md) | P1 | audit | 排查中 | `reader-tab.tsx` 源读取失败残留旧 `sourceTruncated` 警告；子文件错误销毁多文件 tab 切换栏并清缓存 |
| [BUG-1003](BUG-1003-reader-sr-only-false-fail-label.md) | P1 | audit | 排查中 | `source-linked-reader.tsx` 向无障碍树把所有 `seat-declared` 与中性行朗读为「失败 / Fail」 |
| [BUG-1004](BUG-1004-reader-model-unsafe-scheme-and-tilde-fence.md) | P1 | audit | 排查中 | `reader-model.ts` 把 `javascript:`/`data:`/`vbscript:`/`file:` 当作本地引用提取，且忽略 `~~~` 波浪号围栏 |
| [BUG-1005](BUG-1005-backlog-gc-pin-miss-encoded-and-dot-slash.md) | P1 | toolchain | 排查中 | `backlog-gc` 漏钉百分号编码链接与 `./_backlog/_archive/` 反引号活引用，`--apply` 会误删归档卡 |
| [BUG-1006](BUG-1006-handoff-scan-skips-outside-package-dir.md) | P1 | gate | 排查中 | `handoff-scan.ts` 静默跳过 tarball 内 `package/` 目录之外的全部条目 |
| [BUG-1007](BUG-1007-handoff-core-case-sensitive-secret-names.md) | P1 | gate | 排查中 | `handoff-core.ts` 凭据与私钥文件名检查区分大小写，可被 `.ENV`、`.PEM`、`.CREDENTIALS.YAML` 绕过 |
| [BUG-1008](BUG-1008-diagnose-core-secret-leakage.md) | P1 | toolchain | 排查中 | `diagnose-core.ts` 泄漏原始命令参数 `c.args` 与 JSON 格式的 `token`/`api_key` 明文 |
| [BUG-1009](BUG-1009-eval-migration-gate-empty-and-duplicate-bypass.md) | P1 | gate | 排查中 | `evaluateMigrationGate` 在空基线或重复 `caseId` 下误判 `PROMOTE`；`eval/run.ts` 吞掉畸形 `--baseline` |
| [BUG-1010](BUG-1010-judge-calibration-negative-counts-pass.md) | P1 | gate | 排查中 | `evaluateJudgeCalibration` 接受负数混淆矩阵并返回 `ADVISORY_PASS`（`TPR=2, TNR=2, FPR=-1, Youden J=3`） |
| [BUG-1011](BUG-1011-gate04-preset-isolation-outside-insert-bypass.md) | P1 | gate | 排查中 | Gate 4 `presetIsolationProblems` 忽略 `insert:` 之外的 preset 定义与顶层覆盖 |
| [BUG-1012](BUG-1012-gate05-vendor-status-fail-open.md) | P1 | gate | 排查中 | Gate 5a `pinProblems` 在 `vendor/dsh` 的 `git status --porcelain` 失败时 fail-open 视作干净 |
| [BUG-1013](BUG-1013-gates-01-09-10-regex-and-suffix-bypass.md) | P1 | gate | 排查中 | Gate 1 / Gate 9 / Gate 10 存在反引号动态导入、裸 `'/tmp'`、别名 `env` 与 `.endsWith()` 后缀白名单绕过 |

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
