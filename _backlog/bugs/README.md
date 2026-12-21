# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-847，Next BUG ID = 848。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 1 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 38 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 35 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 0 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 0 |

说明：本批 74 张卡（`BUG-774`–`BUG-847`）来自 2026-12-21 Round-4 对抗审计（Round-3 修复邻格 + 低覆盖纯核 + 动态探针 + 门禁/测试元验证）+ 修复中发现的 BUG-846/847 邻格：2 P0 + 16 P1 + 56 P2。Round-3 的 33 张（`BUG-741`–`BUG-773`）、Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-784-ingest-slug-leaf-collision-same-name-sources-overwrite](BUG-784-ingest-slug-leaf-collision-same-name-sources-overwrite.md) | P1 | audit | 排查中 | slugifyIngestSource 只取叶子名：不同来源的同名 report.md 被当同源覆盖（仅 README 特判） |
| [BUG-785-pending-ingest-deliverable-loses-source-coordinate-slug-present](BUG-785-pending-ingest-deliverable-loses-source-coordinate-slug-present.md) | P1 | audit | 排查中 | pending ingest-deliverable confirm 丢 sourceCoordinate：actionUrl slug 恒为 present，多个 pending 互相覆盖 |
| [BUG-786-index-yaml-unknown-enum-silently-falls-back-permissive](BUG-786-index-yaml-unknown-enum-silently-falls-back-permissive.md) | P1 | contract | 排查中 | index.yaml 未知 classification/trust 枚举静默回落 internal/curated，不是 fail-closed |
| [BUG-787-knowledge-index-silent-chunk-file-cap-truncation](BUG-787-knowledge-index-silent-chunk-file-cap-truncation.md) | P1 | audit | 排查中 | 知识索引静默截断：单文件 120 chunk / 每集合 300 文件上限无 warning，尾部永远搜不到 |
| [BUG-788-knowledge-index-mtime-size-only-staleness](BUG-788-knowledge-index-mtime-size-only-staleness.md) | P2 | audit | 排查中 | 增量索引只认 (absPath, floor(mtimeMs), size)：同长度且保留 mtime 的修改永不重索引 |
| [BUG-789-open-db-concurrent-first-use-connection-leak](BUG-789-open-db-concurrent-first-use-connection-leak.md) | P2 | audit | 排查中 | openDb() 并发首查无重入保护：重复打开多个 SQLite 连接，close() 只关最后一个 |
| [BUG-790-ingest-target-and-discovery-collection-validation-diverge](BUG-790-ingest-target-and-discovery-collection-validation-diverge.md) | P2 | audit | 排查中 | ingest 目标解析与发现对 collections[] 合法性判定不一致：非法 id/缺 title 入库成功但集合永不成立 |
| [BUG-791-internal-clearance-general-seat-ingest-confidential-self-blind](BUG-791-internal-clearance-general-seat-ingest-confidential-self-blind.md) | P2 | contract | 排查中 | clearance=internal 的 cabinet-general 席仍可 ingest confidential：分类棘轮把整席知识库变成自身不可见 |
| [BUG-792-dot-slash-relative-knowledge-path-rejected-locks-dir](BUG-792-dot-slash-relative-knowledge-path-rejected-locks-dir.md) | P2 | audit | 排查中 | path: ./market 合法相对拼写被 isSafeRelativeSubpath 拒绝：集合静默消失并整目录锁成 confidential |
| [BUG-793-dedupe-identical-content-rewrites-filesources-ownership](BUG-793-dedupe-identical-content-rewrites-filesources-ownership.md) | P2 | audit | 排查中 | 幂等 dedupe 的异源同字节入库改写 fileSources 归属：原来源下一版变成限定名重复文件 |
| [BUG-794-lexical-query-term-cap-drops-cjk-after-latin](BUG-794-lexical-query-term-cap-drops-cjk-after-latin.md) | P2 | audit | 排查中 | 查询 >24 词时 tokenizeLexical 先列完拉丁词再列 CJK 2-gram：slice(0,24) 把中文词全丢掉 |
| [BUG-806-dream-prompt-leaks-confidential-context-memory-proposal](BUG-806-dream-prompt-leaks-confidential-context-memory-proposal.md) | P1 | audit | 排查中 | DREAM 把 confidentialContext:true 的记忆提案原文送进模型提示，且可被当作 evidence 通过校验 |
| [BUG-807-sleep-escalation-drops-confidential-context-shared-skill-leak](BUG-807-sleep-escalation-drops-confidential-context-shared-skill-leak.md) | P1 | audit | 排查中 | analyzeCrossMatterEscalation 丢弃 memory proposal 的 confidentialContext：机密记忆可升级成 shared 技能提案 |
| [BUG-808-sleep-cycle-reads-sealed-seat-private-skill-body](BUG-808-sleep-cycle-reads-sealed-seat-private-skill-body.md) | P1 | audit | 排查中 | runSleepCycle 仍把 listCabinetSkills() 全席位（含 cabinet-sealed）私有技能喂给 sleep 分析 |
| [BUG-809-pending-knowledge-confirm-loses-supersede-stem-sibling](BUG-809-pending-knowledge-confirm-loses-supersede-stem-sibling.md) | P2 | audit | 排查中 | 待确认 knowledge 提案 confirm 丢失 supersedeStemSibling：旧版不归档、记录仍声称已 supersede |
| [BUG-810-dream-idle-coalesced-pending-bypasses-due-gate](BUG-810-dream-idle-coalesced-pending-bypasses-due-gate.md) | P2 | audit | 排查中 | 活跃 DREAM 运行期间到达的 auto idle 请求被合并为 pendingRequest 后绕过 evaluateDreamDue 再跑一轮 |
| [BUG-811-invalid-dream-json-advances-source-fingerprint-no-retry](BUG-811-invalid-dream-json-advances-source-fingerprint-no-retry.md) | P2 | audit | 排查中 | DREAM 模型输出非法 JSON 仍标完成并推进 lastSourceFingerprint：auto 触发不再重试 |
| [BUG-812-save-proposals-slice-after-pending-protection-drops-oldest-pending](BUG-812-save-proposals-slice-after-pending-protection-drops-oldest-pending.md) | P2 | audit | 排查中 | saveMemoryProposals/saveGrowthProposals 末尾 slice 在 pending 保护之后再截断：401 条 pending 丢最老一条 |
| [BUG-813-pack-upgrade-new-upstream-seat-misclassified-deleted-by-user](BUG-813-pack-upgrade-new-upstream-seat-misclassified-deleted-by-user.md) | P2 | contract | 排查中 | 蓝图包升级把上游新增席位判成 deleted-by-user：升级永远不播种新席位 |
| [BUG-814-matter-cap-archive-one-then-new-wipes-all-archived](BUG-814-matter-cap-archive-one-then-new-wipes-all-archived.md) | P1 | contract | 排查中 | 达到 1000 活跃事项上限后按提示「先归档一件再新建」会把全部已归档事项删光 |
| [BUG-815-deliverable-contract-negated-state-markers-read-as-confirmed](BUG-815-deliverable-contract-negated-state-markers-read-as-confirmed.md) | P2 | contract | 排查中 | 交付契约终态标记不识别否定/待定措辞：状态：待确认是否作废 → confirmed，待拍板项全丢 |
| [BUG-816-trim-dispatch-records-open-over-50-breaks-cap](BUG-816-trim-dispatch-records-open-over-50-breaks-cap.md) | P2 | audit | 排查中 | trimDispatchRecords 在 open 记录 >50 时上限完全失效（60 条 interrupted 原样保留） |
| [BUG-817-merge-pending-items-unbounded-then-load-truncates-old](BUG-817-merge-pending-items-unbounded-then-load-truncates-old.md) | P2 | contract | 排查中 | mergePendingItems 不封顶 20 项 → 保存 40 项，重启 loadMatters 截断掉刚保留的旧待决项 |
| [BUG-818-load-dispatch-records-does-not-validate-optional-fields](BUG-818-load-dispatch-records-does-not-validate-optional-fields.md) | P2 | audit | 排查中 | loadDispatchRecords 不校验可选字段形状：steps: "not-an-array" 返回 ok，随后 append 抛 TypeError |
| [BUG-819-retarget-false-still-deletes-old-schedule-on-rotation](BUG-819-retarget-false-still-deletes-old-schedule-on-rotation.md) | P2 | contract | 排查中 | retargetSchedule 返回 retargeted:false 时仍删除旧日程 → 日程静默丢失 |
| [BUG-820-scaffold-seat-yaml-schema-relative-path-one-level-short](BUG-820-scaffold-seat-yaml-schema-relative-path-one-level-short.md) | P2 | audit | 排查中 | scaffoldSeatFiles 写出的 $schema 相对路径少一层 ..（指向不存在的 packs/schema/…） |
| [BUG-821-authorizeddirs-omitted-classification-external-internal-accepted](BUG-821-authorizeddirs-omitted-classification-external-internal-accepted.md) | P2 | contract | 排查中 | 省略 classification 的 external/internal 席 authorizedDirs 能过校验，但语义默认 confidential（合同禁止） |
| [BUG-822-disable-native-tools-accepts-host-own-tools-load-path](BUG-822-disable-native-tools-accepts-host-own-tools-load-path.md) | P2 | contract | 排查中 | 加载期 disableNativeTools 接受 host-own 工具（如 cabinet_ask）：API 拒、预览说不存在、宿主仍挂载 |
| [BUG-827-rotation-required-gate-never-clears-after-rotate](BUG-827-rotation-required-gate-never-clears-after-rotate.md) | P1 | contract | 排查中 | rotation_required 门永远无法靠「开启新篇章」解除：轮转后 currentSessionId 仍在，409 无限循环；无 capabilities 席位改名也 409 |
| [BUG-828-caps-changed-signature-misses-max-tokens](BUG-828-caps-changed-signature-misses-max-tokens.md) | P2 | contract | 排查中 | capsChanged 的 modelProfile 签名漏 maxTokens：只改 maxTokens 的活会话更新 200 而不是 409 |
| [BUG-829-non-primary-max-tokens-listener-disposed-by-syncdispatchtools](BUG-829-non-primary-max-tokens-listener-disposed-by-syncdispatchtools.md) | P2 | audit | 排查中 | 非主入口席位 maxTokens 的 agent/request 监听被任意一次 syncDispatchTools() 拆除且不重建 |
| [BUG-830-inbox-dispatch-concurrent-requests-duplicate-followups](BUG-830-inbox-dispatch-concurrent-requests-duplicate-followups.md) | P2 | contract | 排查中 | 并发 POST /api/cabinet.inbox dispatch 同一 arrival 重复派发：两次都过 status==='new' 检查（followups=2） |
| [BUG-831-confirm-conflict-dismisses-dream-optional-without-suppression](BUG-831-confirm-conflict-dismisses-dream-optional-without-suppression.md) | P2 | contract | 排查中 | memory-proposal confirm 命中同标题冲突把 DREAM optional 提案标 dismissed 却不写 dream suppression → 下次再提案 |
| [BUG-832-proposal-revert-only-looks-at-last-100-applies](BUG-832-proposal-revert-only-looks-at-last-100-applies.md) | P2 | contract | 排查中 | 提案 revert 只查最近 100 条 apply：窗口外退化成文本回退且留下 committed 记录，之后 undo 升级 needs_attention 幽灵 |
| [BUG-833-memory-item-add-same-heading-skips-advisor-memory](BUG-833-memory-item-add-same-heading-skips-advisor-memory.md) | P2 | contract | 排查中 | memory-item add 同标题冲突保护只覆盖 USER.md/shared MEMORY.md：advisor 席位 MEMORY.md 同标题新条静默替换 |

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
