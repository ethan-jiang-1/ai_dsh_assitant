# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-740，Next BUG ID = 741。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 26 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 1 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 0 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 0 |

说明：本批 27 张卡（`BUG-714`–`BUG-740`）来自 2026-12-21 Round-2 第一轮对抗审计（v0.5.0 新面 + Round-1 邻格）；现有门禁基线全绿，因此 `gate` 为 0。Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-714](BUG-714-seat-rotation-archived-session-cross-seat-memory-leak.md) | P0 | contract | 排查中 | 席位轮转旧章被误判 primary-topic，旧席私密对话被巩固进主理人 MEMORY.md |
| [BUG-715](BUG-715-batch-archive-partial-failure-close-without-undo.md) | P1 | contract | 排查中 | 批量归档 close 成功 + archive 失败 → 已 archived 却报失败且不在「撤销全部」 |
| [BUG-716](BUG-716-session-recall-external-meta-outside-untrusted-wrapper.md) | P1 | contract | 排查中 | session_recall 外源 meta 标题在 `<untrusted_external_data>` 包裹之外 |
| [BUG-717](BUG-717-session-recall-title-meta-newline-forged-hit-line.md) | P1 | contract | 排查中 | 元数据标题未转义，换行+引号可伪造第二条命中行 |
| [BUG-718](BUG-718-session-recall-cjk-fallback-48-candidate-cap-drops-sessions.md) | P1 | contract | 排查中 | CJK fallback 48 候选硬截断 + 桶优先级，静默丢 otherSessions/旧命中 |
| [BUG-719](BUG-719-clear-pending-question-resets-archived-window.md) | P1 | contract | 排查中 | clearMatterPendingQuestion 不守 archived，重置 updatedAt 续期 30 天窗口 |
| [BUG-720](BUG-720-board-fold-toggle-during-search-persists-inverted-fold.md) | P1 | contract | 排查中 | 搜索中折叠开关是 no-op 却写反 fold，清空后不恢复折叠态 |
| [BUG-721](BUG-721-interrupted-dispatch-shown-as-ready-in-role-projection.md) | P1 | contract | 排查中 | interrupted 派单计为待确认告警，角色投影却报 ready |
| [BUG-722](BUG-722-subagent-preview-reregister-misses-dispatch-only-child.md) | P1 | contract | 排查中 | preview composer 重注册 key 只看 specialistChildren，dispatch-only 子会话漏掉 |
| [BUG-723](BUG-723-restore-undo-clears-entire-toast-queue.md) | P1 | contract | 排查中 | 点一个 Undo 的 restore 清空整个 Toast 队列，吞掉另一个撤销 |
| [BUG-724](BUG-724-partial-failure-undo-test-never-clicks-undo-false-green.md) | P1 | audit | 排查中 | 「partial failure Undo」测试从未点 Undo，把 0 次 reopen 写成期望 |
| [BUG-725](BUG-725-recall-fallback-gated-by-any-fts-hit-non-monotonic.md) | P1 | contract | 排查中 | 一条无关 FTS 命中就压掉拉丁查询 fallback（召回非单调） |
| [BUG-726](BUG-726-retired-session-cap-20-leaks-21st-chapter-back-to-topics.md) | P1 | contract | 排查中 | retiredSessionIds 只留 20 条 → 第 21 个旧章漏回「分话题」 |
| [BUG-727](BUG-727-cold-topic-archive-skips-consolidation.md) | P1 | contract | 排查中 | 冷态（重启后未加载）话题归档不触发记忆巩固 |
| [BUG-728](BUG-728-rearchive-archived-matter-resets-30d-window.md) | P1 | contract | 排查中 | 对已归档事项再次 close-and-archive 重置 updatedAt，30 天窗口续期 |
| [BUG-729](BUG-729-rearchive-reconsolidates-same-transcript.md) | P1 | contract | 排查中 | archive→unarchive→archive 每次都重新全量巩固同一 transcript |
| [BUG-730](BUG-730-trim-matter-records-keeps-by-creation-order-drops-newest-archive.md) | P1 | contract | 排查中 | trim 按创建序而非 updatedAt → 刚归档的旧事项被裁掉 |
| [BUG-731](BUG-731-failed-consolidation-still-advances-watermark.md) | P2 | contract | 排查中 | 归档巩固失败也推进 lastReflectedCount 并清 idle timer |
| [BUG-732](BUG-732-extract-lexical-snippet-lowercase-index-loses-match.md) | P1 | contract | 排查中 | extractLexicalSnippet 用 toLowerCase 下标切原串，İ 等展开字符使片段丢命中 |
| [BUG-733](BUG-733-query-has-cjk-range-mismatch-extension-a-zero-hits.md) | P1 | contract | 排查中 | queryHasCjk 与 tokenizeLexical 字符域不一致，扩展 A/兼容区查询零命中 |
| [BUG-734](BUG-734-recall-cjk-fallback-scans-48-full-logs-no-signal-cost.md) | P1 | contract | 排查中 | 每次不足额 CJK 查询全量 listSessions + 48 次 filterEvents，无 signal |
| [BUG-735](BUG-735-batch-response-order-stale-matters-snapshot.md) | P1 | contract | 排查中 | 并行批量归档响应乱序 → 旧 matters 快照覆盖新快照 |
| [BUG-736](BUG-736-limit-20-off-by-one-after-self-filter.md) | P2 | contract | 排查中 | limit=20 时自会话过滤后最多 19 条 |
| [BUG-737](BUG-737-title-only-fallback-snippet-points-to-unrelated-message.md) | P2 | contract | 排查中 | 仅标题命中时 snippet/seq 指向无关的最后一条消息 |
| [BUG-738](BUG-738-is-session-draggable-fail-open-empty-sessions.md) | P2 | contract | 排查中 | sessionsById 为空时 isSessionDraggable fail-open |
| [BUG-739](BUG-739-is-matter-window-accepts-future-updatedAt.md) | P2 | contract | 排查中 | isMatterWithinContinuationWindow 不拒未来 updatedAt |
| [BUG-740](BUG-740-active-matters-over-1000-not-trimmed.md) | P2 | contract | 排查中 | activeCount > 1000 时 trimMatterRecords 无上限 |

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
