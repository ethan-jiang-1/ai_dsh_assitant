# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-424，Next BUG ID = 425。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

## 缺陷卡模板

```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
---

# BUG-<NNN>：<一句话标题>

> 严重级别：P2（…）｜发现：YYYY-MM-DD（证据来源）｜状态：排查中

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

修完就 `git mv` 到 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)，文件名不变，frontmatter 的 `status` 改成 `已修`，状态行补修复结论与 `审查：`。查明了、还没修的，进 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md)，`status` 改 `待修`——挂起不是修好。卡与去向载体（note/trigger）同变更；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。

## 活跃清单

| Bug | 标题 | 严重级 | 发现 |
|---|---|---|---|
| [BUG-395](BUG-395-brand-button-click-bypasses-home-guard-spawns-orphan-session.md) | 点击左上角「私人幕僚台」品牌按钮空白区绕过回主场拦截，误建空白分话题会话 | P1 | 2026-12-05 |
| [BUG-396](BUG-396-leaked-workspace-shortcuts-archive-primary-seat-lockout.md) | 原生 `ui-workspace` 快捷键泄漏，按 `Alt+⌘A` / `⌘⇧A` 会将主理人或专席归档并导致无法恢复的锁死 | P0 | 2026-12-05 |
| [BUG-397](BUG-397-cold-start-restore-race-strands-user-on-blank-topic.md) | 冷启动/新浏览器/刷新场景下首屏恢复竞态将用户丢进空白「分话题」Hero，且空白未绑定会话污染左栏列表 | P1 | 2026-12-05 |
| [BUG-398](BUG-398-background-polling-stops-on-panels-and-specialist-chats.md) | 切换到管理面板（幕僚/记忆/规矩/自动化任务）或 1v1 专席后，全站状态轮询彻底停摆，左栏看板与角标永久冻结 | P1 | 2026-12-05 |
| [BUG-399](BUG-399-store-mutation-epoch-drops-overlapping-refresh.md) | `CabinetClientStore.trackMutation` 与 `mutationEpoch` 会静默丢弃并发 `refresh()` 响应，导致面板永久陈旧或 `loading` 卡死 | P1 | 2026-12-05 |
| [BUG-400](BUG-400-matter-archive-double-rpc-flash-and-reopen-race.md) | 事项顶栏「✓ 办完归档」触发双重归档闪现空白 Hero/可能滞留，且已归档事项恢复打开缺导航竞态保护 | P1 | 2026-12-05 |
| [BUG-401](BUG-401-memory-hub-verbatim-badge-contradicts-why-detail.md) | 「记忆与成果」对无逐字原话的记忆误贴绿色「你的原话」标签，与「为什么记这个」展开文案直接自相矛盾 | P1 | 2026-12-05 |
| [BUG-402](BUG-402-memory-hub-search-clear-button-stretches-half-width.md) | 「记忆与成果」搜索框输入字符后，`.dsha-search-box > *` 将清除按钮（×）拉伸占满一半宽度 | P1 | 2026-12-05 |
| [BUG-403](BUG-403-concurrent-native-toasts-portal-overlap-blocking-undo.md) | 并发触发多条原生 Toast 时全部 Portal 重叠在同一坐标（`top: 40px; left: 50%`），遮挡报错并阻塞「撤销」操作 | P1 | 2026-12-05 |
| [BUG-404](BUG-404-title-cluster-overflow-hidden-clips-subagent-header-actions.md) | 事项顶栏 `[class*="titleCluster"]:has(.dsha-matter-back) { overflow: hidden }` 在窄屏或展开右栏时静默裁切原生子代理透视按钮 | P1 | 2026-12-05 |
| [BUG-405](BUG-405-hero-starter-cards-hardcoded-3col-crushed-narrow-viewport.md) | 开屏起手卡 `.dsha-hero-cards` 写死 3 列无响应式折行，窄屏或展开右栏时卡片被挤成 ~90px 竖条 | P1 | 2026-12-05 |
| [BUG-406](BUG-406-cabinet-pages-ignore-macos-frame-top-clearance.md) | 一级管理页（我的幕僚/记忆与成果/流程规则）漏接 `--dsh-frame-top-clearance`，在 macOS 折叠侧栏下与红绿灯及顶栏按钮重叠 | P1 | 2026-12-05 |
| [BUG-407](BUG-407-english-locale-leaks-hardcoded-chinese-and-slugs.md) | 切换为英文界面（`locale: en`）后多处核心交互面泄漏硬编码中文或内部 slug，违背双语自由切换契约 | P1 | 2026-12-05 |
| [BUG-408](BUG-408-seat-dir-picker-fallback-overwrites-desk-relocation-path.md) | 「我的幕僚」新增/编辑席位表单中的「选目录」Web 回退路径在页面底部错位展开，点选目录反倒篡改「工作台搬家」路径 | P1 | 2026-12-05 |
| [BUG-409](BUG-409-deliverable-host-receipt-broken-on-multifile-and-verify-json.md) | 多文件交付包及含 `verification.json` 的交付包会丢失宿主机械复核凭证，误降级为「席位自报」且默认打开附录而非 `README.md` | P1 | 2026-12-05 |
| [BUG-410](BUG-410-source-linked-reader-wipes-deliverable-on-reload.md) | 右栏「溯源阅读」打开交付物后刷新页面（F5），阅读内容被清空为空占位提示 | P1 | 2026-12-05 |
| [BUG-411](BUG-411-open-deliverable-silently-fails-on-unvisited-session.md) | 点击未访问过会话的交付物卡片时，`openDeliverableInReader` 触发竞态静默吞错，右栏阅读器完全打不开 | P1 | 2026-12-05 |
| [BUG-412](BUG-412-citations-with-spaces-or-parens-mangled-to-404.md) | 含空格、`%20` 或括号的业务文件引用在「溯源阅读」中被截断成必然 404 或降级为不可点纯文本 | P1 | 2026-12-05 |
| [BUG-413](BUG-413-source-reader-never-scrolls-to-highlighted-line.md) | 「溯源阅读」点击引用行号（`:L120-L125`）从不自动滚动定位到高亮行，且办公文档行号重复拼接 `L1: L1:` | P1 | 2026-12-05 |
| [BUG-414](BUG-414-disabled-seat-routine-lies-primary-runs-while-deleting-schedule.md) | 已停用专席的定时流程在界面谎称「已开启 / 主理人代管」，后端却静默删除定时任务永不执行 | P1 | 2026-12-05 |
| [BUG-415](BUG-415-archived-seat-session-permanently-breaks-1v1-direct-and-reconcile.md) | 席位会话一旦被原生归档，「我的幕僚」的「1v1 直连 / 回到主场对话」即永久失效且重启无法自愈 | P1 | 2026-12-05 |
| [BUG-416](BUG-416-memory-hub-silent-overwrite-and-cross-file-forget.md) | 「记忆与成果」存在两处静默数据损毁：整文件无版本校验覆盖丢失新记忆，且「别记」跨文件前缀误删错文件条目 | P1 | 2026-12-05 |
| [BUG-417](BUG-417-depth-toggle-split-brain-highlights-deep-while-host-forces-low.md) | 输入栏「快答 / 深想」与原生模型选择器分裂——默认会话高亮「深想」却被宿主降档至 `low` 且点击「深想」完全无响应 | P0 | 2026-12-05 |
| [BUG-418](BUG-418-turn-intent-delegate-stolen-on-non-user-steps.md) | 输入栏单次「幕僚点将」与「深想」指引会在非用户步骤（Step 2+ / 后台回流）被偷消费，或在请求中断重试后永久失效 | P1 | 2026-12-05 |
| [BUG-419](BUG-419-timed-ask-user-question-timeout-prematurely-clears-pending.md) | 定时 `ask_user_question` 超时转入 `continued` 时，宿主误把问题当「已回答」清空 `pendingQuestion` 并错误恢复委派状态 | P1 | 2026-12-05 |
| [BUG-420](BUG-420-answering-matter-pending-items-snaps-back-to-pending-confirm.md) | 点击事项「全部按默认确认」或回复最后一条待定项后，2 秒内轮询又把事项弹回「待你拍板」且问题列表为空 | P1 | 2026-12-05 |
| [BUG-421](BUG-421-memory-proposal-confirm-bypasses-conflict-and-overwrites.md) | 确认待定记忆提案（`POST /api/cabinet.memory-proposal`）绕过冲突检测与不可信双确认，直接静默覆盖既有长期规矩 | P1 | 2026-12-05 |
| [BUG-422](BUG-422-pin-memory-404-on-cold-forked-and-422-on-markdown-links.md) | 对话句尾「记住这条」在冷/已归档/分支前回复上误报 404，且含 Markdown 链接的外联会话回复直接报 422 英文生错 | P1 | 2026-12-05 |
| [BUG-423](BUG-423-progress-view-leaks-global-data-across-sessions-and-stale-commitments.md) | 「进展与成果」伴随视图破坏会话与密级隔离（向专事/1v1 专席/临时会话泄漏全局机密交付与收件箱）且承诺待办永不随刷新更新 | P1 | 2026-12-05 |
| [BUG-424](BUG-424-cabinet-ask-card-stuck-working-on-errors-and-older-dispatches.md) | 对话流中 `cabinet_ask` 卡片在所有委派报错、专席繁忙或超过最近 10 条历史记录后永久显示「◉ 幕僚办理中」 | P1 | 2026-12-05 |
