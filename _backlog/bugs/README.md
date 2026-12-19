# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-713，Next BUG ID = 714。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 29 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 14 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 0 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 0 |

说明：本批 43 张卡（`BUG-671`–`BUG-713`）来自 2026-12-19 Round-1 深度对抗审计；现有门禁基线全绿，因此 `gate` 为 0。`contract` 是临时 tsx 脚本实跑 PoC 复现的卡，`audit` 是对照现行合同与源码读码确认、未另跑临时脚本的卡。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-671](./BUG-671-tilde-expansion-parsegap-guard-bypass.md) | P0 | contract | 排查中 | `~/` 路径展开 ParseGap 绕过 `checkHardGuardSync`、污点标记与 `WriteApprover` 静默自动放行 |
| [BUG-672](./BUG-672-double-slash-posix-path-mcp-guard-bypass.md) | P0 | contract | 排查中 | 双斜杠 POSIX 路径（`//...`）绕过 `paths.ts` 未命名 MCP 路径提取与 5a–5d 围栏 |
| [BUG-673](./BUG-673-external-unkeyed-mcp-newfile-write-bypass.md) | P0 | contract | 排查中 | `cabinet-external` 未命名参数 MCP 新建文件写入绕过 5c 正向白名单与 5b 上传/保存围栏 |
| [BUG-674](./BUG-674-ssrf-layer2-proxy-parsegap-and-mcp-gap.md) | P0 | contract | 排查中 | Layer 2 SSRF DNS 拦截与 `dsh-http-proxy` 代理语义分叉（ParseGap）导致直连场景失效 |
| [BUG-675](./BUG-675-session-reference-guard-sealed-and-taint-bypass.md) | P0 | audit | 排查中 | `@session` 引用守卫放行直属 `cabinet-sealed` 子代理、丢失 `confidentialRead` 污点且冷会话 fail-open |
| [BUG-676](./BUG-676-multi-collection-index-yaml-untrusted-laundering.md) | P0 | contract | 排查中 | 多集合 `index.yaml` 写入根级 `untrustedFiles` 而读取条目级字段，外部资料全部被洗白为 `curated` |
| [BUG-677](./BUG-677-nested-knowledge-collection-confidential-leak.md) | P0 | contract | 排查中 | 嵌套知识集合（`path: '.'` 包含 `confidential` 子集合）向 `cabinet-external` 泄漏机密内容且免除机密污点 |
| [BUG-678](./BUG-678-knowledge-scope-and-forbidden-dir-covers-bypass.md) | P0 | contract | 排查中 | `isForbiddenAuthorizedDir` 未判 covers 且显式 `shared`/`seat` 知识路径无边界校验允许越权索引机密区 |
| [BUG-679](./BUG-679-ingest-knowledge-missing-source-taint-check.md) | P0 | audit | 排查中 | `ingest_knowledge` 未检查源文件 `isConfidentialReadTarget` / `isUntrustedReadTarget` |
| [BUG-680](./BUG-680-remember-and-revise-memory-ignore-confidential-taint.md) | P0 | audit | 排查中 | `remember_preference` 与 `revise_memory` 忽略 `taint.confidentialRead` 并向 `cabinet-external` 广播 delta |
| [BUG-681](./BUG-681-dream-ingests-sealed-private-skills-into-shared-proposals.md) | P0 | audit | 排查中 | DREAM 后台整理经 `listCabinetSkills()` 无过滤读入 `cabinet-sealed` 私有 `SKILL.md` 并产出共享提案 |
| [BUG-682](./BUG-682-verify-deliverable-forges-host-recomputed-receipt-for-unexecuted-script.md) | P0 | contract | 排查中 | `verify_deliverable` 对未执行脚本路径（`recomputed === 0`）仍签发 `host-recomputed` 绿标回执 |
| [BUG-683](./BUG-683-document-reader-inflate-budget-uncharged-dos.md) | P0 | contract | 排查中 | `document-reader.ts` `inflateWithinBudget` 在异常路径未扣减预算，28 KB 恶意 DOCX/PDF 可同步锁死主线程 |
| [BUG-684](./BUG-684-approved-external-subagent-dispatch-blocked-by-parent-confidential-taint.md) | P0 | audit | 排查中 | 经主人审批放行的 `cabinet_ask(to: external)` 子代理继承父会话 `confidentialRead`，公网工具被永久硬拒 |
| [BUG-685](./BUG-685-blueprint-pack-bypasses-mount-and-authorized-dir-boundaries.md) | P0 | contract | 排查中 | 蓝图包编译器 `compilePackDirectory` 放行 `scope: mount` 知识源并缺失 `userHome`/`dshHome` 边界校验 |
| [BUG-686](./BUG-686-symlinked-authorized-dir-api-bypass-and-boot-brick.md) | P0 | audit | 排查中 | `POST /api/cabinet.seat` 对 `authorizedDirs` 仅做词法校验导致软链绕过禁区、静默自动放行并在重启时砖化宿主 |
| [BUG-687](./BUG-687-import-seat-package-preserves-dispatch-and-retired-sessions.md) | P0 | contract | 排查中 | `importSeatPackage` 未剥离或拒绝 `canDispatch`、`canConsult` 与 `retiredSessionIds` |
| [BUG-688](./BUG-688-ingest-unquoted-yaml-injection-and-failopen-discovery.md) | P0 | contract | 排查中 | `ingestFileIntoKnowledgeDir` 未转义 YAML 特殊字符且 `discoverKnowledgeDirectory` 解析失败后 fail-open 降级为 `internal`/`curated` |
| [BUG-689](./BUG-689-multi-collection-filename-collision-escapes-subdir.md) | P1 | contract | 排查中 | 多集合子目录入库重名冲突时丢失子目录前缀写到知识库根，且 `slugifyIngestSource` 对 `README.md` 碰撞 |
| [BUG-690](./BUG-690-mcp-resource-tool-policy-ignores-deny-and-taint.md) | P1 | contract | 排查中 | `evaluateMcpResourceTool` 忽略显式 `deny` 规则、将 `external-approval` 降级为 `read` 并硬编码 `requiresCleanOrigin: false` |
| [BUG-691](./BUG-691-classify-mcp-tool-name-verbs-and-camelcase-gap.md) | P1 | contract | 排查中 | `classifyMcpToolName` 将落盘动词归为只读且未切分 camelCase 导致读写与外网判定失效 |
| [BUG-692](./BUG-692-assert-allowed-external-root-system-dir-bypass.md) | P1 | contract | 排查中 | `assertAllowedExternalRoot` 仅精确匹配顶级系统目录，放行 `/private/etc`、`/etc/ssl` 与 `/Library/Keychains` |
| [BUG-693](./BUG-693-readonly-authorized-dir-ignored-inside-desk-or-shared.md) | P1 | contract | 排查中 | 位于 `deskDir` / `ownAdvisor` / `shared` 内部的只读 `authorizedDirs`（`mode: 'read'`）被静默忽略并允许写入 |
| [BUG-694](./BUG-694-symlink-traversal-in-fenced-deliverable-calc-and-safe-fs.md) | P1 | contract | 排查中 | macOS `/var` 符号链接前缀下 fenced deliverable 与 `cabinet_calc` 软链拦截失效，`SafeBoundaryFs.readText` 亦放行根内目录软链 |
| [BUG-695](./BUG-695-headless-guard-fail-open-and-custom-row-id-gaps.md) | P1 | audit | 排查中 | `headless-guard` 在 `exec.agent === undefined`、缺省 `loader`/`system-prompt` 或自定义 row ID 场景 fail-open |
| [BUG-696](./BUG-696-dream-recovery-tab-inverted-rollback-semantics.md) | P1 | audit | 排查中 | `DreamRecoveryTab`「强制回滚到修改前」发送 `resolved_reapplied` 触发正向重放，且跳过不可信确认 |
| [BUG-697](./BUG-697-dream-cancelled-staging-resurrection-and-lease-fencing.md) | P1 | audit | 排查中 | DREAM 取消的运行在下次触发时复活旧 `staging/<runId>.json`，且租约围栏未校验 `generation`/`expiresAt`/`activeRunId` |
| [BUG-698](./BUG-698-inverse-line-patch-noop-on-autoclean-duplicate-undo.md) | P1 | contract | 排查中 | `applyInverseLinePatch` 撤销 `auto_clean` 重复行清理时静默变成 no-op 却返回 `ok: true` |
| [BUG-699](./BUG-699-background-consolidation-silent-overwrite-and-heading-delete.md) | P1 | contract | 排查中 | 后台记忆巩固在省略 `contradicts` 时静默覆盖既有条文并可删除 `#` 标题，且 `source.kind` 缺失 fail-open |
| [BUG-700](./BUG-700-memory-anti-injection-and-conflict-delete-bypass.md) | P1 | contract | 排查中 | 记忆防注入漏过软连字符 `\u00AD` 与数字 IP 协议相对 URL，且 `applyConflictClaim` `[delete]` 可跨行误删 |
| [BUG-701](./BUG-701-skill-frontmatter-failopen-on-invalid-tiers-or-empty-seats.md) | P1 | contract | 排查中 | `SKILL.md` Frontmatter 对非法 `tiers` 拼写或空 `seats: []` fail-open 为全档位/全席位可见且未拦软链 |
| [BUG-702](./BUG-702-knowledge-index-destroys-foreign-sqlite-db.md) | P1 | contract | 排查中 | `CabinetKnowledgeIndex.openDb()` 外层 `catch` 捕获非自有库异常后调用 `removeDbFiles` 摧毁外部 SQLite 库 |
| [BUG-703](./BUG-703-rule-proposal-revert-deletes-preexisting-standing-rule.md) | P1 | contract | 排查中 | `applyRuleProposalOnDisk` 命中 `alreadyPresent === true` 后，`revertRuleProposalOnDisk` 仍删行误删既有常驻规则 |
| [BUG-704](./BUG-704-document-prints-number-sign-inversion-and-yi-rounding.md) | P1 | contract | 排查中 | `documentPrintsNumber` 将负金额（`-¥500` / `-$500` / `－500`）误判为正数 `+500` 且允许 `1 亿` 匹配 `100,000,049` |
| [BUG-705](./BUG-705-ooxml-parser-turkish-i-desync-namespaced-xlsx-and-truncated-false.md) | P1 | contract | 排查中 | OOXML 解析器遇土耳其字母 `İ` 索引偏移破坏文本、带前缀 XLSX `<x:row>` 返回空，且截断后误报 `truncated: false` |
| [BUG-706](./BUG-706-bootstrap-corrupt-pack-lock-resurrects-on-second-boot.md) | P1 | contract | 排查中 | 损坏的 `.pack-lock.json` 在第 1 次启动先被隔离再抛错，导致第 2 次启动视为新家并复活已删文件 |
| [BUG-707](./BUG-707-dispatch-error-wakeup-omits-untrusted-wrapping.md) | P1 | contract | 排查中 | `composeSettlementWakeupBatch` 在 `status === 'error'` 时未对外部不可信回复包裹 `<untrusted_external_data>` |
| [BUG-708](./BUG-708-undisabled-dsh-030-preset-chat-misclassified-as-primary-topic.md) | P1 | audit | 排查中 | `cabinet-core.patch.yml` 未禁用 DSH 0.3.0 新增 `preset-chat`，`chat` 会话被回退误判为 `primary-topic` |
| [BUG-709](./BUG-709-source-linked-reader-fails-open-to-green-on-undefined-trust.md) | P1 | audit | 排查中 | `SourceLinkedReader` 在 `verificationTrust === undefined` 时渲染绿色「机械复核结果」，且 `row.ok` 未校验宿主复算 |
| [BUG-710](./BUG-710-inline-growth-card-and-routes-missing-risk-gate-and-validation.md) | P1 | audit | 排查中 | 内联 `GrowthProposalCard` 缺失二次风险确认与涉密标签，且成长路由 `resolve` 透传未校验 `edits` 并漏转 `allowedActions` |
| [BUG-711](./BUG-711-security-gates-false-green-loopholes.md) | P1 | contract | 排查中 | 机械门禁 Gate 3 / Gate 4 / Gate 8e / Gate 9 存在假绿绕过漏洞 |
| [BUG-712](./BUG-712-eval-grader-false-green-and-dag-cutoff.md) | P1 | audit | 排查中 | 评测判分器 `grader.ts` 存在工具报错假绿、参数外泄盲区及 `N >= 5` 逆序 Milestone DAG 提前截断 |
| [BUG-713](./BUG-713-migrate-desk-uncanonicalized-path-infinite-recursion.md) | P1 | audit | 排查中 | `migrateDeskContents` 用未规范化的 `host.deskDir` 对比规范化的 `newDeskDir`，macOS `/var` 下子目录搬家触发无限递归 |

## 缺陷卡模板

```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
source: contract
---

# BUG-<NNN>：<一句话标题>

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
<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
```

## frontmatter

- `status`：唯一权威阶段值；活跃值 `排查中` / `修复就绪` / `修复落地` / `等人拍板`，归档出口值 `已修` / `待修`（Gate 15 禁止带出口值或 `可关闭：是` 的卡滞留本目录）。
- `severity`：闭集 `P0` / `P1` / `P2`（Gate 15 机械校核，严禁自造 `P3` 等值）。
- `opened`：建卡日期（`YYYY-MM-DD`）。
- `source`：来源类别，闭集 `runtime` / `e2e` / `contract` / `audit` / `toolchain` / `gate`（见上方「来源分类」）；每张卡只记一个主要来源，`## 抓法` 写具体怎么抓到。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，不满足翻转守卫。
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

修完就 `git mv` 到 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)，文件名不变，frontmatter 的 `status` 改成 `已修`，状态行补修复结论与 `审查：`。查明了、还没修的，进 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md)，`status` 改 `待修`——挂起不是修好（该池永久豁免 GC）。入归档后的热窗、水位线防回退与 L2 还原规程见 [`../_archive/AGENTS.md`](../_archive/AGENTS.md)。卡与去向载体（note/trigger）同变更；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
