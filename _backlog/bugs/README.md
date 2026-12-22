# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-882，Next BUG ID = 883。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 3 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 21 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 6 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 5 |

说明：本批 35 张卡（`BUG-848`–`BUG-882`）来自 2026-12-22 Round-5 对抗审计（RE-31 动态探针：差分/性质/变异；RE-51 数据契约与双投影；最近修复面回扫与长尾交互）：0 P0 + 4 P1 + 31 P2。Round-4 的 74 张（`BUG-774`–`BUG-847`）、Round-3 的 33 张（`BUG-741`–`BUG-773`）、Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-848-cn-slash-date-year-counts-as-number-evidence](BUG-848-cn-slash-date-year-counts-as-number-evidence.md) | P2 | audit | 排查中 | 中文/斜杠日期不被数字扫描器跳过：日期里的年份、月、日能当交付数字证据 |
| [BUG-849-accounting-paren-currency-unit-negative-missed](BUG-849-accounting-paren-currency-unit-negative-missed.md) | P2 | contract | 排查中 | 会计括号内带单位字（`(500元)`）不被当作负数：负声明永远对不上，正声明反被证明 |
| [BUG-850-receipt-row-tolocalestring-tiny-value-shows-zero](BUG-850-receipt-row-tolocalestring-tiny-value-shows-zero.md) | P2 | audit | 排查中 | host-recomputed 回执行用 `toLocaleString` 把 1e-21 显示成 `0`：绿色复算表数值与正文不符 |
| [BUG-851-citation-path-spelling-check-read-parity](BUG-851-citation-path-spelling-check-read-parity.md) | P2 | contract | 排查中 | `checkCitations` 接受 `./a.md` / `sub/../a.md` / 绝对路径 / `//` / 反斜杠，`readCitedSource` 一律 `invalid` |
| [BUG-852-malformed-collections-shape-falls-back-permissive](BUG-852-malformed-collections-shape-falls-back-permissive.md) | P1 | audit | 排查中 | index.yaml 的 `collections` 是 mapping/字符串时静默回落单集合 internal/curated 默认：external 席读到机密内容 |
| [BUG-853-backslash-collection-path-drops-untrusted-files](BUG-853-backslash-collection-path-drops-untrusted-files.md) | P1 | audit | 排查中 | index.yaml 用反斜杠拼写集合路径时 ingest 丢失 `untrustedFiles` 登记：不可信文档变 curated |
| [BUG-854-ingest-slug-last-two-dir-collision-supersedes](BUG-854-ingest-slug-last-two-dir-collision-supersedes.md) | P1 | audit | 排查中 | ingest 来源 slug 只哈希末两级目录 + 叶子：两个深层来源撞 slug，后者把前者当同源更新覆盖归档 |
| [BUG-855-knowledge-walk-default-depth-six-hides-docs](BUG-855-knowledge-walk-default-depth-six-hides-docs.md) | P2 | audit | 排查中 | `walkKnowledgeDirectoryTree` 默认 maxDepth=6 静默隐藏 7 层及更深的文档：kb_search 搜不到、docCount 少算 |
| [BUG-856-duplicate-collection-root-self-excludes](BUG-856-duplicate-collection-root-self-excludes.md) | P2 | audit | 排查中 | 两个 `collections[]` 条目指向同一根目录会互相把对方根加入 excludedRoots：整目录搜不到 |
| [BUG-857-cjk-single-char-query-never-matches](BUG-857-cjk-single-char-query-never-matches.md) | P2 | audit | 排查中 | 单字中文查询永远 0 命中：查询侧发单字 token，FTS 索引只有 CJK 2-gram |
| [BUG-858-routine-cron-canonicalization-sync-churn](BUG-858-routine-cron-canonicalization-sync-churn.md) | P2 | audit | 排查中 | DSH 规范化 cron 表达式后 `routineScheduleMatchesSpec` 原样字符串比较：每次 sync 都删除重建日程 |
| [BUG-859-routine-fractional-time-sync-churn](BUG-859-routine-fractional-time-sync-churn.md) | P2 | audit | 排查中 | `09:00:00.5` 这类小数秒 routine time 被 DSH 存成 `.500`：matcher 只剥 `.000` → 每次 sync 删除重建 |
| [BUG-860-import-seat-keeps-source-knowledge-path](BUG-860-import-seat-keeps-source-knowledge-path.md) | P2 | audit | 排查中 | importSeatPackage 保留源席 `scope:seat` 知识 path（`advisors/<旧id>/knowledge`）：文件拷到新席目录，声明在解析时被静默丢弃 |
| [BUG-861-routine-timezone-accepted-but-dsh-rejects](BUG-861-routine-timezone-accepted-but-dsh-rejects.md) | P2 | audit | 排查中 | parseRoutineSpec 接受 DSH 会拒的时区拼写（EST/CET/GMT/+08:00）与 cron 别名（mon-fri）：创建保存后同步抛错回滚 |
| [BUG-862-node-runtime-range-check-ignores-patch-disjuncts](BUG-862-node-runtime-range-check-ignores-patch-disjuncts.md) | P2 | gate | 排查中 | `nodeRuntimeProblems` 只比首个 major.minor：Node 24.22.2 / 25.0.0 / 26.13.0 都不满足 `engines.node` 却判绿 |
| [BUG-863-verify-fast-skips-gate07-static-checks](BUG-863-verify-fast-skips-gate07-static-checks.md) | P2 | gate | 排查中 | `pnpm verify --fast` 整条跳过 Gate 07，连便宜的 `clientScriptSafetyProblems` 静态门也一并丢 |
| [BUG-864-deprecated-file-level-suppression-not-ratcheted](BUG-864-deprecated-file-level-suppression-not-ratcheted.md) | P2 | gate | 排查中 | `deprecatedSuppressionProblems` 只认 `oxlint-disable-next-line`：文件级 `// oxlint-disable typescript/no-deprecated` 绕过棘轮 |
| [BUG-865-build-freshness-accepts-stale-extra-lib](BUG-865-build-freshness-accepts-stale-extra-lib.md) | P2 | gate | 排查中 | Gate 7 构建新鲜度只比 scratch→lib：`lib/` 里多出的陈旧文件被接受并随包发布（client 只比 index.js） |
| [BUG-866-models-listing-guard-exact-url-only](BUG-866-models-listing-guard-exact-url-only.md) | P2 | gate | 排查中 | `installOfficialListingGuard` 只按字面 URL 相等拦截：`/models?limit=10`、`/models/`、`http://…/models` 都放行 |
| [BUG-867-backlog-history-slug-path-traversal](BUG-867-backlog-history-slug-path-traversal.md) | P2 | toolchain | 排查中 | `backlog:history` 的 slug 查询无围栏：`../../docs/reference/commands` 可读出任意仓内 Markdown |
| [BUG-868-export-seat-stale-outdir-leaks-other-seat-skill](BUG-868-export-seat-stale-outdir-leaks-other-seat-skill.md) | P1 | toolchain | 排查中 | `cabinet:export-seat` 复用旧 outDir 时静默合并陈旧文件：别的席位私有 skill 泄进本次「已剥离」的导出包 |
| [BUG-869-import-seat-corrupt-routines-overwritten](BUG-869-import-seat-corrupt-routines-overwritten.md) | P2 | toolchain | 排查中 | `cabinet:import-seat` 把损坏的 `shared/routines.json` 当空列表，用「只含导入例程」的新账本覆盖 |
| [BUG-870-e2e-world-symlink-isolation-lexical-only](BUG-870-e2e-world-symlink-isolation-lexical-only.md) | P2 | toolchain | 排查中 | `e2e-world` 隔离检查只看词法路径：`runtime/e2e/runs` 是指向 harness-home 的符号链也通过，run home 写进 dev home |
| [BUG-871-init-seat-primary-creates-second-primary](BUG-871-init-seat-primary-creates-second-primary.md) | P2 | toolchain | 排查中 | `cabinet:init-seat --primary` 在已有 primary 的 pack 上报成功，却写出第二个 primary，pack 立刻校验失败 |
| [BUG-872-sweep-ignores-unknown-flags](BUG-872-sweep-ignores-unknown-flags.md) | P2 | toolchain | 排查中 | `pnpm sweep` 静默忽略未知 flag 与 `--flag=value`：`--min-age-minutes=0` 不生效仍 exit 0 |
| [BUG-873-sidebar-signal-key-omits-rendered-title-name](BUG-873-sidebar-signal-key-omits-rendered-title-name.md) | P2 | audit | 排查中 | 侧栏 leading 的 `useCabinetSignal` 键漏掉它渲染的字段：matter 改名/席位改名后标题与徽章保持旧值 |
| [BUG-874-sidebar-leading-dot-ignores-pending-items](BUG-874-sidebar-leading-dot-ignores-pending-items.md) | P2 | audit | 排查中 | 侧栏 leading 圆点不认 `pendingItems` / `pendingQuestion`：看板说「等你拍板」，圆点仍是中性 |
| [BUG-875-header-collapsed-pill-misses-dispatch-alert](BUG-875-header-collapsed-pill-misses-dispatch-alert.md) | P2 | audit | 排查中 | 主页顶栏折叠后的「等你拍板」胶囊只数 `matterView.awaiting`：interrupted 派单的 matter 不进计数（BUG-778 邻格） |
| [BUG-876-header-pending-count-footer-badge-divergence](BUG-876-header-pending-count-footer-badge-divergence.md) | P2 | audit | 排查中 | 顶栏待确认数与页脚记忆徽章不是同一谓词：只算 optional memory、不算 growth，导致两个表面各自报数 |
| [BUG-877-dream-memory-op-deletes-headings](BUG-877-dream-memory-op-deletes-headings.md) | P2 | audit | 排查中 | DREAM 的 `applyMemoryOperation` 可按 targetLines 删除/改写 `#` 标题：bullet-only 守卫只加在 consolidate 一侧 |
| [BUG-878-replaces-substring-match-overwrites-wrong-bullet](BUG-878-replaces-substring-match-overwrites-wrong-bullet.md) | P2 | audit | 排查中 | `applyMemoryBullet` 的 `replaces` 用 `includes` 子串匹配先命中别的 bullet：accept_conflict 覆盖错行、冻结的 existingClaim 还在 |
| [BUG-879-growth-active-proposals-slice-hides-oldest-pending](BUG-879-growth-active-proposals-slice-hides-oldest-pending.md) | P2 | audit | 排查中 | `selectActiveGrowthProposals` 的 `.slice(-8)` 截掉最老的 pending：第 9 条起在 state/growth 路由里永久消失 |
| [BUG-880-corrupt-growth-proposals-loads-empty-then-wipes](BUG-880-corrupt-growth-proposals-loads-empty-then-wipes.md) | P2 | audit | 排查中 | 损坏的 `growth-proposals.json` 静默 load 成 `[]`、下一次 save 覆盖全部旧提案（无 quarantine / fail-closed） |
| [BUG-881-utf16-truncation-lone-surrogate-emoji-bullet](BUG-881-utf16-truncation-lone-surrogate-emoji-bullet.md) | P2 | audit | 排查中 | 记忆提案溯源按 UTF-16 code unit 截断：`sourceQuote` 留存孤立代理项，111 个 emoji 的 bullet 被 220 上限拒绝 |
| [BUG-882-pending-knowledge-confirm-forgets-supersede-optout](BUG-882-pending-knowledge-confirm-forgets-supersede-optout.md) | P2 | contract | 排查中 | 待确认 knowledge 提案忘记创建时 `supersedeOld:false`：确认（无 edits）仍把旧版 sibling 归档 |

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
