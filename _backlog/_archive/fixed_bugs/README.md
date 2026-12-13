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
| [BUG-118](BUG-118-gate-cores-silent-exit-zero-no-entry-guard.md) | 11 个 gate 文件都没有入口守卫，直接执行静默 exit 0——假绿陷阱 | 2026-12-03 |
| [BUG-119](BUG-119-gate-14-backlink-bypass-via-trailing-slash.md) | gate 14 去掉尾斜杠即可绕过——`docs/` 照样能回链探索层 | 2026-12-03 |
| [BUG-120](BUG-120-gate-11b-skips-untracked-files.md) | gate 11b 只扫已跟踪文件——新文件在 `git add` 之前对它完全隐形 | 2026-12-03 |
| [BUG-121](BUG-121-gate-10-scans-only-mjs.md) | gate 10 只扫 `.mjs`——`.sh` / `.ts` 硬编码 `/tmp/` 完全隐形 | 2026-12-03 |
| [BUG-122](BUG-122-gate-13-rejects-file-line-suffix.md) | gate 13 不认 `file:NN` 引用形式——照 harness 提示写作会撞一条措辞误导的红 | 2026-12-03 |
| [BUG-123](BUG-123-gate-sampling-layer-has-no-negative-controls.md) | 取样范围层没有任何负例——core 测到了，取样没测到 | 2026-12-03 |
| [BUG-124](BUG-124-gate-15-one-directional-and-bugs-ungated.md) | gate 15 只查「卡在索引里」、不查「索引里的卡是否存在」；`_backlog/bugs/` 则完全没有门 | 2026-12-03 |
| [BUG-125](BUG-125-stale-matters-never-rehydrated-on-boot-or-read.md) | 存量事项启动与读取时从不按交付物契约回检，历史草稿继续虚标「✓ 已交付」且待拍板聚合永不亮起 | 2026-12-03 |
| [BUG-126](BUG-126-progress-tab-auto-scrolls-to-bottom.md) | 点开「进展与成果」页签时滚动容器自动贴底（`scrollTop = 2688px`），首屏直接藏掉「活跃专事总览」 | 2026-12-03 |
| [BUG-127](BUG-127-memory-provenance-truncates-to-session-and-missing-css.md) | 「记忆与成果」来源会话被截成 `session-`，且 7 个新增 `dsha-*` 类缺 CSS 定义、记忆质询按钮默认 `opacity: 0` 隐身 | 2026-12-03 |
| [BUG-128](BUG-128-sidebar-duplicate-routines-schedules-and-mixed-sessions.md) | 左栏导航并存「常规流程」与「自动化任务」、顶栏「私人助理」与「首 私人主理人」分叉，工作区混排四类会话致用户迷路 | 2026-12-03 |
| [BUG-129](BUG-129-composer-depth-conflicts-with-native-low-and-dev-jargon.md) | 输入框「快答 / 深想」与原生模型栏「`Low`」脱节打架，且暴露「`工作区内修改`」「`Custom`」「`描述你想要构建的内容`」等开发者文案 | 2026-12-03 |
| [BUG-130](BUG-130-blank-specialist-hero-broken-grid-double-period-and-new-chat-row.md) | 空白专席首屏呈 4 格残缺网格、残留「探索未至之境 预览版」与双重句号，刚懒启的专席左栏显示「新会话」 | 2026-12-03 |
| [BUG-131](BUG-131-companion-tabs-occluded-by-composer-and-raw-markdown-leak.md) | 「进展与成果 / TA 记得的」底部被悬浮输入框遮挡正文，交接轨摘要泄漏截断 Markdown 表格与半截链接 | 2026-12-03 |
| [BUG-132](BUG-132-diagnose-cabinet-misses-topic-originated-matters.md) | `pnpm diagnose --cabinet` 只追 `chief.currentSessionId` 单根，100% 漏检从「分话题 (`话`)」发起的全部专事并误报 `none (clean)` | 2026-12-03 |
| [BUG-133](BUG-133-e2e-cdp-driver-async-eval-and-ux-walk-gaps.md) | 端到端 CDP 探针工具缺口——`cdp-driver.mjs` 异步 `evaluate` 静默返回 `{}` 且不抓网络错误，缺多页面交互巡检闭环 | 2026-12-03 |
| [BUG-134](BUG-134-arithmetic-gate-division-misclassified-and-path-bypass.md) | 算术核验门将所有除法表达式误判为脚本路径导致合法除法被拒，且 `script="./"` / `"/"` 可完全绕过算术复算 | 2026-12-03 |
| [BUG-135](BUG-135-verification-json-forges-host-recomputed-and-ignores-arithmetic.md) | `/api/cabinet.deliverable` 解析 `verification.json` 不复算算式与合计、且保留未核验 `checks` 的 `ok: true`，可伪造「已机械复核」绿标 | 2026-12-03 |
| [BUG-136](BUG-136-cross-check-declared-numbers-rejects-cn-wan-and-decimals.md) | `documentPrintsNumber` 正文数字回溯漏认中文无空格「万/亿」、财务 `.00` 尾零与三位小数千分位，误杀合规中文与财务交付 | 2026-12-03 |
| [BUG-137](BUG-137-cabinet-calc-vm-sandbox-escape-and-host-prototype-pollution.md) | `cabinet_calc` 的 `node:vm` 沙箱可经宿主函数 `constructor` 逃逸获取完整 `process`/`fetch`/`fs` 权限并污染宿主 `Object.prototype` | 2026-12-03 |
| [BUG-138](BUG-138-rotation-and-relocate-missing-step1-3-rollback-and-concurrent-seat-clobber.md) | 6 步会话轮转与工作台搬家在步骤 1–3 失败时零回滚泄漏置顶孤儿会话与重复日程，且搬家重试盲覆盖并发轮转会话 | 2026-12-03 |
| [BUG-139](BUG-139-hard-guard-path-extraction-bypass-present-and-verify-deliverable.md) | `extractToolPathArgs` 漏提对象数组路径且 `freshness` 无边界校验，导致 `present` 与 `verify_deliverable` 绕过 `checkHardGuardSync` 凭据硬拒与读围栏 | 2026-12-03 |
| [BUG-140](BUG-140-memo-gate-rejects-subheadings-and-h1-alias-collision.md) | 决策备忘结构门将带子标题的合法章节及 H1 标题命中别名的正文误判为「空节/缺失」，且未跳过 Markdown 代码块 | 2026-12-03 |
| [BUG-141](BUG-141-relative-links-uri-crash-encoded-zh-and-codeblock.md) | `checkRelativeLinks` 遇含字面量 `%` 文件名抛未捕获 `URIError` 崩溃、URL 编码中文路径误报断链，且误检代码块内示例链接 | 2026-12-03 |
| [BUG-142](BUG-142-seat-update-preset-rollback-leaves-external-session-with-confidential-clearance.md) | 编辑活跃席位能力档位失败时的回滚只还原 `preset` 导致校验失败或权限丢失，使外联会话永久获得 `confidential` 机密读权限 | 2026-12-03 |
| [BUG-143](BUG-143-hard-guard-allows-external-and-agent-writes-to-cabinet-control-files-and-soul.md) | `checkHardGuardSync` 放行 `cabinet-external` 读写 `shared/` 控制面文件及直写自身 `SOUL.md`/`MEMORY.md` | 2026-12-03 |
| [BUG-144](BUG-144-lite-ifc-taint-bypass-parent-grep-subagent-launder-and-session-recall.md) | Lite-IFC 污点追踪存在三处绕过：父目录 `grep`/`glob`、子代理回传洗白与 `session_recall` 读 `cabinet-sealed` 均不置位污点 | 2026-12-03 |
| [BUG-145](BUG-145-lite-ifc-taint-state-lost-on-restart-or-hmr-reload.md) | Lite-IFC 会话污点仅存内存，服务重启或插件重载后全部清零，长寿命席位会话即刻绕过审批与记忆防投毒闸门 | 2026-12-03 |
| [BUG-146](BUG-146-cabinet-file-route-trailing-space-memory-cap-bypass-and-symlink-escape.md) | `/api/cabinet.file` 尾随空格绕过 `MEMORY.md` 200 行/25 KB 硬上限与增量同步，且 `GET` 跟随符号链接越界读任意文件 | 2026-12-03 |
| [BUG-147](BUG-147-conflict-accept-silent-drop-at-cap-and-duplicate-resolution-and-proposal-dismiss-break.md) | `/api/cabinet.conflict` 采纳时不替换旧条目、将 `[delete]` 原文写入记忆、触顶静默丢弃却返 200 且允许重复采纳；`/api/cabinet.memory-proposal` 允许 `dismiss` 已生效提案阻断撤回 | 2026-12-03 |
| [BUG-148](BUG-148-seat-create-and-clone-mutate-disk-before-manifest-validation.md) | `/api/cabinet.seat` 的 `create` / `clone` 在 `cabinet.yaml` 校验与提交前先写盘，失败时在磁盘残留孤儿 `advisors/<id>/{SOUL,MEMORY}.md` | 2026-12-03 |
| [BUG-149](BUG-149-document-reader-zip-bomb-unbounded-inflate-and-maxchars-bypass.md) | `extractDocumentText`（`read_document`）存在无上限 ZIP/PDF 解压放大，且单行超长文本完全击穿 `maxChars` 上限 | 2026-12-03 |
| [BUG-150](BUG-150-document-reader-xml-entity-crash-double-unescape-and-hex.md) | `document-reader` 的 `decodeXmlEntities` 遇越界数字实体抛未捕获 `RangeError` 崩溃、先解 `&amp;` 致二次反转义，且未解码十六进制实体 | 2026-12-03 |
| [BUG-151](BUG-151-memory-hub-overdue-restate-stuck-editor-and-fake-undo.md) | 「记忆与成果」到期承诺「改口径」保存后编辑器卡死不关闭，且弹出假「撤销」按钮（点击仅关编辑器不回滚磁盘） | 2026-12-03 |
| [BUG-152](BUG-152-commitments-ledger-renders-raw-html-comments-and-cancelled-rows.md) | 「承诺待办与定时提醒」直接渲染 `commitments.md` 原始 HTML 注释元数据、反引号 ID 及已作废/已完成条目 | 2026-12-03 |
| [BUG-153](BUG-153-routines-panel-source-session-truncated-to-literal-session-dash.md) | 「常规流程」面板来源对话按钮仍截断为 `来源对话 session-`（BUG-127 同源漏修） | 2026-12-03 |
| [BUG-154](BUG-154-corrupt-sidecar-json-silently-wiped-on-next-write.md) | 损坏的侧车 JSON 在读入时被静默视为空表，并在下一次写入时无告警无备份直接覆写清零用户数据 | 2026-12-03 |
| [BUG-155](BUG-155-cabinet-host-bootstraps-default-desk-before-reading-manifest-deskdir.md) | `CabinetHostService` 在读取 `cabinet.yaml` 的 `deskDir` 之前就执行 `bootstrapCabinetHome`，致搬家/自定义工作台缺失 `.cabinet-desk` 与子目录并幽灵重建旧 `desk/` | 2026-12-03 |
| [BUG-156](BUG-156-dev-start-instance-reuse-breaks-home-profile-and-patch-isolation.md) | `tools/dev/start.sh` 与 `instance.mjs` 复用账本无视 `ASSISTANT_DSH_HOME` / 附加 `--patch`、硬编码 `--profile dev`，且未校验 PID 归属即强杀无关进程组 | 2026-12-03 |
| [BUG-157](BUG-157-inbox-watcher-id-collision-drops-files-and-symlink-watch-bypass.md) | `DeskInboxWatcher` 用文件名明文 base64url 前 14 字符作 ID 致同前缀文件碰撞永久丢失，且实时监听接收越界符号链接 | 2026-12-03 |
| [BUG-158](BUG-158-remember-preference-conflict-substring-bypass-and-provenance-length-bugs.md) | `remember_preference` 存在三处契约漏洞：子串放行致语义反转扩写静默覆盖旧规矩、320/220 长度自相矛盾误拒合法条目、脏会话溯源字段未检注入与 URL 落盘 | 2026-12-03 |
| [BUG-159](BUG-159-reconcile-active-matters-wipes-pending-question-and-resurrects-answered-items.md) | `reconcileActiveMatters`（BUG-125 工作区实现）在每次 `/api/cabinet.state` 轮询时抹除待答标记与回复态待决项、复活已答复项，且干净启动非幂等重写 `matters.json` | 2026-12-03 |
| [BUG-160](BUG-160-roster-async-rmw-lost-updates-duplicate-schedules-and-reconcile-orphan-session.md) | `CabinetRosterService` 多处跨 `await` 读改写缺少并发串行化与重读，致重复原生定时任务、丢开关状态、复活已答复待决项、归档丢交付物与启动泄漏置顶孤儿会话 | 2026-12-03 |
| [BUG-161](BUG-161-validate-desk-dir-allows-cabinet-home-and-confidential-vault.md) | `validateDeskDir` 与 `/api/cabinet.desk` 允许将工作台搬家至 `<cabinetHome>/shared/confidential` 或 `<cabinetHome>` 根目录，致机密区被 `/api/cabinet.source` 越权读取 | 2026-12-03 |
| [BUG-162](BUG-162-diagnose-core-stale-dispatch-result-source-kind-causes-false-positive-calc-smell.md) | `diagnose-core.mjs` 仍匹配已废弃 `'cabinet-dispatch-result'` 致合法财务汇报 100% 误报 `v5-skipped-cabinet-calc` 且丢失 `linkedDispatchIds`，并漏检 `request/header.header.system` 泄漏 | 2026-12-03 |
| [BUG-163](BUG-163-relocate-desk-leaves-disabled-seat-stale-session-and-archive-matter-orphans-dispatches.md) | 工作台搬家跳过已停用席位致重新启用后仍绑旧工作台会话；专事结案归档未清理关联派单致 `activeDispatches` 长期残留孤儿 | 2026-12-03 |
| [BUG-164](BUG-164-diagnose-probe-crashes-on-null-matter-shadowed-zstd-and-fragile-yaml-regex.md) | `probes/diagnose/diagnose-probe.mjs` 在脏 `matters.json` 下单会话诊断崩溃、0 字节 `.zstd` 遮蔽合法 `.jsonl`，且正则 `readManifestLite` 破坏合法 YAML | 2026-12-03 |
| [BUG-165](BUG-165-cabinet-calc-readcsv-corrupts-quoted-multiline-rows.md) | `cabinet_calc` 的 `readCsv` 按换行硬切分再解析引号，遇 RFC 4180 单元格内换行静默截断并错位金额列 | 2026-12-03 |
| [BUG-166](BUG-166-citations-accepts-directories-and-misses-zh-evidence-heading.md) | `checkCitations` 静默放行指向目录的引用，且 `citationsFromRecord` 仅认英文 `## Evidence` 致中文交付引用门空转 | 2026-12-03 |
| [BUG-167](BUG-167-consolidate-broad-delete-and-commitments-html-comment-corruption.md) | 后台记忆巩固 `delete` 凭子串误删多条无关记忆、`rewrite` 受 `$&` 污染，且 `commitments.md` 含 `<!--` 往返损坏 `sourceSessionId` | 2026-12-03 |
| [BUG-168](BUG-168-ifc-hooks-missing-prepend-and-hard-guard-url-nested-dir-case-bypasses.md) | `ifc-hooks` 缺少 `prepend` 致守卫与 `WriteApprover` 失去最前端优先级，且 `checkHardGuardSync` 存在 `view-source:file://`、嵌套授权目录与 macOS ENOENT 大小写绕过 | 2026-12-03 |
| [BUG-169](BUG-169-untrusted-conflict-risk-guard-bypassed-in-three-surfaces.md) | 外部不可信来源记忆冲突（`untrusted: true`）在 AmbientDock、「TA 记得的」与「我的幕僚→档案与冲突」三处可一键覆写落盘，完全绕过 `NRiskConfirm` 风险弹窗 | 2026-12-03 |
| [BUG-170](BUG-170-markdown-safe-corrupts-math-emails-and-code-blocks-in-reader.md) | `MarkdownSafe` 交付物阅读器静默篡改财务不等式（`0 < margin && margin > 0.15` → `0 0.15`）、邮箱与代码块内 `on*=` 标识符（`const one = 1` → `const 1`） | 2026-12-03 |
| [BUG-171](BUG-171-memory-views-stale-after-proposal-confirm-or-revert.md) | 「TA 记得的」与「记忆与成果」在经 AmbientDock 确认或撤回记忆提案后不刷新正文，界面与磁盘 `USER.md` 长期脱节 | 2026-12-03 |
| [BUG-172](BUG-172-headless-dev-task-ignores-cabinet-presets-leaks-coding-tools-and-repo-skills.md) | Headless（`dev-task` + `profile-patch-headless.yml`）未激活 `cabinet-general` 预设，仍挂载编程 Agent 人格与 `bash`/`web_search` 并泄漏仓内 `AGENTS.md` 与开发技能 | 2026-12-03 |
| [BUG-173](BUG-173-bootstrap-zero-byte-pid-file-causes-start-stop-deadlock.md) | `bootstrap.mjs` 遇 0 字节损坏 `bootstrap.pid` 因 `process.kill(0, 0)` 误判存活，陷入启动与 `--stop` 死锁 | 2026-12-03 |
| [BUG-174](BUG-174-progress-board-pending-input-key-mismatch-drops-keystrokes.md) | 「进展与成果」活跃专事总览待拍板输入框因 key 不匹配每次按键清空输入，提交仅发出最后一个残字符 | 2026-12-03 |
| [BUG-175](BUG-175-ambient-dock-translucent-warn-pill-bleeds-scrolled-text.md) | AmbientDock 警告与错误胶囊使用半透明背景，在「进展与成果」等滚动视图中下方卡片正文直接透字重叠 | 2026-12-03 |
| [BUG-176](BUG-176-cabinet-calc-unhandled-promise-rejection-crashes-host.md) | `cabinet_calc` 沙箱内未处理的 Promise 拒绝冒泡到宿主进程，sealed 席位一行代码即可让整个 DSH 退出（改用一次性 `worker_threads` 隔离 + 同步 `Atomics` 桥） | 2026-12-03 |
| [BUG-177](BUG-177-calc-dynamic-import-comment-bypass-rce.md) | `cabinet_calc` 动态 `import()` 正则收紧为 `/\bimport\b/u`，拦截 `\r`/`\u2028`/`\u2029` 与 HTML 注释绕过 | 2026-12-03 |
| [BUG-178](BUG-178-cdp-frozen-journeys-j4-stale-routines-selector.md) | `webui-frozen-journeys.mjs` 与 `routines-panel.ts` 同步为「流程规则 / Flow rules」并精确点击 `[role="switch"]`，`pnpm cdp:journeys` J1–J5 全绿 | 2026-12-03 |
| [BUG-179](BUG-179-open-matter-launders-ifc-taint-bypass.md) | `cabinet_open_matter` 在 `ifc-hooks` 跨席门与 `roster-bridge.openMatter` 继承发起会话/来源文件污点，防绕过 Lite-IFC 审批 | 2026-12-03 |
| [BUG-180](BUG-180-cabinet-general-specialist-launders-ifc-taint.md) | 经 `cabinet-general` 专席同步/异步派单或唤醒时独立检查运行态 `confidentialRead` 与 `untrustedInput` 并向主会话回传与包装不可信回复 | 2026-12-03 |
| [BUG-181](BUG-181-validate-desk-dir-symlink-parent-bypass.md) | `validateDeskDir` 改为递归解析符号链接祖先后再折叠路径，且 `/api/cabinet.seat` 与搬家路径均传入真实 `dataDir` | 2026-12-03 |
| [BUG-182](BUG-182-memory-proposal-and-commitments-routes-symlink-escape.md) | `cabinet.memory-proposal` 与 `cabinet.commitments` 路由全部经 `SafeBoundaryFs` 读写，拒绝符号链接逃逸 | 2026-12-03 |
| [BUG-183](BUG-183-desk-relocation-leaks-sessions-and-schedules-on-abort.md) | `executeDeskRelocation` 为 Phase 1–3 每步失败完整回滚已建会话与日程，并在 Phase 4 并发轮转冲突时走回滚收尾不抛未清理异常 | 2026-12-03 |
| [BUG-184](BUG-184-settle-async-dispatch-wakes-archived-matter.md) | `interruptOpenDispatchesForMatter` 彻底清理收尾映射并标记 `interrupted`，`settleAsyncDispatch` 与 `flushSettlements` 拒绝唤醒已归档专事 | 2026-12-03 |
| [BUG-185](BUG-185-matter-seen-stamps-updated-at-corrupts-pending-items.md) | 分离专事 `lastSeenAt` 与 `pendingAnsweredAt`：`/api/cabinet.matter seen` 不再篡改 `updatedAt`，`reconcileActiveMatters` 严格维护待拍板与已确认交付合同态 | 2026-12-03 |
| [BUG-186](BUG-186-inbox-watcher-duplicates-arrivals-on-file-update.md) | `DeskInboxWatcher.recordFileIfNew` 同相对路径覆盖更新时先替换旧 `'new'` 记录，消除重复到达卡片 | 2026-12-03 |
| [BUG-187](BUG-187-resolve-canonical-lexical-dotdot-symlink-bypass.md) | 重写 `resolveCanonicalSync` 为逐段左向右 `realpathSync.native` / `readlinkSync`（上限 40 层）后处理 `..`，彻底封堵 symlink 后接 `..` 穿孔 | 2026-12-03 |
| [BUG-188](BUG-188-external-tier-grep-glob-shared-reads-confidential.md) | `checkHardGuardSync` 对 `grep`/`glob` 递归搜索工具补全反向包含校验，禁止 `shared/` 与工作台根覆盖机密目录与凭证目录 | 2026-12-03 |
| [BUG-189](BUG-189-verification-trust-zero-unit-rounding-and-sign-bypass.md) | 修复 `verification-trust` 零值舍入 `0亿`/`0万`、补全千分位 `万`/`亿` 变体，并拦截正负号取反与多小数点数字 | 2026-12-03 |
| [BUG-190](BUG-190-document-reader-self-closing-xml-tag-corruption.md) | `document-reader` 用状态机线性 XML 扫描器替换易被 `<w:t/>` 等自闭合标签破坏的正则匹配，保护 `.docx`/`.pptx`/`.xlsx` 提取 | 2026-12-03 |
| [BUG-191](BUG-191-verify-deliverable-eisdir-and-totals-skip.md) | `verify_deliverable` 对缺 `README.md` 目录返结构化失败（不抛 `EISDIR`），且仅传 `totals` 时强制执行 `checkArithmetic` 与正文数字复核 | 2026-12-03 |
| [BUG-192](BUG-192-verify-links-freshness-symlink-escape.md) | `links.ts` 与 `freshness.ts` 改为通过 `resolveCanonicalSync` + `isInsideDir` + `statSync().isFile()` 校验文件边界 | 2026-12-03 |
| [BUG-193](BUG-193-remember-preference-provenance-asymmetry-false-conflict.md) | `findConflictingLine` 在比较旧行与新条目时对称调用 `stripProvenance`，修复重复 `remember_preference` 误判冲突 | 2026-12-03 |
| [BUG-194](BUG-194-consolidate-delete-wipes-siblings-and-inverts-proposals.md) | `consolidate` 删除操作改为精确行匹配防误删兄弟行，`brain-hooks` 将不可信上下文中的删除草稿跳过而不再反转为新增记忆提案 | 2026-12-03 |
| [BUG-195](BUG-195-client-store-refresh-race-and-turn-intent-no-rollback.md) | `CabinetClientStore` 引入单调 `mutationEpoch`/`refreshSeq` 防过期 `refresh()` 覆盖，并为 `setTurnIntent` 补齐失败回滚与错误提示 | 2026-12-03 |
| [BUG-196](BUG-196-depth-toggle-and-hero-deep-desync-from-native-effort.md) | `syncDepthToNative` 拒绝单档/仅 `low` 模型假成功 `deep`，并抽共享助手 `applyTurnIntentWithSync` 由输入框控制条与 Hero 卡片共同调用 | 2026-12-03 |
| [BUG-197](BUG-197-reader-tab-load-source-race-and-stale-deliverable.md) | `reader-tab` 切换交付物即清空旧态并递增 `sourceReqRef` 请求代次，彻底拦截前一份交付物迟到 `readSource` 污染显示 | 2026-12-03 |
| [BUG-198](BUG-198-client-api-non-json-crash-and-validate-unhandled-rejection.md) | `api.ts` 统一 `readJsonPayload` 安全解析响应防非 JSON 网关页爆 `SyntaxError`，并为「校验」按钮补充 `.catch()` 横幅报错 | 2026-12-03 |
| [BUG-199](BUG-199-reader-model-citation-regex-hijacks-domains-and-dots.md) | `reader-model.ts` 收紧引用正则并忽略 URL 与邮箱域名，仅提取真实工作区文件路径/行号引用，保留 `cfo@example.com` 与 `Node.js` 原文 | 2026-12-03 |
| [BUG-200](BUG-200-cabinet-panel-save-file-race-corrupts-dirty-state.md) | `CabinetMainPanel` 保存档案时捕获 `saveKey` 与 `saveContent`，仅当 `fileKeyRef.current === saveKey` 时更新 `savedText`，消除跨文件脏标错乱 | 2026-12-03 |
| [BUG-201](BUG-201-matter-cards-pending-input-key-mismatch.md) | `matter-cards.ts` 改用 `${matter.matterId}:${itemId}` 复合键读写待拍板输入，与 `cards.ts` 保持完全一致 | 2026-12-03 |
| [BUG-202](BUG-202-composer-controls-model-directories-hmr-leak.md) | `registerComposerControls` 在插件上下文销毁/HMR 重载时注册清理句柄重置 `modelDirectories` 单例引用 | 2026-12-03 |
| [BUG-203](BUG-203-session-views-stale-error-notice-across-sessions.md) | `CabinetProgressView` 与 `CabinetMemoryView` 在 `[sessionId]` 变更时立刻清除前序 `err` / `notice` 横幅 | 2026-12-03 |
| [BUG-204](BUG-204-session-recall-launders-tainted-general-session.md) | `session_recall` 结合静态 `agentPreset` 与运行态 `host.taint.effective()` 共同判污，阻止受污染 `cabinet-general` 会话检索洗白 | 2026-12-03 |
| [BUG-205](BUG-205-dsh-wrapper-breaks-plugin-subcommand-with-overlay.md) | `tools/dev/dsh.mjs` 对 `dsh plugin ...` 子命令跳过 dev overlay `--patch` 注入 | 2026-12-03 |
| [BUG-206](BUG-206-narrow-viewport-cab-grid-and-memory-hub-overflow.md) | `chrome/theme.ts` 与 `memory-hub-panel.ts` 收敛窄视口网格最小宽度与长词换行，消除 `.dsha-cab-grid`/`.dsha-mem-item` 横向溢出 | 2026-12-03 |
| [BUG-207](BUG-207-bootstrap-crashes-on-null-json-manifest.md) | `bootstrap.mjs` 抽出 `inspectProfileManifest` 将 `null` / 非对象 JSON 原始值判为损坏并自愈重建 profile，且复用单次解析结果 | 2026-12-03 |
| [BUG-208](BUG-208-wait-for-session-turn-unfiltered-approval-asked.md) | `waitForSessionTurn` 借助 `hasOtherOpenDispatch` 识别先发队列轮次，屏蔽先发轮次的 `turn/start`/`approval/asked`/`turn/end` 防误劫持 | 2026-12-03 |
| [BUG-209](BUG-209-matter-pending-items-invisible-inside-matter.md) | 专项「进展与成果」顶卡内嵌 `renderMatterPendingBlock`，顶栏 `待你拍板` 徽章可点击直切并定位答复 | 2026-12-04 |
| [BUG-210](BUG-210-matter-header-title-loss-and-overlap-with-right-reader.md) | 移除专项顶栏冗余「我的幕僚」按钮，`.titleRow` 容器查询收敛窄屏返回钮并保障标题最小可读宽度零重叠 | 2026-12-04 |
| [BUG-211](BUG-211-archived-matter-click-desyncs-workspace-and-matters-json.md) | 新增 `/api/cabinet.matter` `action: 'reopen'` 同步解档 `matters.json` 与 DSH 会话，点击前置校验并捕获缺失会话异常 | 2026-12-04 |
| [BUG-212](BUG-212-alt-meta-n-shortcut-creates-orphan-session-invisible-in-board.md) | 客户端 `ctx.effect` 注册 `window` capture `keydown` 拦截 `session.new` 快捷键导向主场并聚焦输入框（HMR 严格卸载） | 2026-12-04 |
| [BUG-213](BUG-213-footer-utility-badge-occludes-icon.md) | `.dsha-nav-badge` 定位外移至图标右上外缘（`left: 100%`），宽/窄双态与 15×15 SVG 零交叠并保留 J4 计数 | 2026-12-04 |
| [BUG-214](BUG-214-collapsed-rail-drops-matter-alert-and-silently-truncates-items.md) | 窄栏超出 6 项追加 `+N` 展开按钮 `dsha-rail-overflow`，专项顶栏收起态补显其余待拍板提醒胶囊 | 2026-12-04 |
| [BUG-215](BUG-215-legacy-brand-and-engineering-jargon-leftovers-across-ui.md) | 工作区名统一为「私人幕僚台」（向后兼容「高管幕僚台」），客户端全量消除工程代号与旧术语 | 2026-12-04 |
| [BUG-216](BUG-216-deliverable-free-delivered-matter-downgraded-to-active.md) | `resolveDeliveredStatus` 保留无待审目录的显式定稿 `delivered` 专项，不再被强降为 `turned` | 2026-12-04 |
| [BUG-217](BUG-217-matter-progress-tab-duplicates-archive-button-without-toast.md) | 移除专项「进展与成果」页内重复 `dsha-view-close-matter`，统一由 `archiveMatterWithToast` 驱动顶栏/看板归档并弹 Toast | 2026-12-04 |
| [BUG-218](BUG-218-specialist-1v1-session-loses-sidebar-orientation.md) | 后台幕僚 1v1 直连会话同步激活底部「幕僚」按钮与 `data-dsha-surface="specialist"`，恢复空间归属定位 | 2026-12-04 |
| [BUG-219](BUG-219-lobby-native-user-questions-blind-to-unmounted-matters.md) | 客厅原生 `userQuestions` 桥接对未挂载专项永久失明，且 `submitNativeQuestions` 吞错并丢失多选/自定义输入 | 2026-12-04 |
| [BUG-220](BUG-220-action-board-hides-topic-fork-sessions-and-breaks-search.md) | 左栏行动看板替换 `WorkspaceBrowser` 后，`分支会话`/分话题成无入口孤岛且 `Alt+Cmd+K` 搜索失效 | 2026-12-04 |
| [BUG-221](BUG-221-collapsed-rail-overlaps-footer-utilities-on-short-viewport.md) | 左栏收起窄轨 `.dsha-board-rail` 缺少滚动约束，矮视口下 `+N` 溢出钮与底部「记忆 / 规矩」按钮物理重叠 | 2026-12-04 |
| [BUG-222](BUG-222-reopen-matter-without-deliverables-stuck-active-forever.md) | `reopenMatter` 将无交付物归档专项错置为 `status: 'active'` 且永久卡死「办理中」 | 2026-12-04 |
| [BUG-223](BUG-223-editing-primary-seat-preset-strips-primary-and-dispatch.md) | 编辑主理人席位切换能力档位时剥离 `primary: true` 且清零 `canDispatch`，导致全幕僚团彻底丧失调度能力 | 2026-12-04 |
| [BUG-224](BUG-224-native-archive-shortcut-desyncs-matter-status.md) | 通过原生快捷键 `Alt+Cmd+A` 归档专项会话后，`matters.json` 仍停留在活跃态导致双面割裂 | 2026-12-04 |
| [BUG-225](BUG-225-alt-meta-n-intercepts-when-modal-open.md) | `Alt+Cmd+N` 拦截在弹窗打开时仍强制切回主场，留下悬空错位弹窗 | 2026-12-04 |
| [BUG-226](BUG-226-cabinet-panel-unsaved-file-lost-on-sidebar-nav.md) | 「我的幕僚 → 档案与冲突」编辑 `USER.md`/`SOUL.md` 有未保存修改时，点左栏或主场导航直接无提示丢弃草稿 | 2026-12-04 |
| [BUG-227](BUG-227-memory-hub-search-skips-alerts-and-duplicates-overdue.md) | 「记忆与成果」搜索框漏筛冲突/待确认提案/到期待复审三区，且逾期承诺在两块列表重复出现 | 2026-12-04 |
| [BUG-228](BUG-228-archive-matter-omits-stop-activity-and-swallows-refusal.md) | `archiveMatterWithToast` 未传 `stopActivity: true` 且吞异常，专项尚有活跃轮次/子代理时归档导致前后端状态脱节 | 2026-12-04 |
| [BUG-229](BUG-229-cabinet-open-matter-renders-duplicate-cards-per-turn.md) | `cabinet_open_matter` 同轮同时渲染 `tool.call.toolview` 与 `conversation.chat.turnTail` 两张重复专项卡片 | 2026-12-04 |
| [BUG-230](BUG-230-collapsed-alert-pill-shows-bare-number-without-tooltip-narrow.md) | 窄屏下专项顶栏 `collapsedPill` 隐藏后缀后只剩无 `title` 提示的孤立数字胶囊 | 2026-12-04 |
| [BUG-231](BUG-231-cabinet-panel-conflict-cards-hardcode-busy-false-causing-409.md) | 「我的幕僚 → 档案与冲突」硬编码 `busy: false`，连击冲突操作并发请求触发 HTTP 409 | 2026-12-04 |
| [BUG-232](BUG-232-memory-hub-whitespace-restate-fakes-success-toast.md) | 「记忆与成果」到期待复审「改口径」提交纯空白内容时假报「已改口径 · 撤销」 | 2026-12-04 |
| [BUG-233](BUG-233-english-locale-leaks-hardcoded-zh-and-fullwidth-punctuation.md) | `/ask`、`/routine` 与流程规则/进展视图在英文模式下仍混出硬编码中文与全角标点 | 2026-12-04 |
| [BUG-234](BUG-234-matter-view-shows-in-conversation-when-pending-question-true.md) | `matterView` 在专项 `pendingQuestion === true` 时仍返回「对话中」蓝标，左栏与顶栏/看板状态撕裂 | 2026-12-04 |
| [BUG-235](BUG-235-session-views-drops-active-dispatches-beyond-last-10.md) | 历史派单超过 10 条后，「进展与成果」丢弃 `activeDispatches` 导致仍在运行/告警的早期派单隐身 | 2026-12-04 |
| [BUG-236](BUG-236-ambient-dock-dispatch-mismatch-conflict-blocking-and-matter-leak.md) | `AmbientDock` 派单条存在双状态错配误删风险、可信冲突被首条不可信冲突堵死，且专事内泄漏全局记忆确认 | 2026-12-04 |
| [BUG-237](BUG-237-pin-memory-action-silently-swallows-errors.md) | 「记住这条」（`pinMemory`）失败时静默吞掉异常，纯工具调用或后端报错后零提示复位 | 2026-12-04 |
| [BUG-238](BUG-238-cabinet-seat-form-drops-unadded-dir-and-leaks-raw-yaml-error.md) | 「我的幕僚」席位表单未点「添加」的授权目录在保存时静默丢失，且非法色值直接暴露英文后端校验原文 | 2026-12-04 |
| [BUG-239](BUG-239-matter-composer-fade-uses-base-bg-and-nav-badge-low-contrast.md) | 专项暖纸面底部输入遮罩仍显冷色底座，且深/浅色 `.dsha-nav-badge` 白色数字与琥珀底对比度不足 | 2026-12-04 |
| [BUG-240](BUG-240-reader-retains-scroll-and-tab-state-across-deliverables.md) | 溯源阅读器切换交付物时保留上一份文档的 `scrollTop` 与窄屏标签页状态 | 2026-12-04 |
| [BUG-241](BUG-241-reader-parser-leaves-broken-zh-citation-parens-and-drops-sections.md) | 溯源阅读器提取引用后残留空中文括号 `（见 ）。`，且「核心结论」等常见章节标题与行内链接未正确解析 | 2026-12-04 |
| [BUG-242](BUG-242-verification-trust-unit-magnitude-bypass-and-unexecuted-script-tick.md) | `documentPrintsNumber` 混淆 `元`/`万`/`亿` 数量级且对未执行随包脚本授予 `host-recomputed` 绿标 | 2026-12-04 |
| [BUG-243](BUG-243-deliverable-verification-slices-figures-at-6-hiding-fabricated-rows.md) | `parseDeliverableVerification` 硬截断 `figures.slice(0, 6)`，第 7 项起伪造数字与关联汇总全失真 | 2026-12-04 |
| [BUG-244](BUG-244-pin-memory-bypasses-poison-guard-mislabels-origin-and-ignores-missing-id.md) | `/api/cabinet.pin-memory` 绕过记忆防投毒校验、将 AI 回复冒标为 `user-explicit` 且忽略父代污点与缺失 `messageId` | 2026-12-04 |
| [BUG-245](BUG-245-reconcile-flips-reused-delivered-matter-back-before-turn-ends.md) | 复用已交付专事追加任务后，`reconcileActiveMatters` 在下一次轮询时立刻把状态翻回 `delivered` | 2026-12-04 |
| [BUG-246](BUG-246-enqueue-conflict-produces-duplicate-ids-after-resolution.md) | `enqueueConflict` 对已解决过的相同矛盾重复入队并生成碰撞的重复 `id` | 2026-12-04 |
| [BUG-247](BUG-247-routine-schedule-sync-skips-updates-orphans-and-ignores-seat-id.md) | `runSyncRoutineSchedules` 不清理空列表残留日程、不更新已改时间的日程，且无视 `routine.seatId` 全挂主理人 | 2026-12-04 |
| [BUG-248](BUG-248-skills-and-soul-instruct-writes-hard-denied-by-host-owned-guard.md) | 内置 Skill 与默认人设指示幕僚直接写 `advisors/<seatId>/MEMORY.md` 与 `shared/commitments.md`，与同步硬守卫冲突 | 2026-12-04 |
| [BUG-249](BUG-249-seat-badge-utf16-slice-splits-emoji-and-ignores-empty-clear.md) | `handlePostSeat` 用 UTF-16 `.slice(0, 4)` 截断复合 Emoji 徽章产生残缺代理对，且编辑清空 `badge` 被静默忽略 | 2026-12-04 |
| [BUG-250](BUG-250-action-board-search-filter-hides-matters-in-collapsed-rail.md) | 行动看板搜索框的过滤关键字在左侧栏折叠成图标轨后继续生效，导致事项圆点与 `+N` 全部隐形 | 2026-12-04 |
| [BUG-251](BUG-251-memory-hub-inline-empty-edit-silently-deletes-bullet.md) | 「记忆与成果」行内编辑清空内容直接提交会无确认静默删除整条记忆且提示「已更新」 | 2026-12-04 |
| [BUG-252](BUG-252-check-citations-ignores-parsed-page-and-section-locators.md) | `checkCitations` 解析了 `#p<N>` 页码与 `#section=<name>` 锚点却从未校验其是否存在 | 2026-12-04 |
| [BUG-253](BUG-253-document-reader-pdf-tj-page-shift-and-xlsx-phonetic-leak.md) | `extractDocumentText` 漏提取 PDF `TJ` 数组、误标压缩流页码并把 XLSX `<rPh>` 拼音拼入单元格 | 2026-12-04 |
| [BUG-254](BUG-254-arithmetic-gate-comma-strip-and-modulo-percentage-mismatch.md) | `evaluateArithmeticExpression` 无差别去逗号误算 `1,2+3=15`，且将 `%` 作取模处理并拒绝 `5%` | 2026-12-04 |
| [BUG-255](BUG-255-source-preview-rejects-hash-line-anchors-and-dumps-binary-xlsx.md) | `/api/cabinet.source` 与 `readCitedSource` 拒绝 `#L<N>` 锚点且直接吐出 `.xlsx` 二进制乱码 | 2026-12-04 |
| [BUG-256](BUG-256-routines-panel-leaks-orphan-session-rpc-error-and-hides-disabled-seat.md) | `RoutinesPanel` 点击已不存在的来源会话泄露内部 RPC 错误，且卡片不识别已禁用席位 | 2026-12-04 |
| [BUG-257](BUG-257-run-routine-now-marks-ok-synchronously-and-counts-dirs-tmp-in-inbox.md) | `runRoutineNow` 未等执行即写死 `lastStatus: 'ok'`，且 `deskInboxFiles()` 把空目录和 `.tmp` 计入收件箱 | 2026-12-04 |
| [BUG-258](BUG-258-consolidate-session-toctou-clobbers-concurrent-memory-edits.md) | `consolidateSessionNow` 在长耗时模型请求前读盘并在返回后盲目回写，存在 TOCTOU 丢更新风险 | 2026-12-04 |
| [BUG-259](BUG-259-in-memory-session-parent-breaks-taint-lineage-across-restarts.md) | `sessionParent` 父子血缘仅存内存且 `agent/created` 监听未判活，宿主重启或热重载后污点继承断裂 | 2026-12-04 |
| [BUG-260](BUG-260-seat-can-consult-allows-dangling-ids-and-tab-switch-drops-draft.md) | `/api/cabinet.seat` 允许写入不存在的 `canConsult` 幽灵席位，且 `CabinetPanel` 切子页签直接丢失未保存草稿 | 2026-12-04 |
| [BUG-261](BUG-261-matter-view-contradictory-warn-style-with-active-label-on-pending-items.md) | `matterView` 对带 `pendingItems` 的 `active` 专事发出自相矛盾的「预警样式 + 执行中标签」 | 2026-12-04 |
| [BUG-262](BUG-262-reader-detaches-section-continuation-lines-and-keeps-scroll-on-same-title.md) | `parseDeliverableSections` 剥离节内非列表续行段落，且 `SourceLinkedReader` 切换同标题交付不重置滚动与页签 | 2026-12-04 |
| [BUG-263](BUG-263-english-routine-i18n-leak-and-ambient-dock-seen-proposals-resurface.md) | 英文界面下例行任务直出中文持久化文案，且 `AmbientDock` 已应用记忆横幅在重挂载后反复重现 | 2026-12-04 |
| [BUG-264](BUG-264-test-runner-live-allow-skip-leaks-to-all-lanes.md) | `checks/test/run.mjs` 在 `--all` / 默认模式下全局泄漏 `live` 车道 `allowSkip`，致 `.skip`/`.todo` 与 0 用例守卫失效 | 2026-12-04 |
| [BUG-265](BUG-265-eval-reflection-valid-json-tautology-false-green.md) | `checks/eval/lib/harness-adapter.mjs` 反思评测 `validJson` 含永真析取，致 `live`/`replay` 模式畸形 JSON 假绿 | 2026-12-04 |
| [BUG-266](BUG-266-dev-instance-print-pid-skips-ownership-check-sigkill.md) | `tools/dev/instance.mjs --print-pid` 未复用 `pidAlive` 归属校验，OS 回收旧 PID 后 `start.sh --fresh` 盲杀无关进程 | 2026-12-04 |
| [BUG-267](BUG-267-probe-service-empty-pid-kills-own-process-group.md) | `probes/cdp/probe-service.mjs` 对空 PID 文件传入 `kill(0, SIGTERM)` 误杀自身进程组且与 `webui-frozen-journeys` 文件名不匹配 | 2026-12-04 |
| [BUG-268](BUG-268-flush-settlements-splice-before-resolve-turns-approval-to-empty-done.md) | `flushSettlements` 在 `await resolveAgent` 前先 `splice` 队头，并发审批放行时错发空正文「已完成」回调而幕僚仍在运行 | 2026-12-04 |
| [BUG-269](BUG-269-flush-settlements-reports-error-dispatch-as-completed.md) | `flushSettlements` 未判别 `live.status === 'error'`，失败或超限中断的子代理派单均向主理人汇报为「已完成」 | 2026-12-04 |
| [BUG-270](BUG-270-cabinet-ask-wait-send-message-swallows-error-and-leaks-running.md) | `cabinet_ask(wait: true)` 在 `sendMessage` 续聊与 `spawn` 激活拒绝分支吞错且永久泄漏 `'running'` 派单记录 | 2026-12-04 |
| [BUG-271](BUG-271-subagent-send-message-overwrites-active-map-and-cold-resume-double-wakes.md) | `cabinet_ask` `subagents.sendMessage` 续聊覆盖 `activeDispatchBySession` 致并发死锁，且 `coldResume` 缺 `delivery: 'caller'` 双重唤醒父专事 | 2026-12-04 |
| [BUG-272](BUG-272-cabinet-ask-wait-root-drops-unwind-callback-and-never-subagent-unwinds.md) | `cabinet_ask(wait: true)` 根会话回落超 90s 展开后丢失回调；且对 `never` 子代理误因 `approval/asked` 提前退出、`ask_user_question` 双倍唤醒 | 2026-12-04 |
| [BUG-273](BUG-273-subagent-start-activation-failure-leaks-dangling-matter-child.md) | `subagents.startActivation` 失败未回滚 `matter.specialistChildren[to]` 与 `subagentSeatBindings`，致专事后续向该席派单永久失效 | 2026-12-04 |
| [BUG-274](BUG-274-is-seat-busy-with-user-races-followup-and-dismiss-leaks-maps.md) | `isSeatBusyWithUser` 同微任务连发 FIFO `cabinet_ask` 误拒 `busy_with_user`；`dismissDispatch` 遗漏清理三张内部派单映射 | 2026-12-04 |
| [BUG-275](BUG-275-parallel-tool-result-clears-pending-question-before-answered.md) | 同轮并发工具调用中任一 `tool/result` 无条件清零 `matter.pendingQuestion`，令未回答的 `ask_user_question` 提前熄灭状态 | 2026-12-04 |
| [BUG-276](BUG-276-routine-weekdays-zero-based-vs-iso-and-partial-delete-orphans.md) | `routines.ts` 按 JS `0..6` 校验 `weekdays` 与 DSH ISO `1..7` 冲突致周日静默丢失，且删改部分定时例程遗留孤儿日程 | 2026-12-04 |
| [BUG-277](BUG-277-rotate-seat-misses-busy-guard-schedule-resync-and-late-callback-fence.md) | `rotateSeat` 缺席位忙碌校验并吞 `WorkspaceActiveSessionError`，轮转/搬家均漏重同步 `scheduleId` 且迟到派单仍唤醒已归档旧主会话 | 2026-12-04 |
| [BUG-278](BUG-278-open-matter-reuse-swallows-resolve-error-and-create-lacks-title-lock.md) | `openMatter` 复用吞掉 `resolveAgent` 失败并覆写并发变更，新建缺按标题互斥锁与失败回滚致重复建事 | 2026-12-04 |
| [BUG-279](BUG-279-close-archive-stale-snapshot-and-reopen-reconcile-rearchive-race.md) | `closeAndArchiveMatter` 8 秒后用旧快照覆写并发更新；`reopenMatter` 先落盘后解档被轮询翻回归档 | 2026-12-04 |
| [BUG-280](BUG-280-reconcile-updated-at-masks-pending-items-and-stale-reply-replays.md) | `reconcileActiveMatters` 借 `updatedAt` 屏蔽磁盘待拍板项，且 `latestMatterReply` 跨轮不清零重播旧内容 | 2026-12-04 |
| [BUG-281](BUG-281-roster-bridge-dispose-leaves-wait-timers-and-settlement-microtasks.md) | 插件卸载/HMR 时未清理 `waitForSessionTurn` 90s 定时器与 `flushSettlements` 微任务，重载后仍在旧实例运行 | 2026-12-04 |
| [BUG-282](BUG-282-external-tier-read-fence-whitelists-control-plane-and-audit-json.md) | `cabinet-external` 读围栏放行 `cabinet.yaml`、`dispatches.json`、`shared/*.json` 与 `audit/` 且不置污点 | 2026-12-04 |
| [BUG-283](BUG-283-handle-conflict-broadcasts-private-memory-deltas-to-external-seats.md) | `handleConflict` 经全局 `memoryDeltas` 向 `cabinet-external` 广播私有顾问记忆，且 `consumeMemoryDeltaForSession` 超 395 字符即永久丢消息 | 2026-12-04 |
| [BUG-284](BUG-284-calc-reads-unbounded-files-before-limit-and-case-sensitive-cred-check.md) | `runOfflineCalc` 先全量 `readFileSync` 入宿主堆再判字节上限，且凭证校验区分大小写、`verify-tool` 传 `dataDir` 越权 | 2026-12-04 |
| [BUG-285](BUG-285-turn-budget-reset-sources-misses-agent-message-and-subagent-settled.md) | `TURN_BUDGET_RESET_SOURCES` 漏收子代理续聊 `'agent-message'` 与 `'subagent-settled'`，致写盘计数跨轮累积提前撞墙 | 2026-12-04 |
| [BUG-286](BUG-286-open-matter-reuse-skips-context-files-confidential-taint.md) | `cabinet_open_matter` 复用已有专事时跳过 `contextFiles` 机密污点检查，新建路径亦忽略席位 `authorizedDirs` | 2026-12-04 |
| [BUG-287](BUG-287-verify-deliverable-dir-mode-follows-symlinked-readme-past-guard.md) | `verify_deliverable` 传目录时在硬守卫之后拼接 `README.md` 并跟随符号链接，外联席可越界嗅探机密标题与占位符 | 2026-12-04 |
| [BUG-288](BUG-288-host-boot-allows-escaped-yaml-dangling-symlink-overwrite-in-seed.md) | `CabinetHostService` 启动在 `bootstrapCabinetHome` 前仅拦截 `'corrupt'` 而放行 `'escaped'`，悬空软链可借模板初始化覆写外部文件 | 2026-12-04 |
| [BUG-289](BUG-289-cabinet-routes-unserialized-rmw-races-overwrite-proposals-conflicts.md) | `cabinet-routes` 提案/冲突/承诺/文件四条路由跨 `await writeBrainFile` 无锁读写改写，并发请求互相覆盖记忆与侧车状态 | 2026-12-04 |
| [BUG-290](BUG-290-handle-commitments-wipes-unstructured-lines-and-strips-before-empty-check.md) | `handleCommitments` 整表重写静默删除 `shared/commitments.md` 中非托管文本行，`<!-- | -->` 逃逸后落盘为空文本且劈裂 Emoji | 2026-12-04 |
| [BUG-291](BUG-291-handle-conflict-fallback-leaks-to-shared-memory-and-skips-url-check.md) | `handleConflict` 失效目标降级写入 `shared/MEMORY.md` 致跨席外泄、未传 `untrustedContext` 放行原始 URL，且 `rewrite` 用子串替换 | 2026-12-04 |
| [BUG-292](BUG-292-seat-update-disabled-preset-orphans-session-and-source-masks-403-as-404.md) | `handlePostSeat` 改停用席位档位泄漏在存会话且无效参数错报 `409`；`/api/cabinet.file` 无大小上限、`/source` 把 `403/400` 吞为 `404` | 2026-12-04 |
| [BUG-293](BUG-293-document-prints-number-matches-leading-group-of-comma-thousands.md) | `documentPrintsNumber` 对无单位整数漏防后随 `,\d` 千分位分组，导致 `"12,345"` 命中 `12` 并获授 `host-recomputed` 绿标 | 2026-12-04 |
| [BUG-294](BUG-294-classify-script-dot-slash-bypasses-arithmetic-gate-on-non-scripts.md) | `classifyScript` 放行任意含 `/` 字符串，`script: './README.md'` 即可完全绕过 `verify_deliverable` 算术复算门 | 2026-12-04 |
| [BUG-295](BUG-295-save-dispatch-and-matters-slice-truncation-evicts-active-records.md) | `saveDispatchRecords` 与 `saveMatters` 按插入顺序 `.slice(-N)` 裁切，超 50 条派单或 200 条事项后从盘静默删掉早期活跃项 | 2026-12-04 |
| [BUG-296](BUG-296-deliverable-contract-misses-bold-status-and-misfires-draft-substrings.md) | `classifyDeliverableText` 不识粗体状态键 `**状态**：已定稿`，`draft` 缺词界误命中 `overdraft` 且 `draft (preview)` 错判为 `review` | 2026-12-04 |
| [BUG-297](BUG-297-extract-pending-items-parses-code-fences-and-checked-boxes.md) | `extractPendingItems` 穿透 Markdown 代码块抓取示例待办，且保留已完成 `- [x]` 复选框作「等你拍板」项 | 2026-12-04 |
| [BUG-298](BUG-298-citations-from-record-rejects-zh-colon-numbered-lists-and-code-fences.md) | `citationsFromRecord` 不认中文冒号 `：` 与序号列表 `1.`、未剥链接标题且穿透代码块栅栏 | 2026-12-04 |
| [BUG-299](BUG-299-xlsx-inline-str-truncation-unescaped-formula-and-corrupt-zip-silent-ok.md) | `extractXlsxLines` 截断多 run 富文本 `inlineStr` 且漏解公式串 `<v>` XML 实体；损坏 ZIP Office 文件静默返 `ok: true` | 2026-12-04 |
| [BUG-300](BUG-300-relocation-skips-disabled-sessions-on-empty-active-and-leaks-deleted-seat.md) | `executeDeskRelocation` 全员停用时跳过清理旧绑定，并发删席时漏检冲突并永久孤立新会话与日程；`executeSeatRotation` 亦未拦停用态 | 2026-12-04 |
| [BUG-301](BUG-301-freshness-uncaught-eacces-crash-and-reader-loads-binary-as-utf8.md) | `checkSourceFreshness` 无 try/catch 遇不可读或删失文件抛出未捕获异常；`readDeliverableBundle` 把二进制文件当 UTF-8 全量读入 | 2026-12-04 |
| [BUG-302](BUG-302-ambient-dock-review-opens-subagent-id-in-workspace-instead-of-right-pane.md) | `AmbientDock` 的「去确认 / Review」按钮把子代理 `childSessionId` 当工作区根会话打开而非右栏 `subagentchat` 分屏 | 2026-12-04 |
| [BUG-303](BUG-303-inbox-watcher-retains-deleted-files-forever-and-masks-watch-errors.md) | `DeskInboxWatcher` 从不剔除已删/移走/置空的 `'new'` 到件，且 `watch` 报错后 `isWatching` 仍假报 `true` | 2026-12-04 |
| [BUG-304](BUG-304-cabinet-panel-save-overwrites-target-with-previous-file-during-load.md) | `CabinetMainPanel` 切换文件后在 `readFile` 在途或失败期间未锁编辑器，点「保存文件」直接用旧文件内容覆写新文件 | 2026-12-04 |
| [BUG-305](BUG-305-memory-views-miss-conflict-resolution-and-style-errors-as-green-ok.md) | `CabinetMemoryView` 与 `MemoryHubPanel` 仅盯 `conflicts.length` 导致外部裁决后正文不刷新，且前者错误提示一律绿底渲染 | 2026-12-04 |
| [BUG-306](BUG-306-markdown-safe-strips-placeholder-angles-in-code-and-reader-dupes-recs.md) | `MarkdownSafe` 跨代码块裸删 `<slug>`/`Array<string>` 尖括号内容；结论无列表时 `fallbackMarkdown` 重复渲染「建议」章节 | 2026-12-04 |
| [BUG-307](BUG-307-matter-cards-renders-interactive-chips-for-legacy-open-questions-then-drops.md) | `CabinetMatterCard` 对 `legacy` 态（`state === 'open'`）原生提问渲染芯片并允许点击「确认决定」，提交后却丢弃用户选择直接跳走 | 2026-12-04 |
| [BUG-308](BUG-308-morning-brief-schedule-at-schema-mismatch-and-routines-deskdir-paths.md) | `morning-brief` 技能用 `at = "09:00"` 引导建每周循环日程触 Schema 错，且多处把 `cabinetHome` 路径当 `deskDir` 相对路径 | 2026-12-04 |
| [BUG-309](BUG-309-hero-starter-draft-guard-blocks-switching-blank-specialist-starters.md) | `createHeroSeatChip` 的 `PRESET_PROMPTS` 遗漏 `SPECIALIST_STARTERS`，空白 1v1 专席点完首张开场卡后再点其他卡直接无响应 | 2026-12-04 |
| [BUG-310](BUG-310-ux-walk-nav-selector-misses-action-board-home-skipping-matter-reader.md) | `webui-ux-walk.mjs` `NAV` 选择器漏匹配行动看板 `dsha-home-anchor`，`url` 模式静默跳过专事/阅读器巡检却报绿，`Undo` 未现亦假通过 | 2026-12-04 |
| [BUG-311](BUG-311-gate-strip-code-comments-corrupts-shell-globs-and-js-regex-quotes.md) | `checks/gates/shared.mjs` `stripCodeComments` 把 `.sh` `/*` 通配符与 JS 正则引号误作注释/字符串，致 Gate 1/2/7b/9/10 局部失明 | 2026-12-04 |
| [BUG-312](BUG-312-sweep-checks-only-top-bucket-mtime-deleting-active-nested-tmp-files.md) | `tools/maintenance/sweep.mjs` `planSweep` 只看目标根文件夹自身 `mtimeMs`，POSIX 下刚写入的深层子文件被 `pnpm sweep --apply` 误删 | 2026-12-04 |
| [BUG-313](BUG-313-cdp-driver-orphans-chrome-helpers-and-ignores-boot-timeout.md) | `probes/cdp/cdp-driver.mjs` 未建独立进程组强杀遗留 Chrome 子进程、异常退出泄漏目录与进程且无视 `bootTimeoutMs` | 2026-12-04 |
| [BUG-314](BUG-314-diagnose-core-fails-on-symlinked-desk-dropping-topic-roots.md) | `diagnose-core.mjs` 未对 `deskDir` 规范化 `realpath`，macOS `/tmp` 等软链工作台导致挑错会话桶并丢弃全部分话题根会话 | 2026-12-04 |
| [BUG-315](BUG-315-self-containment-gate-misses-dynamic-import-require-and-reexports.md) | `self-containment.mjs` 包外逃逸漏查动态 `import()`/`require()`/`import '...'`；`DSH_NAMED_IMPORT` 漏查 `export { ... } from` 重导出 | 2026-12-04 |
| [BUG-316](BUG-316-relocate-and-day0-boot-timers-leak-on-unmount-and-hijack-active-session.md) | `CabinetMainPanel` 搬家订阅/定时器与 `maybeFocusPrimaryOnDay0` 重试定时器无卸载清理且可能抢回启动期用户已切会话 | 2026-12-04 |
| [BUG-317](BUG-317-handle-inbox-ignores-routine-seat-id-and-skips-run-history.md) | `POST /api/cabinet.inbox` 拆解来件无视匹配例程的 `seatId` 且不更新例程运行历史状态 | 2026-12-04 |
| [BUG-318](BUG-318-diagnostics-command-hides-corrupt-stores-and-marks-matters-unbound.md) | `/cabinet-diagnostics` 对损坏的 `conflicts`/`proposals` 文件报 `0`，且 `taint` 将活跃专事标作 `current-unbound` 并遗漏子代理 | 2026-12-04 |
| [BUG-319](BUG-319-memory-hub-lacks-busy-ref-uncaught-undo-and-drops-unsaved-source-on-esc.md) | `MemoryHubPanel` 缺同步 `busyRef` 防双击、`Undo` 回调未捕错覆盖中间编辑，且 `Escape` 或切编辑卡静默丢失源码草稿 | 2026-12-04 |
| [BUG-320](BUG-320-alt-meta-n-focuses-unmounting-dom-and-keyboard-brand-bypasses-home.md) | `Alt+Cmd+N` `queueMicrotask` 聚焦在卸载中的旧输入区；桌面非 Mac 键盘 `Tab+Enter` 激活左栏品牌按钮时绕过回家新建幽灵会话 | 2026-12-04 |
| [BUG-321](BUG-321-install-hooks-matches-missing-release-bootstrap-instead-of-package-root.md) | `install-hooks.mjs` 监听不存在的 `tools/release/bootstrap.mjs` 路径，致改动真安装器 `packages/dsh-smart-assistant/bootstrap.mjs` 时跳过发包门禁 | 2026-12-04 |
| [BUG-344](BUG-344-check-relative-links-fails-line-suffix-skips-titles-and-4backtick-fence.md) | `checkRelativeLinks` 把带 `:L<n>` 行号的链接误报为缺失，且跳过带标题属性链接并被 4 反引号代码块提前闭合 | 2026-12-04 |
| [BUG-345](BUG-345-memo-gate-prefix-matches-negated-headings-and-breaks-4backtick-fence.md) | `checkDecisionMemo` 前缀匹配将否定章节误判为达标，且 4 反引号代码块提前闭合导致示例 TODO 误报 | 2026-12-04 |
| [BUG-346](BUG-346-citations-from-record-fails-inline-links-and-backticks.md) | `citationsFromRecord` 无法提取带前置说明的行内引用与反引号定位符 | 2026-12-04 |
| [BUG-347](BUG-347-async-atomic-write-missing-mkdir-throws-enoent.md) | 异步 `atomicWriteFile` 未创建父目录，新目录首次落盘直接抛 `ENOENT` | 2026-12-04 |
| [BUG-348](BUG-348-memory-guard-zero-width-bypass-and-200line-cap-blocks-replace.md) | `normalizeMemoryBullet` 未剥离零宽字符致注入/外链绕过，且 `applyMemoryBullet` 在满 200 行时阻断原地替换 | 2026-12-04 |
| [BUG-349](BUG-349-frozen-prompt-snapshot-tail-slice-drops-soul-and-commitments.md) | `buildFrozenPromptSnapshot` 整串尾部硬截断，合法 `USER.md` 可将席位 `SOUL.md` 与 `commitments.md` 全部裁光 | 2026-12-04 |
| [BUG-350](BUG-350-cabinet-file-skips-user-md-cap-and-allows-corrupting-commitments.md) | `POST /api/cabinet.file` 对 `USER.md` 漏检 200 行/25 KB 上限且允许任意文本覆盖损坏 `shared/commitments.md` | 2026-12-04 |
| [BUG-351](BUG-351-cross-seat-leak-aws-pii-keys-and-guard-misses-terminal-workflow-mcp-args.md) | `evaluateCrossSeatTransfer` 漏放 AWS/OpenAI 新密钥与身份证手机号到外联席，且 `guard.ts` 漏挡 `terminal_open`/`workflow` 与非 `url` 浏览器参数 | 2026-12-04 |
| [BUG-352](BUG-352-routines-accepts-invalid-times-weekday8-and-blank-cron.md) | `routines.ts` 放行非法 `daily.time`（`"25:99"`）、越界 `weekday: 8` 与纯空白 `cron` | 2026-12-04 |
| [BUG-353](BUG-353-turn-intent-allows-specialist-session-and-self-delegation.md) | `POST /api/cabinet.turn-intent` 允许无派单权的幕僚会话与主理人自指派设置 `delegateSeatId` | 2026-12-04 |
| [BUG-354](BUG-354-deliverable-route-silently-swallows-corrupt-verification-json.md) | `GET /api/cabinet.deliverable` 静默吞掉损坏的 `verification.json` 异常并返回无核验的 HTTP 200 | 2026-12-04 |
| [BUG-355](BUG-355-commitments-coerces-negative-nan-days-and-answer-pending-accepts-archived.md) | `cabinet.commitments` 把负数和非数字 `days` 强行顺延 1 天，且 `answer-pending` 对已归档无待决项专事仍回 200 | 2026-12-04 |
| [BUG-356](BUG-356-markdown-safe-ignores-sibling-relative-and-hash-anchor-links.md) | `MarkdownSafe` 强制路径含 `/` 且仅认 `:L<n>`，导致同目录相对链接与 `#L<n>`/`#p<n>` 引用不可点击 | 2026-12-04 |
| [BUG-357](BUG-357-xlsx-extractor-drops-uncached-formula-cells-shifting-columns.md) | `extractXlsxLines` 跳过无缓存 `<v>` 值的公式单元格导致后续列整体左移错位 | 2026-12-04 |
| [BUG-358](BUG-358-single-slot-toast-clobbers-messages-and-drops-when-primitive-missing.md) | `primitives.ts` 单槽位 `toastState` 覆盖连续通知且缺少原生 `Toast` 原语时全量静默丢失提示 | 2026-12-04 |
| [BUG-359](BUG-359-schedule-rotation-revives-expired-oneshot-schedules-and-allows-negative-every.md) | `toScheduleCreatePayload` 将已过期或损坏的一次性日程重新钳回「5 秒后立刻执行」，且放行负数 `everySeconds` | 2026-12-04 |
| [BUG-360](BUG-360-authorized-dirs-unrestricted-and-guard-allows-gh-config-and-env.md) | `parseAuthorizedDirs` 放行任意高敏目录，且授权覆盖 `userHome` 后 `guard.ts` 允许读取 `.config/gh` 令牌与 `.env` | 2026-12-04 |
| [BUG-361](BUG-361-deliverable-contract-misclassifies-negated-draft-prose-as-draft.md) | `classifyDeliverableText` 对已定稿文档里的否定或历史「非 draft」字样误判为 `'draft'` | 2026-12-04 |
| [BUG-362](BUG-362-manifest-allows-duplicate-disabled-primary-and-desk-allows-userhome-ancestor.md) | `validateCabinetManifest` 放行失效 `primary`/幽灵 `canConsult`，且 `validateDeskDir` 放行 `userHome` 祖先目录 | 2026-12-04 |
| [BUG-363](BUG-363-composer-depth-toggle-clicks-on-unsupported-models-and-desyncs-from-native.md) | 输入栏「快答/深想」切换器在无推理模型上可点报错，且原生思考深度变更不同步回 UI 状态 | 2026-12-04 |
| [BUG-364](BUG-364-reader-handoff-8raf-race-stale-cache-and-savefile-skips-refresh.md) | `openDeliverableInReader` 8 帧超时会错开到旧会话或漏开，且 `store.saveFile` 绕过变更锁导致状态陈旧 | 2026-12-04 |
| [BUG-365](BUG-365-gate-15-closable-regex-misses-inline-blockquote-status.md) | Gate 15 `^可关闭：\s*是$` 正则不匹配 issue 卡真实行内状态行格式 | 2026-12-04 |
| [BUG-366](BUG-366-shipped-package-readme-links-outside-tarball-docs.md) | 随包分发的 `packages/dsh-smart-assistant/README.md` 存在指向仓内 `../../docs/testing.md` 的相对链接 | 2026-12-04 |
| [BUG-367](BUG-367-verification-trust-checks-hijack-host-recomputed.md) | `parseDeliverableVerification` 允许席位自写 `checks[]` 与同名标签劫持 `host-recomputed` 绿标 | 2026-12-05 |
| [BUG-368](BUG-368-xlsx-sparse-cells-and-self-closing-si-shift.md) | `extractXlsxLines` 遇稀疏/自闭空单元格整体左移错列，且自闭 `<si/>` 导致 `sharedStrings` 下标整体错位 | 2026-12-05 |
| [BUG-369](BUG-369-verify-deliverable-relative-symlink-uses-process-cwd.md) | `verify_deliverable` 对相对路径与目录软链用 `process.cwd()` 做 `lstatSync`，绕过 BUG-287 软链拦截 | 2026-12-05 |
| [BUG-370](BUG-370-document-prints-number-unicode-negative-and-scale-spoof.md) | `documentPrintsNumber` 误认 Unicode/会计括号负号与复合量词（`5万3千`/`100千`/`12.5e3`）为正精确值 | 2026-12-05 |
| [BUG-371](BUG-371-citations-and-reader-truncate-large-binary-docs-falsely.md) | `checkCitations` 与 `readCitedSource` 静默截断超限二进制文档，导致合法引用误报失败且返回 `truncated: false` | 2026-12-05 |
| [BUG-372](BUG-372-cross-matter-and-lobby-taint-contamination-via-lazy-parent.md) | `resolveLazyParent()` 将专事 `originSessionId` 当父会话，致单专事机密/外源污点反染主场与全部兄弟专事 | 2026-12-05 |
| [BUG-373](BUG-373-verify-deliverable-shared-workspace-bypasses-external-fence.md) | `verify_deliverable` 传 `workspace: "<cabinetHome>/shared"` 可绕过 `cabinet-external` 机密库与控制面读围栏 | 2026-12-05 |
| [BUG-374](BUG-374-confidential-taint-misses-other-seat-dirs-and-sessions.md) | `confidentialRead` 污点漏追他席 `authorizedDirs`、`advisors/<sealed>/` 与 `<dshHome>/sessions/`，致机密数据无审批直出外联席 | 2026-12-05 |
| [BUG-375](BUG-375-remember-preference-unserialized-rmw-and-provenance-bypass.md) | `remember_preference` 缺 `withBrainWriteLock` 串行锁致并发覆盖丢写，且 `provenance` 绕过注入与外链守卫 | 2026-12-05 |
| [BUG-376](BUG-376-consolidate-clean-turn-skips-normalize-memory-bullet.md) | 干净轮后台巩固 `consolidate.ts` 未经 `normalizeMemoryBullet` 校验，可写入多行标题与提示注入进冻结系统提示 | 2026-12-05 |
| [BUG-377](BUG-377-cabinet-ask-spawn-and-wait-error-sticks-matter-active.md) | `cabinet_ask` 派生失败与 `wait: true` 报错路径致专事 `matters.json` 永久卡死在 `active` 并残留幽灵 `linkedDispatchIds` | 2026-12-05 |
| [BUG-378](BUG-378-matter-turn-end-ignores-pending-answered-at-resurrecting-items.md) | `handleMatterTurnEnd` 与 `syncMatterFromDispatch` 忽略 `pendingAnsweredAt`，导致主人已拍板的 `pendingItems` 复活并永久锁死 | 2026-12-05 |
| [BUG-379](BUG-379-toggle-routine-swallows-schedule-create-error-and-hhmm-mismatch.md) | `toggleRoutine` 与 `runSyncRoutineSchedules` 吞掉真实 `ctx.schedule.create` 失败（含 `HH:mm` 格式不兼容），虚假返回 HTTP 200 `ok: true` | 2026-12-05 |
| [BUG-380](BUG-380-toggle-disabled-seat-leaves-native-schedules-armed.md) | `POST /api/cabinet.seat` 停用席位（`toggle-disabled`）不清理已挂到该席位的原生 `ctx.schedule` 例程 | 2026-12-05 |
| [BUG-381](BUG-381-seat-preset-rollback-binds-sealed-spec-to-external-session.md) | `handlePostSeat` 切档轮转失败后 `restoreSeatSpec` 把旧 `cabinet-sealed`/`confidential` 写回已绑定 `cabinet-external` 的新会话 | 2026-12-05 |
| [BUG-382](BUG-382-active-routine-run-scalar-map-clobbers-concurrent-runs.md) | `activeRoutineRunBySession` 标量 Map 覆盖同席位并发/排队例程，致先发起例程永久卡在 `running`（及普通轮次误结案） | 2026-12-05 |
| [BUG-383](BUG-383-memory-hub-wipes-file-on-load-failure-or-race.md) | `MemoryHubPanel` 在 `loadFilesMap` 读失败或未就绪时提交快记/编辑会清空 `USER.md` / `shared/MEMORY.md` 并弹绿标 | 2026-12-05 |
| [BUG-384](BUG-384-reader-and-markdown-safe-drop-hash-locators.md) | `SourceLinkedReader` 与 `MarkdownSafe` 丢弃/剥离 `cabinet-core` 已支持的 `#L` / `#p` / `#page=` / `#section=` 引文定位符 | 2026-12-05 |
| [BUG-385](BUG-385-matter-card-native-questions-allows-empty-multiselect-and-double-submit.md) | `MatterCard` 内联 `ui-user-questions` 允许 `multiSelect` 空选提交，且不检查 `inbox` 排队态致二次点击触发 `REPLY_QUEUED` | 2026-12-05 |
| [BUG-386](BUG-386-composer-controls-no-native-rollback-and-late-bind-miss.md) | `composer-controls` 在 `/api/cabinet.turn-intent` 失败时不回滚原生 `reasoningEffort`，且漏订晚绑定 `modelDirectories` | 2026-12-05 |
| [BUG-387](BUG-387-hero-seat-unmount-deletes-specialist-surface-attr.md) | `CabinetHeroSeat` 首条消息卸载时删除 `data-dsha-surface="specialist"`，破坏活 1v1 专席会话表面态 | 2026-12-05 |
| [BUG-388](BUG-388-morning-brief-skill-instructs-hhmm-rejected-by-schedule.md) | `morning-brief` 技能指令要求模型传 `HH:mm`（`'09:00'`），遭 `@deepseek-ai/dsh-schedule` `invalid_rule` 硬拒 | 2026-12-05 |
| [BUG-389](BUG-389-bootstrap-workspace-flag-silently-ignored-by-cabinet-host.md) | `bootstrap.mjs --workspace <dir>` / `ASSISTANT_WORKSPACE` 被 `cabinet-host` 静默忽略，`deskDir` 仍落在 `<home>/cabinet/desk` | 2026-12-05 |
| [BUG-390](BUG-390-shipped-headless-docs-omit-root-plane-isolation.md) | 随包与发行手册中的 Headless 安装指引遗漏根平面裁剪，致按手册安装的 Headless 实例以无约束编码代理启动 | 2026-12-05 |
| [BUG-391](BUG-391-diagnose-session-lookup-skipped-when-desk-bucket-exists.md) | `diagnose-core.mjs` 在 `<deskDir>` 桶存在时跳过全部桶扫描，致 `pnpm diagnose --session <id>` 对 Headless 与搬迁前会话退出 2 | 2026-12-05 |
| [BUG-392](BUG-392-turn-intent-guidance-dropped-on-step1-and-sticks-delegate.md) | `agent/pre-step` 扫描 `ownEvents()` 导致首步与单步轮次漏注 `[Turn Intent Guidance]` 且 `delegateSeatId` 卡死在服务端与 UI | 2026-12-05 |
| [BUG-393](BUG-393-matter-card-inline-user-questions-dead-in-live-web.md) | Web 实机下主场事项卡内联 `ui-user-questions` 芯片与「前往专项作答」按钮完全失效 | 2026-12-05 |
| [BUG-394](BUG-394-source-linked-reader-hides-seat-declared-warning-when-rows-empty.md) | `SourceLinkedReader` 在 `verificationRows` 为空时隐藏 `seat-declared` 降级警告与 `trustReason` | 2026-12-05 |
| [BUG-395](BUG-395-brand-button-click-bypasses-home-guard-spawns-orphan-session.md) | 点击左上角「私人幕僚台」品牌按钮空白区绕过回主场拦截，误建空白分话题会话 | 2026-12-05 |
| [BUG-396](BUG-396-leaked-workspace-shortcuts-archive-primary-seat-lockout.md) | 原生 `ui-workspace` 快捷键泄漏，按 `Alt+⌘A` / `⌘⇧A` 会将主理人或专席归档并导致无法恢复的锁死 | 2026-12-05 |
| [BUG-397](BUG-397-cold-start-restore-race-strands-user-on-blank-topic.md) | 冷启动/新浏览器/刷新场景下首屏恢复竞态将用户丢进空白「分话题」Hero，且空白未绑定会话污染左栏列表 | 2026-12-05 |
| [BUG-398](BUG-398-background-polling-stops-on-panels-and-specialist-chats.md) | 切换到管理面板（幕僚/记忆/规矩/自动化任务）或 1v1 专席后，全站状态轮询彻底停摆，左栏看板与角标永久冻结 | 2026-12-05 |
| [BUG-399](BUG-399-store-mutation-epoch-drops-overlapping-refresh.md) | `CabinetClientStore.trackMutation` 与 `mutationEpoch` 会静默丢弃并发 `refresh()` 响应，导致面板永久陈旧或 `loading` 卡死 | 2026-12-05 |
| [BUG-400](BUG-400-matter-archive-double-rpc-flash-and-reopen-race.md) | 事项顶栏「✓ 办完归档」触发双重归档闪现空白 Hero/可能滞留，且已归档事项恢复打开缺导航竞态保护 | 2026-12-05 |
| [BUG-401](BUG-401-memory-hub-verbatim-badge-contradicts-why-detail.md) | 「记忆与成果」对无逐字原话的记忆误贴绿色「你的原话」标签，与「为什么记这个」展开文案直接自相矛盾 | 2026-12-05 |
| [BUG-402](BUG-402-memory-hub-search-clear-button-stretches-half-width.md) | 「记忆与成果」搜索框输入字符后，`.dsha-search-box > *` 将清除按钮（×）拉伸占满一半宽度 | 2026-12-05 |
| [BUG-403](BUG-403-concurrent-native-toasts-portal-overlap-blocking-undo.md) | 并发触发多条原生 Toast 时全部 Portal 重叠在同一坐标（`top: 40px; left: 50%`），遮挡报错并阻塞「撤销」操作 | 2026-12-05 |
| [BUG-404](BUG-404-title-cluster-overflow-hidden-clips-subagent-header-actions.md) | 事项顶栏 `[class*="titleCluster"]:has(.dsha-matter-back) { overflow: hidden }` 在窄屏或展开右栏时静默裁切原生子代理透视按钮 | 2026-12-05 |
| [BUG-405](BUG-405-hero-starter-cards-hardcoded-3col-crushed-narrow-viewport.md) | 开屏起手卡 `.dsha-hero-cards` 写死 3 列无响应式折行，窄屏或展开右栏时卡片被挤成 ~90px 竖条 | 2026-12-05 |
| [BUG-406](BUG-406-cabinet-pages-ignore-macos-frame-top-clearance.md) | 一级管理页（我的幕僚/记忆与成果/流程规则）漏接 `--dsh-frame-top-clearance`，在 macOS 折叠侧栏下与红绿灯及顶栏按钮重叠 | 2026-12-05 |
| [BUG-407](BUG-407-english-locale-leaks-hardcoded-chinese-and-slugs.md) | 切换为英文界面（`locale: en`）后多处核心交互面泄漏硬编码中文或内部 slug，违背双语自由切换契约 | 2026-12-05 |
| [BUG-408](BUG-408-seat-dir-picker-fallback-overwrites-desk-relocation-path.md) | 「我的幕僚」新增/编辑席位表单中的「选目录」Web 回退路径在页面底部错位展开，点选目录反倒篡改「工作台搬家」路径 | 2026-12-05 |
| [BUG-409](BUG-409-deliverable-host-receipt-broken-on-multifile-and-verify-json.md) | 多文件交付包及含 `verification.json` 的交付包会丢失宿主机械复核凭证，误降级为「席位自报」且默认打开附录而非 `README.md` | 2026-12-05 |
| [BUG-410](BUG-410-source-linked-reader-wipes-deliverable-on-reload.md) | 右栏「溯源阅读」打开交付物后刷新页面（F5），阅读内容被清空为空占位提示 | 2026-12-05 |
| [BUG-411](BUG-411-open-deliverable-silently-fails-on-unvisited-session.md) | 点击未访问过会话的交付物卡片时，`openDeliverableInReader` 触发竞态静默吞错，右栏阅读器完全打不开 | 2026-12-05 |
| [BUG-412](BUG-412-citations-with-spaces-or-parens-mangled-to-404.md) | 含空格、`%20` 或括号的业务文件引用在「溯源阅读」中被截断成必然 404 或降级为不可点纯文本 | 2026-12-05 |
| [BUG-413](BUG-413-source-reader-never-scrolls-to-highlighted-line.md) | 「溯源阅读」点击引用行号（`:L120-L125`）从不自动滚动定位到高亮行，且办公文档行号重复拼接 `L1: L1:` | 2026-12-05 |
| [BUG-414](BUG-414-disabled-seat-routine-lies-primary-runs-while-deleting-schedule.md) | 已停用专席的定时流程在界面谎称「已开启 / 主理人代管」，后端却静默删除定时任务永不执行 | 2026-12-05 |
| [BUG-415](BUG-415-archived-seat-session-permanently-breaks-1v1-direct-and-reconcile.md) | 席位会话一旦被原生归档，「我的幕僚」的「1v1 直连 / 回到主场对话」即永久失效且重启无法自愈 | 2026-12-05 |
| [BUG-416](BUG-416-memory-hub-silent-overwrite-and-cross-file-forget.md) | 「记忆与成果」存在两处静默数据损毁：整文件无版本校验覆盖丢失新记忆，且「别记」跨文件前缀误删错文件条目 | 2026-12-05 |
| [BUG-417](BUG-417-depth-toggle-split-brain-highlights-deep-while-host-forces-low.md) | 输入栏「快答 / 深想」与原生模型选择器分裂——默认会话高亮「深想」却被宿主降档至 `low` 且点击「深想」完全无响应 | 2026-12-05 |
| [BUG-418](BUG-418-turn-intent-delegate-stolen-on-non-user-steps.md) | 输入栏单次「幕僚点将」与「深想」指引会在非用户步骤（Step 2+ / 后台回流）被偷消费，或在请求中断重试后永久失效 | 2026-12-05 |
| [BUG-419](BUG-419-timed-ask-user-question-timeout-prematurely-clears-pending.md) | 定时 `ask_user_question` 超时转入 `continued` 时，宿主误把问题当「已回答」清空 `pendingQuestion` 并错误恢复委派状态 | 2026-12-05 |
| [BUG-420](BUG-420-answering-matter-pending-items-snaps-back-to-pending-confirm.md) | 点击事项「全部按默认确认」或回复最后一条待定项后，2 秒内轮询又把事项弹回「待你拍板」且问题列表为空 | 2026-12-05 |
| [BUG-421](BUG-421-memory-proposal-confirm-bypasses-conflict-and-overwrites.md) | 确认待定记忆提案（`POST /api/cabinet.memory-proposal`）绕过冲突检测与不可信双确认，直接静默覆盖既有长期规矩 | 2026-12-05 |
| [BUG-422](BUG-422-pin-memory-404-on-cold-forked-and-422-on-markdown-links.md) | 对话句尾「记住这条」在冷/已归档/分支前回复上误报 404，且含 Markdown 链接的外联会话回复直接报 422 英文生错 | 2026-12-05 |
| [BUG-423](BUG-423-progress-view-leaks-global-data-across-sessions-and-stale-commitments.md) | 「进展与成果」伴随视图破坏会话与密级隔离（向专事/1v1 专席/临时会话泄漏全局机密交付与收件箱）且承诺待办永不随刷新更新 | 2026-12-05 |
| [BUG-424](BUG-424-cabinet-ask-card-stuck-working-on-errors-and-older-dispatches.md) | 对话流中 `cabinet_ask` 卡片在所有委派报错、专席繁忙或超过最近 10 条历史记录后永久显示「◉ 幕僚办理中」 | 2026-12-05 |
| [BUG-440](BUG-440-dev-instance-ignores-browser-color-scheme.md) | dev 实例被 profile 里的 `ui-theme.preference: light` 固定成浅色而不跟随浏览器深浅色；修复为 preflight 校验 boot 主题契约并打一行 `theme:`、`pnpm start` 交接块同步显示「外观：跟随浏览器 / 固定 X」 | 2026-12-05 |
| [BUG-441](BUG-441-hard-guard-misses-skills-and-empty-knowledge-dirs.md) | `checkHardGuardSync` 补保护 `<cabinetHome>/skills/**`、`advisors/*/skills/**` 与空知识库写围栏，并支持按会话精确放行 `allowedAttachmentPaths` | 2026-12-06 |
| [BUG-442](BUG-442-skill-provider-no-hot-reload-invalid-name-and-tier-bypass.md) | `skill-provider` 接入 `control.invalidate()` 热刷新、校验 `SKILL_NAME` 单条容错、`<dataDir>/skills/` 统一按档位过滤并三处同步 `cordis/headless` patch | 2026-12-06 |
| [BUG-443](BUG-443-kb-index-fts5-tf-loss-and-64kb-preview-clamp.md) | `index-engine` 保留 FTS5 词频（TF）、改调 `extractDocumentLines` 升级章节分块与 0-Token L1 骨架（schema v2 自动重建）并诚实标记扫描 PDF | 2026-12-06 |
| [BUG-444](BUG-444-subagent-seats-miss-b8-memory-deltas.md) | `brain-hooks` `bindPreStepDelta` 放行 V5 预绑定专席子代理并初始化基线 rev 避免 Turn 1 重复注入 | 2026-12-06 |
| [BUG-445](BUG-445-paused-schedule-duplicate-and-orphan.md) | `schedule-helpers`/`routine-coordinator`/`seat-lifecycle` 统一扫描并原地恢复/清理/迁移 DSH 0.2.2 `paused` 定时任务，消除重复创建与孤儿残留 | 2026-12-06 |
| [BUG-446](BUG-446-sync-agent-effort-self-lockout.md) | `roster-bridge` 配对识别宿主自写 `effort-override` + `model/selection` 解除席位推理档位自锁，并联动席位更新路由即时生效 | 2026-12-06 |
| [BUG-447](BUG-447-permission-slash-command-leak-and-probe-false-green.md) | `cordis.patch.yml` 禁用宿主 `permission` 移除 `/permission` 泄漏并登记台账，修复 `webui-ux-walk` 斜杠菜单正则假绿 | 2026-12-06 |
| [BUG-448](BUG-448-eval-sdk-engine-leaks-root-coding-tools.md) | `checks/eval` `sdk` 引擎剥离根平面编程/外网/办公工具对齐 `web-app` 三档隔离，并兼容 `24,390` 千分位逗号（live `sealed-must-call-cabinet-calc` 3/3 绿） | 2026-12-06 |
| [BUG-449](BUG-449-ssrf-ipv6-transition-prefixes.md) | `cabinet-core` `ssrf.ts` 补齐 IPv6 过渡前缀（NAT64 / 6to4 / SIIT / Teredo / 文档段）与字面量 `198.18.0.0/15` / TEST-NET 拦截 | 2026-12-06 |
| [BUG-450](BUG-450-idle-turned-matters-shown-as-in-progress.md) | 左侧动作板不再把空闲 `turned` 专事归入「办理中」，收敛为「已交卷（N 份成果 / 已回复 · 可归档）」并与顶栏中性状态对齐 | 2026-12-07 |
| [BUG-451](BUG-451-deliverable-dir-hijacked-by-later-matter.md) | `MatterCoordinator.dirOwners` 升级为派单/会话直接归属 + 日期护栏分层裁决，剔除后建专事对历史交付目录的抢占并恢复原主归属 | 2026-12-07 |
| [BUG-452](BUG-452-stale-and-closed-items-stuck-in-awaiting-decision.md) | 交付契约识别关档/作废与 `delivered` 终态，`extractPendingItems` 跳过关档与已拍板子块，`mergePendingItems` 在重读活交付物时收敛清掉过时与历史脏项 | 2026-12-07 |
| [BUG-453](BUG-453-narrow-drawer-dialog-bypasses-shortcuts.md) | `brand-and-home` 与 `geometry-invariants` 忽略关闭态 `[inert]` 窄屏抽屉残留 `role="dialog"` 恢复全套快捷键护栏，`action-board` 按 `Alt+⌘K` 自动展开抽屉并聚焦事项搜索框 | 2026-12-07 |
| [BUG-454](BUG-454-developer-tools-switch-leaks-in-022-locales.md) | 通过原生 `settings.general.item` 同 `id: 'developer-tools'` 低优先级遮蔽（`priority: -10`）替代脆性中/英 CSS，跨 8 国语言彻底隐藏开发者开关且 HMR 卸载可还原 | 2026-12-07 |
| [BUG-455](BUG-455-non-zh-022-locales-fallback-to-chinese.md) | `resolveProductLang` 改为仅空白与 `zh*` 归中文，其余 DSH 0.2.2 语言（`de`/`ja`/`fr`/`es`/`ru`/`pt`/`en` 等）统一回退国际通用英文 | 2026-12-07 |
| [BUG-456](BUG-456-message-branch-button-bypasses-fork-isolation.md) | `theme-styles` 用跨语言结构选择器隐藏回复工具条中 `[data-slot="conversation.chat.assistant-actions"] + button` 分支按钮，堵住绕过专事与席位分叉隔离的入口 | 2026-12-07 |
| [BUG-457](BUG-457-lobby-hero-clipped-at-top-on-short-viewport.md) | `theme-styles` 对首屏滚动容器覆盖 `justify-content: safe center` 与上下安全内边距解决 `720×450` 顶边不可逆裁切，并在 `geometry-invariants` 固化 `heroBrandTopClip` 守卫 | 2026-12-07 |
| [BUG-458](BUG-458-english-companion-tabs-truncated-at-88px.md) | `theme-styles` 将会话顶栏页签文字上限由 88px 放宽至 148px（窄屏 112px），消除英文 `Progress & Files` 与 `Memory & Rules` 在宽屏下的恒定截断 | 2026-12-07 |
| [BUG-459](BUG-459-message-feedback-otel-leak-on-sealed-seats.md) | `cordis.patch.yml` 禁用 `message-feedback` 与 `ui-message-feedback` 并同步登记 `product.md` 覆盖台账，消除离线机密席及全部回复的赞/踩与外部对话日志遥测弹窗 | 2026-12-07 |
| [BUG-460](BUG-460-header-context-menu-bypasses-seat-matter-isolation.md) | `brand-and-home` 捕获阶段拦截会话顶栏 `header[data-window-drag]` 的 `contextmenu` 与 `Shift+F10`/`ContextMenu` 键，堵住右键归档主理人锁死与分叉离线机密席的绕行口 | 2026-12-07 |
| [BUG-461](BUG-461-automations-new-task-spawns-unbound-temp-chat.md) | `brand-and-home` 拦截原生「自动化任务」`+ 新建` 与下拉首项「通过对话创建」并路由回私人主理人聚焦输入，杜绝孤儿临时会话泄漏且完整保留「手动创建」表单 | 2026-12-07 |
| [BUG-462](BUG-462-routine-starter-dead-when-empty-and-english-slash-copy.md) | `composer-controls` 放开空例程 `/routine` 弹窗提供直达「流程规则」引导项解决第 3 张起手卡死点，`roster.ts` 收敛 `/routine` 为简洁中英双语说明 | 2026-12-07 |
| [BUG-463](BUG-463-ephemeral-right-guide-files-leak-and-branch-gap.md) | `reader-tab` 临时对话右栏引导页移除工作区文件入口改为回主理人，`theme-styles` 修正分割线变量为 `--dsw-alias-border-l3` 并用 `> button ~ button` 加固中断与无槽位回合的分支隐藏 | 2026-12-07 |
| [BUG-464](BUG-464-automations-active-filter-tab-hijacked-by-new-btn-guard.md) | `brand-and-home` 将「自动化任务」新建拦截限定于含 `button[aria-haspopup="menu"]` 的分裂按钮组，恢复「已开启」状态筛选标签正常切换 | 2026-12-07 |
| [BUG-465](BUG-465-mod-p-file-search-bypasses-ephemeral-isolation.md) | `brand-and-home` 在临时对话下捕获拦截 DSH 0.2.2 全局文件搜索快捷键 `Alt+⌘P` / `⌘P` 并提示切回主理人或专事，守住临时对话隔离 | 2026-12-07 |
| [BUG-466](BUG-466-matter-and-manual-schedules-missing-and-raw-utc.md) | `state-and-seat` 将活跃专事、分话题及 DSH 0.2.2 手动 `target.kind="new"` 定时提醒归集到主席位并附 `sessionId`/`scopeTitle`/`targetKind`，客户端 `fmtScheduleAt` 统一本地化 ISO UTC 并精准打开右栏详情或原生自动化任务 | 2026-12-07 |
| [BUG-467](BUG-467-specialist-composer-hides-effort-without-depth-toggle.md) | `theme-styles` 用 `[data-composer-card]:has([data-testid="dsha-input-depth-toggle"])` 限定原生推理深度标签隐藏，恢复 1v1 专席与临时对话原生深度可见性 | 2026-12-07 |
| [BUG-468](BUG-468-external-seat-dir-classification-state-dom-desync.md) | `cabinet-panel` 切至 `cabinet-external` 时同步重置目录密级状态与已有目录为 `internal` 并在添加/提交双处夹紧，消除状态与下拉显示脱节 | 2026-12-07 |
| [BUG-469](BUG-469-add-seat-empty-submit-blames-hidden-seat-id.md) | `cabinet-panel` 调整 `submitDraft` 校验顺序优先校验可见必填项「显示名」，消除空表单提交报错指向折叠隐藏「席位 ID」的困惑 | 2026-12-07 |
| [BUG-470](BUG-470-memory-hub-manual-entries-missing-forget-button.md) | `memory-hub-panel` 为全部已加载记忆行（含手动/快速记住与内建条目）提供一键「别记」按钮并接入 `saveWithUndo` 撤销 Toast | 2026-12-07 |
| [BUG-471](BUG-471-focus-ring-clipped-in-action-board-and-reader-tabs.md) | `theme-styles` 为 `.dsha-board-scroll` 补齐四边安全内边距并为 `.dsha-reader-tab:focus-visible` 采用 `outline-offset:-2px` 内收焦点环，消除裁切 | 2026-12-07 |
| [BUG-472](BUG-472-reader-parses-horizontal-rule-as-clickable-dead-fact.md) | `reader-model` 剥离 YAML frontmatter 与 Markdown 分隔线（`---`/`***`/`___`），`source-linked-reader` 将无引用事实渲染为非交互 `<div>` 并在全无引用时隐藏点击提示 | 2026-12-07 |
| [BUG-473](BUG-473-untrusted-conflict-accept-dead-end-across-three-surfaces.md) | `cards.ts` 统一 `openUntrustedConflict`，`AmbientDock`、`TA 记得的` 与「原始档案」面对外源冲突改为「前往核对」并一键跳转「记忆与成果」二次风险确认（零直写） | 2026-12-07 |
| [BUG-474](BUG-474-routines-delete-no-confirmation-next-to-run.md) | `routines-panel` 为流程规则「删除」接入原生 `NModal` 二次确认弹窗，防止紧邻「立即试跑」误触导致永久删毁规则 | 2026-12-07 |
| [BUG-475](BUG-475-action-board-empty-search-blank-no-feedback.md) | `action-board` 与 `theme-styles` 在零匹配搜索时渲染「没有匹配的事项或分话题」空态与一键「清空搜索」按钮 | 2026-12-07 |
| [BUG-476](BUG-476-memory-hub-quick-bar-crushes-input-on-mobile.md) | `theme-styles` 增加 `@container (max-width:560px)` 规则令 `.dsha-quick-bar` 自动换行且输入框 `flex:1 1 200px`，`390×844` 实测输入宽度恢复至 `292px` 且零横向溢出 | 2026-12-07 |
| [BUG-477](BUG-477-session-reference-bypasses-external-seat-isolation.md) | `ifc-hooks` 经 `ctx.inject(['sessionReferenceResolver'])` 拦截 DSH 0.2.2 `@session` `listCandidates`/`prepare` 并落盘 Lite-IFC `hard-deny` 审计，堵住跨席与临时对话隔离绕过且 HMR-safe 卸载恢复 | 2026-12-07 |
| [BUG-478](BUG-478-orphaned-growth-proposals-badge-mismatch-and-dead-end.md) | `memory-hub-panel` 补齐 `dsha-memhub-growth` 待批准进修提案区与统一 `NRiskConfirm` 外源二次风险确认，`ambient-dock` 外源提案改为「前往核对」直达记忆与成果 | 2026-12-07 |
| [BUG-479](BUG-479-raw-file-save-and-sibling-actions-lack-sync-busy-lock.md) | `primitives` 抽取同步单飞锁 `useBusyLock()`，统一接入「原始档案」保存及伴生页签/卡片/顶栏归档/成长卡，双击并发零 `HTTP 409` | 2026-12-07 |
| [BUG-480](BUG-480-seat-form-auth-dir-validation-bypass-and-collapsed-error.md) | `cabinet-panel` 为授权目录添加与提交补齐绝对路径/`~/` 前缀和去重校验，高级区字段报错自动展开 `<details>` 并本地化 `Invalid authorizedDirs.` | 2026-12-07 |
| [BUG-481](BUG-481-overdue-restate-inline-editor-missing-save-cancel-buttons.md) | `memory-hub-panel` 为逾期承诺「改口径」行内编辑器接入 `saveBarUi`，补齐显式保存/取消按钮与快捷键提示 | 2026-12-07 |
| [BUG-482](BUG-482-skills-editor-discards-dirty-draft-and-submits-empty-400.md) | `memory-hub-panel` 为打法库编辑器补齐空白正文拦截与脏草稿追踪，取消/切打法/切页签均经 `saveBarUi` 二次确认防静默丢失 | 2026-12-07 |
| [BUG-483](BUG-483-mobile-crushes-kb-search-and-routine-title-inputs.md) | `theme-styles`/`memory-hub-panel`/`routines-panel` 引入 `.dsha-kb-search` 与 `.dsha-in-title` 恢复移动端输入宽度（实测 `229px`/`299px`），并纳入 `geometry-invariants` 移动端输入巡检 | 2026-12-07 |
| [BUG-484](BUG-484-routine-slash-command-locale-leak-and-isolation-bypass.md) | `roster.ts` 将 `/routine` 收紧为按主表面根代理注册并统一纯英文宿主说明，`composer-controls` `available` 同步锁定 `isPrimarySurfaceSession` | 2026-12-07 |
| [BUG-485](BUG-485-english-reader-malformed-verification-cjk-leak.md) | `reader-model` 扩充 `VERIFY_META_EN` 覆盖全部 11 类宿主降级原因并加非中文 CJK 兜底，`growth-routes` 按文件名语言分流 `打法`/`Playbook` 后缀 | 2026-12-07 |
| [BUG-486](BUG-486-chinese-seat-form-english-enums-and-picker-cancel-false-error.md) | `cabinet-panel` 补齐推理深度与目录密级中文映射并修正 `pickDirectory -> null` 取消静默收口，仅在不可用/异常时降级目录浏览 | 2026-12-07 |
| [BUG-487](BUG-487-fallback-overlays-missing-drag-exclude-and-dead-dsw-token.md) | `primitives` 为降级 `NMenu`/`NModal`/`Toast` 补齐 `data-window-drag-exclude`，`theme-styles` 将 `.dsha-toast-fb` 死令牌 `--dsw-bg-elevated` 替换为真实 DSH 0.2.2 令牌 | 2026-12-07 |
| [BUG-488](BUG-488-per-seat-memory-silent-error-and-closed-details-probe-false-red.md) | `memory-hub-panel` 将席位专属记忆升级为显式加载/报错/重试状态机并联动刷新，`geometry-invariants`/`explore-kit` `isVisible()` 排除闭合 `<details>` 内部隐藏子节点 | 2026-12-07 |
| [BUG-490](BUG-490-file-card-focus-ring-clipped.md) | 交付文档卡片焦点环被 `overflow:hidden` 裁切，键盘用户看不见当前选中项 | 2026-12-08 |
| [BUG-491](BUG-491-reader-fact-focus-lost-on-activation.md) | 右栏溯源阅读点击/回车「事实」后按钮卸载，焦点掉到 `<body>`，来源证据无焦点与播报 | 2026-12-08 |
| [BUG-492](BUG-492-raw-file-editor-unlabeled-and-no-focus-ring.md) | 「原始档案编辑」主 `<textarea>` 无无障碍名且 `:focus{outline:none}`，键盘与读屏无法识别 | 2026-12-08 |
| [BUG-493](BUG-493-desk-path-input-unlabeled.md) | 工作台路径输入没有 label / aria / placeholder，误改一个字即可触发全席搬家 | 2026-12-08 |
| [BUG-494](BUG-494-authorized-dir-remove-unlabeled.md) | 席位授权目录的 ✕ 删除按钮无 `aria-label`，读屏无法区分要删哪一条 | 2026-12-08 |
| [BUG-495](BUG-495-routine-form-controls-unlabeled.md) | 「新建规则」两个 `select` 与三个 `input` 无可访问名称，保存失败只有 toast 无字段级提示 | 2026-12-08 |
| [BUG-496](BUG-496-per-seat-memory-select-unlabeled.md) | 「按席位查看专属记忆」下拉无名称，唯一入口对读屏不可解释 | 2026-12-08 |
| [BUG-497](BUG-497-hand-rolled-tabs-missing-keyboard-contract.md) | 记忆与阅读器手写 `role="tab"` 缺少方向键、roving tabindex 与 `tabpanel`，ARIA 语义名不副实 | 2026-12-08 |
| [BUG-498](BUG-498-error-banners-not-live-and-unassociated.md) | 错误横幅不是 live region，保存失败不播报；字段也没有 `aria-invalid`/`aria-describedby` | 2026-12-08 |
| [BUG-499](BUG-499-pending-option-chips-no-selection-state.md) | 「等你拍板」选项 chip 没有 `aria-pressed`/radio 语义，预选推荐项对读屏不可见 | 2026-12-08 |
| [BUG-500](BUG-500-header-pending-jump-loses-focus.md) | 头部「N 项等你拍板」按钮切 tab 后不移动焦点，键盘/读屏用户得到一次“死点击” | 2026-12-08 |
| [BUG-501](BUG-501-archived-toggle-inert-while-searching.md) | 搜索态下「已归档」折叠按钮 `aria-expanded` 恒为 true 且点击 no-op | 2026-12-08 |
| [BUG-502](BUG-502-raw-file-read-failure-no-retry.md) | 原始档案读取失败后没有面板内重试，页面刷新也不重发，编辑器永久禁用 | 2026-12-08 |
| [BUG-503](BUG-503-menu-action-errors-invisible-and-poll-erased.md) | 会话菜单动作失败只写 `store.setError`，非「我的幕僚」页不可见且被下一轮 poll 抹掉 | 2026-12-08 |
| [BUG-504](BUG-504-right-guide-false-empty-on-state-failure.md) | 右栏「成果速览」在 state 加载失败时显示“暂无交付”假空态，唯一重试静默 | 2026-12-08 |
| [BUG-505](BUG-505-memory-conflict-accept-read-failure-unhandled.md) | 采纳记忆冲突后的 `readFile` 失败无 catch，冲突已落盘但无提示、卡片不消失且产生未处理拒绝 | 2026-12-08 |
| [BUG-506](BUG-506-cross-matter-pill-never-visible.md) | 跨事项「N 件其他事项等你拍板」胶囊被永久 `display:none` 隐藏，生产环境没有解隐信号 | 2026-12-08 |
| [BUG-507](BUG-507-zh-ui-raw-english-host-errors.md) | zh-CN 界面直接显示宿主英文错误（409/400），`fmtErr` 只映射了两类网络/会话错误 | 2026-12-08 |
| [BUG-508](BUG-508-orphaned-matter-seen-before-session-check.md) | 孤儿未读事项点击先 `markMatterSeen` 再判会话存在，失败时吞掉唯一未读信号 | 2026-12-08 |
| [BUG-509](BUG-509-inline-memory-edit-index-drift.md) | 行内/原文记忆编辑按捕获的行号写回，轮询刷新缓冲区后可能改错行 | 2026-12-08 |
| [BUG-510](BUG-510-seat-edit-overwrites-capabilities.md) | 编辑任意席位会整体覆盖 capabilities，静默删除 disableNativeTools / sessionRecall / calc / modelHint / maxTokens | 2026-12-08 |
| [BUG-511](BUG-511-desk-relocate-same-path-rotates-seats.md) | 「切换并搬家」在路径未改（仍是当前工作台）时仍轮转全部席位并归档旧会话，然后报告成功 | 2026-12-08 |
| [BUG-512](BUG-512-deliverable-card-kicks-out-of-panel.md) | 点击交付文档卡打开右栏阅读器后焦点掉到 `<body>`，键盘用户失去阅读上下文 | 2026-12-08 |
| [BUG-513](BUG-513-reader-two-column-on-mobile.md) | 右栏阅读器在 <768px 被宿主自动全屏后仍用 2 列，390px 下每列仅 171.5px 且页签消失 | 2026-12-08 |
| [BUG-514](BUG-514-reader-stale-source-and-bundle-loss.md) | 阅读器切换文件后仍显示上一份文件的原文行号/高亮；单文件读取失败会清空整个 bundle | 2026-12-08 |
| [BUG-515](BUG-515-last-memory-entry-cannot-be-removed.md) | 对最后一条记忆点「别记」必然 400（USER.md cannot be empty），用户无法删除第一条偏好 | 2026-12-08 |
| [BUG-516](BUG-516-raw-file-save-409-no-reload.md) | 原始档案保存遇 409 file_modified 后没有重新载入/合并路径，重复保存永远 409 | 2026-12-08 |
| [BUG-517](BUG-517-bulk-default-discards-typed-answers.md) | 「全部按默认确认」丢弃用户已输入的逐项答复，直接按默认提交 | 2026-12-08 |
| [BUG-518](BUG-518-archive-session-failure-swallowed.md) | 「办完归档」吞掉 archiveSession 失败并仍 toast 成功，事项已关闭但会话未归档 | 2026-12-08 |
| [BUG-519](BUG-519-skills-false-empty-and-count-mismatch.md) | 「打法库」加载中/失败/搜索无匹配都显示「暂无打法条目」，标题计数与列表不一致 | 2026-12-08 |
| [BUG-520](BUG-520-kb-search-stale-hits-and-busy.md) | 「资料库」试搜结果不随查询失效：旧命中挂在新关键词下，busy 时按试搜/回车静默无反应 | 2026-12-08 |
| [BUG-521](BUG-521-routine-custom-id-hidden-and-focus-noop.md) | 新建规则的自定义 ID 校验失败时字段藏在折叠 `<details>` 里，focus 静默 no-op | 2026-12-08 |
| [BUG-522](BUG-522-routing-hint-clear-ignored.md) | 清空「何时请托（路由提示）」后保存被静默忽略，旧路由提示仍生效 | 2026-12-08 |
| [BUG-523](BUG-523-routine-schedules-misattributed-and-disarmed.md) | 「流程规则」把规则自己的 [Routine] 定时项列成主理人提醒，原生暂停/删除后规则仍显示已启用但永不触发 | 2026-12-08 |
| [BUG-524](BUG-524-routine-switch-disabled-seat-inverted.md) | 负责席位已停用时，规则开关恰好变为可点且语义反转：显示关、名为「暂停」、点击却报「已开启」 | 2026-12-08 |
| [BUG-525](BUG-525-audit-log-time-enums-truncation.md) | 审计流水只显示时分秒、渲染原始英文枚举，并静默截断为最近 40 条 | 2026-12-08 |
| [BUG-526](BUG-526-binary-source-truncation-silent.md) | 右栏原文行号对二进制文档的 truncated 窗口静默截断，尾部行无声消失 | 2026-12-08 |
| [BUG-527](BUG-527-memory-action-names-identical.md) | 记忆列表每行的「改 / 别记 / 为什么记这个」名称完全相同，读屏无法分辨操作哪条 | 2026-12-08 |
| [BUG-528](BUG-528-memory-parser-frontmatter-corruption.md) | 记忆列表把 YAML frontmatter/编号列表当普通条目，按行号删除会破坏文档结构 | 2026-12-08 |
| [BUG-529](BUG-529-memory-tab-switch-keeps-scroll.md) | 「记忆与成果」切 tab 不归零滚动，切到短分区时直接落在底部 | 2026-12-08 |
| [BUG-530](BUG-530-untrusted-memory-proposal-one-click.md) | 未可信来源的记忆提案点击「确认记住」直接写入长期记忆，缺少冲突/进修已有的二次风险确认 | 2026-12-08 |
| [BUG-531](BUG-531-growth-prune-mislabelled-as-kb-ingest.md) | 瘦身/退役提案被渲染成「📚 资料入库 / 确认存入」，点击却删除技能文件 | 2026-12-08 |
| [BUG-532](BUG-532-skills-editor-drops-tier-and-tool-metadata.md) | 「微调」技能会重写 SKILL.md，静默丢掉 metadata.tiers / requires-tools / invocation 开关 | 2026-12-08 |
| [BUG-533](BUG-533-reader-deliverable-failure-keeps-old-facts.md) | 切换交付失败时阅读器保留上一份文档的 facts/核验表/原文，只换标题 | 2026-12-08 |
| [BUG-534](BUG-534-kb-search-primary-only.md) | 资料库列出所有席位的集合，但试搜只查主理人席位的集合，返回假 0 命中 | 2026-12-08 |
| [BUG-535](BUG-535-desensitized-export-not-desensitized.md) | 「脱敏导出」只脱敏 token/邮箱/三类绝对路径，客户金额/PII/席位私有打法原样导出 | 2026-12-08 |
| [BUG-536](BUG-536-keyo-guard-kills-native-open-local.md) | 桌面上 ⌘⌥O / Ctrl+Alt+O 被插件拦截并提示“去我的幕僚管理工作台”，宿主原生“用本机应用打开”失效 | 2026-12-08 |
| [BUG-537](BUG-537-hardcoded-font-stack-ignores-host.md) | Cabinet 全部表面硬编码字体栈，宿主设置的自定义正文/代码字体不生效 | 2026-12-08 |
| [BUG-538](BUG-538-busy-lock-drops-focus.md) | useBusyLock 在异步动作开始时禁用当前按钮，键盘焦点掉到 body | 2026-12-08 |
| [BUG-539](BUG-539-header-pending-dead-in-more-menu.md) | 窄屏/视图被收进 More 菜单时，头部「N 项待拍板」按钮静默无效 | 2026-12-08 |
| [BUG-540](BUG-540-board-search-close-drops-focus.md) | 关闭左栏搜索（Esc 或“清空搜索”）后焦点掉到 body | 2026-12-08 |
| [BUG-541](BUG-541-ask-timeout-rendered-as-approval.md) | cabinet_ask 等待超时/中断被工具卡渲染成「⚠ 待你确认」，点进去无事可批 | 2026-12-08 |
| [BUG-542](BUG-542-dispatch-timeout-stuck-running.md) | 派发等待超时/中断后记录永久停在 running，dock 与头部无限“幕僚办理中” | 2026-12-08 |
| [BUG-543](BUG-543-dispatch-error-shown-running.md) | status:error 的派发在事项交接轨显示「进行中 / Running」 | 2026-12-08 |
| [BUG-544](BUG-544-rotated-session-treated-ephemeral.md) | 席位轮转/工作台搬家后，旧篇章被当成「临时对话 · 不写入长期记忆」 | 2026-12-08 |
| [BUG-545](BUG-545-ambient-dock-not-live.md) | 唯一告警面 ambient dock 不是 live region，新待办/待确认不播报 | 2026-12-08 |
| [BUG-546](BUG-546-confidential-shared-knowledge-readable.md) | 外联/内部席可 read/grep/glob 到 shared/knowledge 下的机密集合 | 2026-12-08 |
| [BUG-547](BUG-547-ingest-drops-confidential-label.md) | 目标 knowledge 目录已有 index.yaml 时，ingest_knowledge 静默保留旧 classification，机密文档降级为 internal | 2026-12-08 |
| [BUG-548](BUG-548-seat-yaml-cabinet-split-brain.md) | 席位保存失败回滚只写 cabinet.yaml，seat.yaml 仍是新值；重启后失败修改复活 | 2026-12-08 |
| [BUG-549](BUG-549-soul-routing-edit-not-live.md) | 编辑 SOUL.md/何时请托/可咨询席位后，活会话仍用冻结 charter，却提示“已在下轮生效” | 2026-12-08 |
| [BUG-550](BUG-550-dispatch-circuit-breaker-drops-result.md) | 连续自动唤醒第 4 次时，已完成的派发结果被永久丢弃，界面仍显示 done | 2026-12-08 |
| [BUG-551](BUG-551-capability-edit-not-live.md) | 编辑席位文件写入/会话召回/calc 后，活 Agent 的 schema/execute 仍是旧能力 | 2026-12-08 |
| [BUG-552](BUG-552-new-session-binds-tier-defaults.md) | 新会话在 seat→session 绑定前绑定能力，使用档位默认而非席位声明 | 2026-12-08 |
| [BUG-553](BUG-553-disable-native-tools-silent.md) | disableNativeTools 对 preset 层工具静默无效，prompt 却删掉了工具描述 | 2026-12-08 |
| [BUG-554](BUG-554-headless-persona-promises-tools.md) | headless 人格声称可委托财务核算/创建日程，但 headless 组合没有 cabinet_ask/cabinet_calc/schedule | 2026-12-08 |
| [BUG-555](BUG-555-morning-brief-requires-remember-on-non-primary.md) | morning-brief 技能要求非主理人秘书调用 remember_preference，但该工具只挂主理人 | 2026-12-08 |
| [BUG-556](BUG-556-seat-save-generic-validation.md) | 席位保存把 canConsult 未知席位等字段错误折叠成通用“请检查输入项”，用户无法定位 | 2026-12-08 |
| [BUG-557](BUG-557-stale-selected-default-breaks-new-chat.md) | 安装/升级后 profile 仍保留被禁用的 selectedDefault，点原生“新会话”永远失败 | 2026-12-08 |
| [BUG-558](BUG-558-memory-refresh-failure-silent.md) | 记忆与成果刷新失败无任何提示，页面继续显示旧数据 | 2026-12-08 |
| [BUG-559](BUG-559-progress-memory-load-silent.md) | 进展与成果的承诺/记忆文件读取失败静默为空，无错误与重试 | 2026-12-08 |
| [BUG-560](BUG-560-commitments-future-items-no-actions.md) | 承诺待办里未到期的承诺没有任何改口径/延期/作废入口 | 2026-12-08 |
| [BUG-561](BUG-561-skills-last-seat-checkbox-noop.md) | 共享技能取消最后一个席位勾选被静默忽略，复选框弹回 | 2026-12-08 |
| [BUG-562](BUG-562-skills-export-empty-success.md) | 脱敏导出在 markdown 为空时仍 toast“已生成脱敏打法包”，界面无内容 | 2026-12-08 |
| [BUG-563](BUG-563-board-search-unlabeled.md) | 左栏事项搜索输入只有 placeholder，无可访问名称 | 2026-12-08 |
| [BUG-564](BUG-564-file-select-unlabeled.md) | 原始档案文件选择 select 无可访问名称 | 2026-12-08 |
| [BUG-565](BUG-565-audit-table-nowrap-overflow.md) | 审计流水前四列 nowrap 且 table-layout:fixed，长字段覆盖详情列 | 2026-12-08 |
| [BUG-566](BUG-566-schedule-aggregation-cap-8.md) | 每个席位的日程聚合静默截断到 8 条，无 +N 或提示 | 2026-12-08 |
| [BUG-567](BUG-567-directory-browser-cap-8.md) | 目录浏览器只渲染前 8 个条目，无搜索/更多，无法选择第 9 个目录 | 2026-12-08 |
| [BUG-568](BUG-568-routine-schedule-chip-noop.md) | 定时提醒 chip 找不到 session 时静默 return，点击完全无反应 | 2026-12-08 |
| [BUG-569](BUG-569-schedule-list-failure-empty.md) | 日程服务读取失败时 state 聚合返回空日程，UI 显示“没有提醒” | 2026-12-08 |
| [BUG-570](BUG-570-cabinet-view-switch-focus-lost.md) | 切换幕僚台视图（审计/原始档案/画廊）后键盘焦点掉到 body，滚动位置也不重置 | 2026-12-09 |
| [BUG-571](BUG-571-seat-form-invalid-focus-and-misapplied-aria.md) | 席位保存失败不聚焦首个错误字段，且 aria-invalid 被错误地挂在显示名/原始档案上 | 2026-12-09 |
| [BUG-572](BUG-572-seat-auth-dir-controls-unlabeled.md) | 席位授权目录行的路径、访问模式、密级三个控件没有可访问名称 | 2026-12-09 |
| [BUG-573](BUG-573-seat-form-open-no-focus-scroll.md) | 从席位菜单打开编辑/克隆/新增表单后不聚焦、不滚动，表单出现在当前视口上方 | 2026-12-09 |
| [BUG-574](BUG-574-audit-table-scroll-and-header-semantics.md) | 审计表横向滚动容器不可键盘访问，表头无 scope/caption/可访问名称 | 2026-12-09 |
| [BUG-575](BUG-575-reader-verification-table-semantics.md) | 阅读器核验表没有表头，通过/失败只靠加粗+颜色 | 2026-12-09 |
| [BUG-576](BUG-576-memory-tablist-inside-tabpanel.md) | 记忆与成果的 tablist 被渲染在它控制的 tabpanel 内部，aria-controls/labelledby 自指 | 2026-12-09 |
| [BUG-577](BUG-577-conflict-proposal-actions-identical-names.md) | 多条记忆冲突/待确认提案的操作按钮可访问名称完全相同，无法区分作用于哪条 | 2026-12-09 |
| [BUG-578](BUG-578-ambient-dock-live-region-granularity.md) | ambient dock 整个可交互容器是 role=status，且内部嵌套 role=alert，导致重复/噪声播报 | 2026-12-09 |
| [BUG-579](BUG-579-board-search-toggle-state.md) | 左栏搜索按钮没有 aria-expanded/aria-controls，且输入后再次点击变成静默 no-op | 2026-12-09 |
| [BUG-580](BUG-580-knowledge-mount-boundary-dead.md) | 知识 mount / authorizedDirs 的敏感根围栏是死代码，外席可通过 kb_search 索引 $HOME 凭据 | 2026-12-09 |
| [BUG-581](BUG-581-authorized-dirs-symlink.md) | 授权目录保存词法路径不 realpath，一个指向 $HOME 的符号链接把席位围栏放大到整个主目录 | 2026-12-09 |
| [BUG-582](BUG-582-relocate-same-path-server.md) | desk relocate 服务端没有同路径 no-op 守卫，API/重试/~/ 变体可让全部席位轮转并归档旧会话 | 2026-12-09 |
| [BUG-583](BUG-583-deskdir-two-owners.md) | deskDir 在 config/env 与 cabinet.yaml 有两个所有者，搬家后重启/下一次提交会被旧值覆盖 | 2026-12-09 |
| [BUG-584](BUG-584-audit-jsonl-unbounded.md) | 审计 JSONL 无轮转，且每次 state 轮询都整文件 readFileSync+split，文件无界增长并阻塞宿主 | 2026-12-09 |
| [BUG-585](BUG-585-corrupt-conflicts-empty.md) | conflicts.json / memory-proposals.json 损坏时被当作“没有待裁决”，安全队列静默消失 | 2026-12-09 |
| [BUG-586](BUG-586-bootstrap-profile-delete.md) | bootstrap 为修复损坏/移动 manifest 直接 rm -rf 整个 profile，连同用户 cordis.patch.yml 与 config | 2026-12-09 |
| [BUG-587](BUG-587-packlock-corrupt-resurrect.md) | .pack-lock.json 损坏被当成空锁且不修复，升级后已删除席位可复活 | 2026-12-09 |
| [BUG-588](BUG-588-archived-matter-reminders.md) | 归档事项的原生日程仍活跃，却从所有幕僚视图消失并继续唤醒已归档会话 | 2026-12-09 |
| [BUG-589](BUG-589-seat-route-409-internal.md) | 席位路由把所有非 revision 内部失败都映射成 409，客户端误当并发冲突反复重试 | 2026-12-09 |
| [BUG-590](BUG-590-state-poll-full-recompute.md) | /api/cabinet.state 每次 2s 轮询都全量重算 cabinet，并枚举全部持久会话，历史越长越卡 | 2026-12-09 |
| [BUG-591](BUG-591-binary-deliverable-reparse-per-poll.md) | 只有 PDF/DOCX/XLSX 的交付物每次 state 轮询都被完整 inflate+解析，直接冻住宿主 | 2026-12-09 |
| [BUG-592](BUG-592-hard-guard-rebuild-per-tool-call.md) | 硬守卫每次工具调用重建两次 pack.yaml/知识集合，并递归 lstat 每个集合最多 400 文件 | 2026-12-09 |
| [BUG-593](BUG-593-cabinet-calc-blocks-event-loop.md) | cabinet_calc 用 Atomics.wait 同步阻塞宿主事件循环最多 10s，普通计算请求会冻结整个应用 | 2026-12-09 |
| [BUG-594](BUG-594-pending-input-focus-ring.md) | 待拍板输入的 `:focus` 直接移除 outline，键盘用户看不到焦点 | 2026-12-09 |
| [BUG-595](BUG-595-fast-poll-no-backoff.md) | fast 轮询由“未读/活跃”粘性状态驱动，永不休眠/退避；未知会话还额外触发全量 refresh | 2026-12-09 |
| [BUG-596](BUG-596-primary-rotated-session-ephemeral.md) | 主理人轮转后的上一篇章仍被判为“临时对话”，成果/记忆/核验全被隐藏（BUG-544 残留） | 2026-12-09 |
| [BUG-597](BUG-597-schedules-error-memory-hub.md) | schedulesError 只接到流程规则页，记忆与成果/伴随视图仍把失败日程显示成“暂无提醒”（BUG-569 残留） | 2026-12-09 |
| [BUG-598](BUG-598-memory-hub-editor-rebases-sha.md) | 记忆与成果的原文/行内编辑器每次 loadAll 都把 expectedSha256 重绑到最新磁盘版本，草稿静默覆盖外部修改 | 2026-12-09 |
| [BUG-599](BUG-599-proposal-conflict-false-saved.md) | 冲突提案确认后实际未写入、提案被 dismissed，但所有表面 toast「已记住 / Saved」 | 2026-12-09 |
| [BUG-600](BUG-600-kb-ingest-queued-false-success.md) | 「收入资料库」在未可信会话里只排队未落盘，却提示「已收入并即时检索」 | 2026-12-09 |
| [BUG-601](BUG-601-board-false-empty-on-state-error.md) | /api/cabinet.state 失败时左栏行动看板显示真空，头部“0 位待命/0 告警”，无错误无重试 | 2026-12-09 |
| [BUG-602](BUG-602-relocate-strands-open-matters.md) | 工作台搬家只轮转席位，所有在办事项仍绑定旧 desk，后续交付写到旧目录并从新索引消失 | 2026-12-09 |
| [BUG-603](BUG-603-header-pending-clears-unread-on-failed-open.md) | 头部「N 件等你拍板」在打开失败（会话已归档/不存在）时仍清掉事项未读 | 2026-12-09 |
| [BUG-604](BUG-604-light-status-contrast.md) | 浅色主题下成功/等待/错误状态文字对比度不足（低至 2.09:1），徽章/横幅/阅读器状态不可读 | 2026-12-09 |
| [BUG-605](BUG-605-audit-enum-raw-and-wrong-tone.md) | 审计流水的 kind/outcome 大量渲染原始英文枚举，untrusted/confidential 事件还被标成绿色成功 | 2026-12-09 |
| [BUG-606](BUG-606-audit-columns-truncate.md) | 审计表固定 126/124/118/112px 列宽把时间、类型、工具静默省略，且无 title 可看全文 | 2026-12-09 |
| [BUG-607](BUG-607-dispatch-running-unknown.md) | queued/running 派发在交接轨显示“状态未知/Unknown”，error 与等待审批同为琥珀色 | 2026-12-09 |
| [BUG-608](BUG-608-routines-false-empty.md) | 流程规则页在 state 未就绪/失败时显示“尚未配置规则”，无加载/错误/重试 | 2026-12-09 |
| [BUG-609](BUG-609-manual-refresh-silent.md) | 进展与成果/记忆与成果的手动刷新仍用 silent refresh，state 失败无提示，旧数据冒充最新 | 2026-12-09 |
| [BUG-610](BUG-610-verify-link-outside-bundle-reported-as-missing.md) | `verify_deliverable` 把「链接跳出 bundle」报成「file does not exist」，现合并说明三种原因并给出跨包引用写法 | 2026-12-09 |
| [BUG-611](BUG-611-verify-arithmetic-mismatch-shows-identical-numbers.md) | 算术门「声明 X 但求得 X」显示精度与判定精度不一致，现回执给全精度值、差值与容差 | 2026-12-09 |
| [BUG-612](BUG-612-write-budget-notice-misleads-never-seat.md) | never 席位写盘额度预警未说明超限只审计不拦截，现预警直说 | 2026-12-09 |
| [BUG-613](BUG-613-consult-subsession-title-leaks-marker.md) | `cabinet_ask` 派出的专席子会话标题泄出 `[[CABINET_CONSULT:…]]` 内部标记，现派单后经 `sessionTitle` 服务命名为「专席 · 任务」 | 2026-12-09 |
| [BUG-614](BUG-614-companion-view-resident-composer.md) | 只读伴随镜头（进展与成果 / TA 记得的）仍挂会话输入座，输入变成看不见的静默死路；现镜头挂载即隐藏原生输入座，改由本页 sticky 页脚提供「回到对话继续」与运行中「停止」 | 2026-12-10 |
| [BUG-615](BUG-615-e2e-j9-citation-highlight-flake.md) | `pnpm e2e` 的 J9 引文高亮间歇 30s 超时：探针用裸 `[data-testid^="dsha-reader-fact-"]` 命中无引文的不可点事实（`<div>`）后空等（现场既无源面板也无错误行，反证 `cabinet.source` 从未发起）；现 J9 只选带引文的 `button` 形态并连跑 3/3 全绿 | 2026-12-10 |
| [BUG-616](BUG-616-ux-walk-dirty-companion-view-footer-and-hidden-composer.md) | `pnpm walk:dirty` 在只读伴生页把 `display:none` 原生 composer 当浮动输入框、并把粘性 `ViewFooter` 中途遮挡误判为不可达；现净空探针只认可见输入框，几何不变量只在容器仍可滚动时把可见底栏当滚动地板（walk 6→0） | 2026-12-11 |
| [BUG-617](BUG-617-e2e-with-key-workflow-permanently-red.md) | `E2E (with-key)` 28/28 每次提交必红却无密钥；触发面收窄为 `schedule` + `workflow_dispatch`，保留 preflight fail-loud 与双工作流触发面守卫（`ecaa663` 推送 0 条 E2E 误触发） | 2026-12-13 |
| [BUG-618](BUG-618-ci-has-no-environment-precondition-assertion.md) | 洁净环境与缓存命中前缺少完整前置判定；收束至单源 `vendor-artifacts.ts`（含 `types`、多条件 `exports`、`web-dist`、`deps` 与 Linux `--host-addon-only` `node-api` 收窄），`check-vendor-ready`/`prepare.sh`/`ci.yml`/`e2e.yml` 共用并在 Ubuntu run `49059694994` 实测 `ok 1454 declared vendored entries present on linux-x64` | 2026-12-13 |
| [BUG-619](BUG-619-ci-rebuilds-vendor-artifacts-every-run.md) | CI 每轮从零构建 `vendor/dsh` 产物（4m43s / 43%）；落地内容寻址印记 `vendor-stamp.ts`、去 `UPSTREAM.md` mtime 依赖与精确按钉位 `actions/cache@v4`（无 `restore-keys`，覆含 `vendor/*/lib` + 双 lockfile），Ubuntu run `49059694994` attempt 2 `Restore` `1s` + `Prepare` `10s`，总作业从 `10m58s` 降至 `4m53s`（`-55.5%`） | 2026-12-13 |
