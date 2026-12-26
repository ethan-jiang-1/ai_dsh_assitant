# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**成组修，成组收。** 同一机制的活跃 bug 先合成一组（分组法见 [`bug-to-fix`](../methods/bug-to-fix.md) §2）：一次 change 共享一个 owner 修复，每张卡仍各自带复现与 `## 修好定义`；修好后同 change 一起归档（[`AGENTS` 收口节](../AGENTS.md#收口即归档)）。不同机制不硬凑一组。

**下一个缺陷号**：已分配到 BUG-1120，Next BUG ID = 1121。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 11 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 36 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 0 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 24 |

说明：本批 71 张卡（`BUG-1014`–`BUG-1084`）来自 2026-12-25 Round-8 对抗审计（消化 RE-31 动态验证五重武器与 RE-51 Tests-as-Data/双投影/Runner 元验证；主攻 R7 修复邻格、新门禁/棘轮、未覆盖纯核、跨层差分与表示变体；11 支只读实证分队 + lead）：0 P0 + 36 P1 + 35 P2（只报不修，停 `排查中`）。Round-7 的 58 张（`BUG-956`–`BUG-1013`）、Round-6 的 73 张（`BUG-883`–`BUG-955`）、Round-5 的 35 张（`BUG-848`–`BUG-882`）、Round-4 的 74 张（`BUG-774`–`BUG-847`）、Round-3 的 33 张（`BUG-741`–`BUG-773`）、Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-1098](BUG-1098-memhub-forget-after-edit-resurrects-old-line.md) | P1 | e2e | 排查中 | 行内 edit 生成 applied proposal 后，忘掉同名条走 proposal revert 恢复 beforeSnapshot（旧文本），不是删除当前条 |
| [BUG-1099](BUG-1099-matters-corrupt-startup-kills-cabinet-host.md) | P1 | e2e | 排查中 | readValueOrAbsent 在启动的 reloadMattersAndBindings 抛出；插件激活失败，上一轮加的 mattersError 提示不可达 |
| [BUG-1100](BUG-1100-seat-snapshot-invalidation-misses-matter-threads.md) | P1 | audit | 排查中 | refreshSeatSnapshot 只按 sessionSeatId/subagent 绑定清理，matter 与 primary-topic 会话解析到主理人但不在绑定里 |
| [BUG-1101](BUG-1101-delete-routine-ignores-native-schedule-delete-failure.md) | P1 | audit | 排查中 | deleteRoutine 先删 routines.json，随后 catch 忽略 schedule.edit(delete) 的 throw/deleted:false 并返回 true |
| [BUG-1102](BUG-1102-dream-supersede-optional-growth-not-persisted.md) | P1 | audit | 排查中 | nextGp.length === existingGp.length 且无新发布时跳过 saveGrowthProposals，只改了 status 的 supersede 丢失 |
| [BUG-1103](BUG-1103-dream-queued-force-dropped.md) | P1 | audit | 排查中 | pendingRequest 不存 force；active 结束后以无 force 的 manual 再评估 due，fingerprint 未变即 skipped |
| [BUG-1104](BUG-1104-reopen-swallows-unarchive-failure.md) | P1 | audit | 排查中 | reopenMatterLocked catch 后继续提交非 archived 状态；state GET 的 reconcileActiveMatters 看到仍 archived 的 session 再归档回来 |
| [BUG-1105](BUG-1105-bulk-confirm-all-409-when-every-answer-filled.md) | P1 | audit | 排查中 | 循环逐项 answer 后无条件再发零项 bulk answer；宿主对 pendingItems 为 0 抛 409，成功动作以错误 toast 收场 |
| [BUG-1106](BUG-1106-seat-draft-rebase-loses-concurrent-edit.md) | P1 | audit | 排查中 | manifest.revision 变化只把 draft.baseRevision 改成新值并保留旧字段；保存用新 revision 通过 optimistic lock |
| [BUG-1107](BUG-1107-playbooks-stale-after-skill-approval.md) | P1 | audit | 排查中 | skillsState 只在 idle 时加载；审批路径只在 lens==='playbooks' 时 loadSkills，切过去不刷新 |
| [BUG-1108](BUG-1108-ambient-dock-action-error-sets-board-load-error.md) | P1 | audit | 排查中 | AmbientDock.run 的 catch 调 store.setError；board/progress 的 state.error 被当数据加载失败展示，直到下一轮轮询 |
| [BUG-1109](BUG-1109-relocate-post-success-panel-guard-is-disposed.md) | P2 | audit | 排查中 | then 里先 stopGuard?.() 再把它赋回 relocStopRef 并 setTimeout 调用；已退订的订阅不会重新生效 |
| [BUG-1110](BUG-1110-native-archive-unarchive-race-rearchives-matter.md) | P1 | audit | 排查中 | onWorkspaceArchiveDomainChanged 在读 prevArchivedSids 时提前推进；unarchive 在 consolidation 窗口内不会触发 reopen，pending close 之后仍写 archived |
| [BUG-1113](BUG-1113-seat-edit-wipes-routing-cannothandle-typicaloutputs.md) | P1 | audit | 排查中 | 客户端只从草稿 whenToConsult 重建 routing（只含该字段），还总是发送 routing；host 按整块替换 parseRoutingContract，其它路由字段丢失且 UI 无字段可恢复 |
| [BUG-1114](BUG-1114-default-reader-open-misattributes-readme-receipt-to-primary-file.md) | P1 | audit | 排查中 | reqFile 未传时 activeFileName undefined，BUG-909 的文件名对账被绕过；bundle.primaryFile 是另一份 md 却显示 README 的 host-recomputed 行 |
| [BUG-1115](BUG-1115-reader-reopen-resets-selected-subfile.md) | P1 | audit | 排查中 | navigation.revision 变化时 loadDeliverable(tgt.dir,tgt) 不传当前文件；sameSnapshot 因 primaryFile 不同为 false → 清 sourceLines/activeFactId |
| [BUG-1116](BUG-1116-dream-details-stale-response-overwrites-newer.md) | P1 | audit | 排查中 | refreshDetails 只看 aliveRef，而 effect 重跑时 aliveRef 又设 true；前一次在途 GET 晚到会把 running 状态回滚 |
| [BUG-1117](BUG-1117-reader-golden-double-click-cancels-mark.md) | P1 | audit | 排查中 | reader-tab 的 toggleReaderGolden/表头按钮没接收 busy；服务端 toggle-golden 是真翻转，两次 POST 都成功 |
| [BUG-1118](BUG-1118-header-awaiting-pill-always-shown-with-sidebar-expanded.md) | P1 | e2e | 排查中 | isPrimaryMain 分支无条件渲染 collapsedPill；无 sidebar-collapsed 门；与左栏「手头的事」计数重复 |
| [BUG-1119](BUG-1119-seat-disable-allowed-while-busy.md) | P1 | audit | 排查中 | toggle-disabled 分支无 isSeatBusy 校验（update 的安全边界改与 rotate 都有）；停用后已有任务照跑，UI 说「从调度中移除」 |
| [BUG-1120](BUG-1120-desk-relocate-noop-reports-six-step-success.md) | P1 | audit | 排查中 | deskOp 忽略 noop:true，仍把 relocate.state 设 done；cabinet-panel 渲染 6 步搬家完成提示与迁移详情 |



```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
source: contract
classes: [M4, M8]
---

# BUG-<编号>：<一句话标题>

> 严重级别：P2（…）｜发现：YYYY-MM-DD（证据来源）｜状态：排查中

## 抓法
怎么抓到的（`source` 说来源类别，见上方「来源分类」；`contract` 写实跑脚本/命令，`audit` 写对照的合同与源码）。

## 最早可拦截层
<!-- `source: e2e` 的探索发现必填：这个问题本来该由哪一层接住
     （core spec / host / client happy-dom / in-process boot / 只能 E2E）？
     写具体层与确定性资产；找不到就写为什么只能 E2E。普通 source 可写 `—`。 -->
- 层：…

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
     ・相反证据：用 rg 找到的现有测试/合同句子；改旧断言须写合同依据与处置
     ・升维：为什么更高一层（架构 → 类型/lint/门禁 → 行为测试 → Eval → 文档）行不通。
       答不出来就说明该升维，不许直接降级——`pnpm backlog:close-bug` 会拦。 -->
- 值域：…
- 表示：…
- 时序：…
- 相反证据：…
- 升维：…
```

## frontmatter

- `status`：唯一权威阶段值；活跃值 `排查中` / `修复就绪` / `修复落地` / `等人拍板`，归档出口值 `已修` / `待修`（Gate 15 禁止带出口值或 `可关闭：是` 的卡滞留本目录）。
- `severity`：闭集 `P0` / `P1` / `P2`（Gate 15 机械校核，严禁自造 `P3` 等值）。
- `opened`：建卡日期（`YYYY-MM-DD`）。
- `source`：来源类别，闭集 `runtime` / `e2e` / `contract` / `audit` / `toolchain` / `gate`（见上方「来源分类」）；每张卡只记一个主要来源，`## 抓法` 写具体怎么抓到。
- `classes`：这张卡属于哪些错误类别，写成 `[M4, M8]`（可多类）；判据与代表卡见 [错误类别注册表](../ledgers/mistake-classes.md)，`pnpm mistake:classes` 核未知编号。真的归不进去写 `[未归类]`——那是待办信号，强行归类比不归类更糟。同一类第 3 次出现即熔断：禁止再打局部补丁，必须做 L1 重构或在卡上写明为什么更高层行不通。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，不满足翻转守卫。
- **`## 修好定义` 的四轴 + 相反证据 + 升维**：至少逐条回答上节五项（值域、表示、时序、相反证据、升维）——每轴给 `it()` id 或写「不适用 + 理由」，不能只贴原始复现；`rg` 命中的旧测试/合同逐条裁决（合同赢 / 有例外写清 / 改旧断言写依据）。**`classes:` 含 M7（并发/竞态）或 M9（时序/生命周期）的卡，`时序` 轴不得答「不适用」**——这两类缺陷本身就发生在时序上，豁免它等于关掉唯一能提前发现的那一轴（R6 有 56/73 张卡这么写，同期并发缺陷照旧出现）。`pnpm backlog:close-bug` 会机械拦下这三项。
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
