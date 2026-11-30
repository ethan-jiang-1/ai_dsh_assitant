# `_backlog/_archive/fixed_bugs/`

V2 纪元已修复并完成回归验证的缺陷卡归档索引（`status: 已修`）。

| Bug | 标题与修复关联 | 归档日期 |
|---|---|---|
| [BUG-075](BUG-075-pickdir-null-fallback-and-notice-tiers.md) | 工作台「选择目录」取消/Web 返回 null 未降级目录浏览器，且校验提示条缺乏语义分级与矛盾并存 | 2026-11-28 |
| [BUG-076](BUG-076-duplicate-cabinet-workspace-and-deliverable-author.md) | 左栏出现重复「高管幕僚台」工作区，且交付物未联动作者席位与归属徽章 | 2026-11-28 |
| [BUG-077](BUG-077-reader-wide-two-col-and-redundant-close.md) | 右栏溯源阅读器全屏模式未做左右双栏对照，且头部存在冗余「关闭」按钮 | 2026-11-28 |
| [BUG-078](BUG-078-cabinet-forms-brain-linecount-and-audit-polish.md) | 席位表单缺标签与克隆剥离清单、空白会话缺席位标识、记忆编辑器缺实时行数且审计表缺表头色标 | 2026-11-28 |
| [BUG-079](BUG-079-desk-relocate-remount-loss-and-workspace-split.md) | 工作台搬家重挂载丢失 6 步反馈，且有活对话时无加载态并导致左栏分裂出双「高管幕僚台」 | 2026-11-28 |
| [BUG-080](BUG-080-conflict-accept-stale-memory-editor.md) | 「档案与冲突」采纳新观察落盘后，上方编辑器未同步刷新导致后续保存静默覆盖 | 2026-11-28 |
| [BUG-081](BUG-081-lite-ifc-audit-missing-decision-outcome.md) | Lite-IFC 审批审计流水仅记录发起询问（asked），缺失高管最终「允许一次 / 拒绝」裁决记录 | 2026-11-28 |
| [BUG-082](BUG-082-audit-table-nowrap-horizontal-overflow.md) | 审计流水表格复用 `.dsha-reader-table` 末列 `white-space: nowrap` 导致「详情」列严重水平溢出卡片并在右缘裁断 | 2026-11-28 |
| [BUG-083](BUG-083-edit-active-seat-preset-session-mismatch.md) | 编辑活跃席位切换能力档位后，席位卡宣称新档位但绑定会话仍停留在旧档位 | 2026-11-28 |
| [BUG-084](BUG-084-rotate-seat-revision-race-and-unhandled-error.md) | 左栏「开启新篇章」轮转遇并发更新抛 `revision conflict` 未捕获异常，且旧日程可能在清单提交失败前已被删除 | 2026-11-28 |
| [BUG-085](BUG-085-hero-seat-chip-overflows-narrow-center-stage.md) | 右栏狭窗打开时空白会话 Hero 席位胶囊撑破中栏，底部出现横向滚动条 | 2026-11-28 |
| [BUG-086](BUG-086-reader-global-escape-closes-tab-from-outside.md) | 右栏溯源阅读器全局监听 `Escape` 劫持焦点：输入框或别处按 `Esc` 误关闭右侧栏 | 2026-11-28 |
| [BUG-087](BUG-087-brain-editor-unsaved-edits-wiped-on-tab-or-conflict.md) | 「档案与冲突」编辑器切换主 Tab 或采纳冲突时静默清空未保存修改 | 2026-11-28 |
| [BUG-088](BUG-088-long-unbroken-text-overflows-conflict-diff-and-reader.md) | 长无空格 URL/路径撑破记忆冲突对比栏与右栏阅读器条目导致横向溢出与裁切 | 2026-11-28 |
| [BUG-089](BUG-089-cabinet-local-notice-masks-store-error-and-no-dismiss.md) | 本地提示掩盖 `state.error` 网络报错且错误横幅无关闭按钮、透出英文 | 2026-11-28 |
| [BUG-090](BUG-090-ambient-dock-memory-slice-splits-surrogate-emoji.md) | Ambient Dock 记忆提案用 UTF-16 `.slice(0, 32)` 截断把多字节 Emoji 劈成乱码 `\uFFFD` 且缺省略号 | 2026-11-29 |
| [BUG-091](BUG-091-ambient-dock-action-error-silent-in-chat-view.md) | 主对话视图操作 Ambient Dock 失败时静默吞错、对话界面零报错反馈 | 2026-11-29 |
| [BUG-092](BUG-092-seat-direct-open-double-click-race.md) | 幕僚室「1v1 直连」按钮缺少同步重入锁，双击并发发出两次 `/api/cabinet.seat-direct` | 2026-11-29 |
| [BUG-093](BUG-093-ambient-dock-overflow-squeezes-stats-and-hides-counts.md) | Ambient Dock 长文本同现 + 右栏分栏挤扁原生统计条且隐藏多项 Inbox/记忆提案待办计数 | 2026-11-29 |
| [BUG-094](BUG-094-cdp-journey-j1-composer-drift.md) | `pnpm cdp:journeys` J1 超时：探针 `submitComposerPrompt()` 单发假设撞上 Lexical 视图切换竞态，改为可验证重试循环（焦点核对 / 落字校验 / 按钮可用性 / 草稿释放）并翻 CI 为阻塞门 | 2026-11-30 |
| [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md) | 专席审批自动被拒（25–59ms）派单层仍广播「等待主人审批」，修复为 subagent 派单不升级等待态、decided 消费 outcome 分流文案 | 2026-11-30 |
| [BUG-096](BUG-096-turn-write-budget-hard-wall-splits-deliverables.md) | 每回合 6 次写盘硬墙砍断多文件交付，修复为 never 席位非敏感写降级放行+审计，并补齐派单回传/schedule 唤醒的 turn 预算重置 | 2026-11-30 |
| [BUG-097](BUG-097-lobby-no-unread-signal-for-matter-replies.md) | 客厅对专事回复零未读信号，修复为 lastReplyAt/lastSeenAt 模型 + 侧栏徽标 + dock 分流胶囊 + 点开即清零 + 待你回答 | 2026-11-30 |
| [BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md) | done 语义是「本轮跑完」却渲染成已交付，修复为 turned/delivered 分离（delivered 须盘上真有交付文件） | 2026-11-30 |
| [BUG-099](BUG-099-dispatch-timeline-says-approved-on-rejection.md) | 派单时间线把审批被拒写成「审批通过」，修复为按 outcome 分流步骤与结算文案 | 2026-11-30 |
| [BUG-100](BUG-100-verify-deliverable-ignores-broken-relative-links.md) | verify_deliverable 对断链/标签错位/序号断档一律 OK，修复为三类四向一致性门禁（断链/错位 fail、断档 warn） | 2026-11-30 |
| [BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md) | glob 同时给 path 与含 / pattern 静默返空，修复为 workspace-discovery 技能绕行约定 + persona 探测诚实条款 + triggers 上游反馈 | 2026-11-30 |
| [BUG-102](BUG-102-cross-seat-stitched-deliverable-numbering-gaps.md) | 跨席拼接交付物编号断档与 README 标签错位，现存目录改标签+补记合并，长期由 verify 门禁与 work-delivery 约定拦截 | 2026-11-30 |
| [BUG-103](BUG-103-matter-summary-first-line-fragment.md) | matter.summary 取首行碎句且每轮覆盖，修复为句末截断 + 结论词/交付路径覆盖门槛 + 交付句优先 | 2026-11-30 |
| [BUG-104](BUG-104-glob-wildcard-whole-tree-raw-output-overflow.md) | glob 裸 * 在大树根触发 20MB 溢出且报错不指路，修复为技能写明全树匹配语义与替代写法（上游文案建议随 triggers 登记） | 2026-11-30 |
| [BUG-105](BUG-105-internal-protocol-text-rendered-as-inject-rows.md) | 内部协议文本以 inject 行进用户流，修复为 kind 改可读中文（系统通知/派单回传）+ 正文与 summary 中文化 + 移除英文指令块 | 2026-11-30 |
| [BUG-106](BUG-106-duplicate-wakeup-per-dispatch-approval-wait.md) | 同一派单连续等待态各自立即唤醒，修复为队列按 dispatchId 去重 + waitingNoticeSent 抑制 + 时间线同标签去重 | 2026-11-30 |
| [BUG-107](BUG-107-matter-thread-has-no-identity-anchor.md) | 专事会话无身份锚点，修复为 hero 常驻 独立专事·标题·状态·交付物数（尚无交付）+ 回客厅入口 | 2026-11-30 |
| [BUG-108](BUG-108-lobby-chief-attempts-product-gui-edit-from-desk.md) | 客厅主理人在 desk 连撞 13 次空 glob 后宣布改不了 GUI，修复为 persona 能力边界（不改产品源码、缺陷登记转交）+ 探测诚实条款 | 2026-11-30 |
| [BUG-109](BUG-109-matter-status-delivery-contract.md) | 交付契约与目录来源脱节：draft 文件被虚标 delivered、派单目录靠散文正则丢失；修复为契约状态解析（draft/review → `pending_confirm`）+ 工具事件取目录 | 2026-12-01 |
| [BUG-110](BUG-110-pending-decisions-invisible-in-lobby.md) | 专事待拍板项在客厅完全隐身且回合结束强清；修复为结构化 `pendingItems` + 顶栏/事项卡/总览板角标 + 原地作答与一键默认确认 | 2026-12-01 |
| [BUG-111](BUG-111-matter-cards-no-direct-deliverable-and-corrupted-summary.md) | 事项卡与总览板无交付物直达、摘要被对话碎片覆盖、多面口径割裂；修复为单一 `matterView` 派生 + 交付卡直达 + 交付结论优先摘要 | 2026-12-01 |
| [BUG-112](BUG-112-memory-silent-write-fake-explicit-and-crud-ui.md) | 记忆静默直写并把引申虚标 `user-explicit`、面板退化为文本 CRUD；修复为来源诚实标签 + 同名冲突冻结 + 溯源四动作（对/改/别记/为什么） | 2026-12-01 |
| [BUG-113](BUG-113-opaque-dispatch-progress-and-blank-specialist-onboarding.md) | 后台执行期黑盒干等、首次点开懒启专席空白；修复为工具里程碑写进 `dispatch.steps` + 专席空窗自述与预设化开场卡 | 2026-12-01 |
| [BUG-114](BUG-114-routines-schedules-no-provenance-and-opaque-trigger.md) | 例程与日程无来源反查、触发原因与空收件箱试跑不透明；修复为结构化 `lastTrigger` + 来源会话反查 + 空收件箱不唤醒 + 到期复审区 | 2026-12-01 |
| [BUG-115](BUG-115-arithmetic-gate-never-recomputes-scripts.md) | 算术闸只比对自报数字、`script` 从不执行；修复为受限算式真实求值（无 eval）+ 随包脚本存在性校验（missing-script 可达）+ 正文数字回溯 + 回执区分 recomputed/未复算 | 2026-12-01 |
| [BUG-116](BUG-116-reader-trusts-seat-written-verification-json.md) | 阅读器采信席位自写的 verification.json；修复为宿主复算才标「已机械复核」，否则「席位自报（未经宿主复算）」并附原因，绿勾逐行赚取 | 2026-12-01 |
| [BUG-117](BUG-117-memo-gate-english-only-headings-and-daibu-placeholder.md) | 决策备忘结构门只认英文标题、把「待补」判违规；修复为双语别名标题（含编号/冒号/复合）+ 占位分级（裸占位仍红、带说明的回填放行）+ 报文点明接受哪些标题 | 2026-12-01 |
