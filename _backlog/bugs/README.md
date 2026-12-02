# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-175，Next BUG ID = 176。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，门禁红。
- **例外（severity 的消费方）**：P0，或修复触及 根 [`AGENTS.md`](../../AGENTS.md) 常设指令 / 入口链 / 门禁与验收合同 / [`docs/`](../../docs/AGENTS.md) 合同 / 包的公开行为 / 已记录决定（notes）→ 不自授权，翻 `等人拍板` 走本人，或并进问题卡。P1/P2 修复型自授权。
- **根因纪律**：「根因（假设）」到确认要有证据——一个 bundle、一段 git 历史、一次对照；被证伪的假设留在卡上，不擦掉。
- **审查**：`修复落地` 出口前在状态行记 `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`；机械检查不跳，`跳过` 不写成 verified，P0 不跳。
- **去向**：`修复落地` 出口前在状态行记 `去向：implemented | proposed | rejected | deferred | none`；note/trigger 的写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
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
| [BUG-125](BUG-125-stale-matters-never-rehydrated-on-boot-or-read.md) | 存量事项启动与读取时从不按交付物契约回检，历史草稿继续虚标「✓ 已交付」且待拍板聚合永不亮起 | P1 | 2026-12-01 |
| [BUG-126](BUG-126-progress-tab-auto-scrolls-to-bottom.md) | 点开「进展与成果」页签时滚动容器自动贴底（`scrollTop = 2688px`），首屏直接藏掉「活跃专事总览」 | P1 | 2026-12-01 |
| [BUG-127](BUG-127-memory-provenance-truncates-to-session-and-missing-css.md) | 「记忆与成果」来源会话被截成 `session-`，且 7 个新增 `dsha-*` 类缺 CSS 定义、记忆质询按钮默认 `opacity: 0` 隐身 | P1 | 2026-12-01 |
| [BUG-128](BUG-128-sidebar-duplicate-routines-schedules-and-mixed-sessions.md) | 左栏导航并存「常规流程」与「自动化任务」、顶栏「私人助理」与「首 私人主理人」分叉，工作区混排四类会话致用户迷路 | P1 | 2026-12-01 |
| [BUG-129](BUG-129-composer-depth-conflicts-with-native-low-and-dev-jargon.md) | 输入框「快答 / 深想」与原生模型栏「`Low`」脱节打架，且暴露「`工作区内修改`」「`Custom`」「`描述你想要构建的内容`」等开发者文案 | P1 | 2026-12-01 |
| [BUG-130](BUG-130-blank-specialist-hero-broken-grid-double-period-and-new-chat-row.md) | 空白专席首屏呈 4 格残缺网格、残留「探索未至之境 预览版」与双重句号，刚懒启的专席左栏显示「新会话」 | P2 | 2026-12-01 |
| [BUG-131](BUG-131-companion-tabs-occluded-by-composer-and-raw-markdown-leak.md) | 「进展与成果 / TA 记得的」底部被悬浮输入框遮挡正文，交接轨摘要泄漏截断 Markdown 表格与半截链接 | P2 | 2026-12-01 |
| [BUG-132](BUG-132-diagnose-cabinet-misses-topic-originated-matters.md) | `pnpm diagnose --cabinet` 只追 `chief.currentSessionId` 单根，100% 漏检从「分话题 (`话`)」发起的全部专事并误报 `none (clean)` | P2 | 2026-12-01 |
| [BUG-133](BUG-133-e2e-cdp-driver-async-eval-and-ux-walk-gaps.md) | 端到端 CDP 探针工具缺口：`cdp-driver.mjs` 异步 `evaluate` 静默返回 `{}` 且不抓网络错误，缺多页面交互巡检闭环 | P2 | 2026-12-01 |
| [BUG-134](BUG-134-arithmetic-gate-division-misclassified-and-path-bypass.md) | 算术核验门将所有除法表达式误判为脚本路径导致合法除法被拒，且 `script="./"` / `"/"` 可完全绕过算术复算 | P1 | 2026-12-02 |
| [BUG-135](BUG-135-verification-json-forges-host-recomputed-and-ignores-arithmetic.md) | `/api/cabinet.deliverable` 解析 `verification.json` 不复算算式与合计、且保留未核验 `checks` 的 `ok: true`，可伪造「已机械复核」绿标 | P1 | 2026-12-02 |
| [BUG-136](BUG-136-cross-check-declared-numbers-rejects-cn-wan-and-decimals.md) | `documentPrintsNumber` 正文数字回溯漏认中文无空格「万/亿」、财务 `.00` 尾零与三位小数千分位，误杀合规中文与财务交付 | P2 | 2026-12-02 |
| [BUG-137](BUG-137-cabinet-calc-vm-sandbox-escape-and-host-prototype-pollution.md) | `cabinet_calc` 的 `node:vm` 沙箱可经宿主函数 `constructor` 逃逸获取完整 `process`/`fetch`/`fs` 权限并污染宿主 `Object.prototype` | P0 | 2026-12-02 |
| [BUG-138](BUG-138-rotation-and-relocate-missing-step1-3-rollback-and-concurrent-seat-clobber.md) | 6 步会话轮转与工作台搬家在步骤 1–3 失败时零回滚泄漏置顶孤儿会话与重复日程，且搬家重试盲覆盖并发轮转会话 | P1 | 2026-12-02 |
| [BUG-139](BUG-139-hard-guard-path-extraction-bypass-present-and-verify-deliverable.md) | `extractToolPathArgs` 漏提对象数组路径且 `freshness` 无边界校验，导致 `present` 与 `verify_deliverable` 绕过 `checkHardGuardSync` 凭据硬拒与读围栏 | P0 | 2026-12-02 |
| [BUG-140](BUG-140-memo-gate-rejects-subheadings-and-h1-alias-collision.md) | 决策备忘结构门将带子标题的合法章节及 H1 标题命中别名的正文误判为「空节/缺失」，且未跳过 Markdown 代码块 | P1 | 2026-12-02 |
| [BUG-141](BUG-141-relative-links-uri-crash-encoded-zh-and-codeblock.md) | `checkRelativeLinks` 遇含字面量 `%` 文件名抛未捕获 `URIError` 崩溃、URL 编码中文路径误报断链，且误检代码块内示例链接 | P1 | 2026-12-02 |
| [BUG-142](BUG-142-seat-update-preset-rollback-leaves-external-session-with-confidential-clearance.md) | 编辑活跃席位能力档位失败时的回滚只还原 `preset` 导致校验失败或权限丢失，使外联会话永久获得 `confidential` 机密读权限 | P0 | 2026-12-02 |
| [BUG-143](BUG-143-hard-guard-allows-external-and-agent-writes-to-cabinet-control-files-and-soul.md) | `checkHardGuardSync` 放行 `cabinet-external` 读写 `shared/` 控制面文件及直写自身 `SOUL.md`/`MEMORY.md` | P1 | 2026-12-02 |
| [BUG-144](BUG-144-lite-ifc-taint-bypass-parent-grep-subagent-launder-and-session-recall.md) | Lite-IFC 污点追踪存在三处绕过：父目录 `grep`/`glob`、子代理回传洗白与 `session_recall` 读 `cabinet-sealed` 均不置位污点 | P1 | 2026-12-02 |
| [BUG-145](BUG-145-lite-ifc-taint-state-lost-on-restart-or-hmr-reload.md) | Lite-IFC 会话污点仅存内存，服务重启或插件重载后全部清零，长寿命席位会话即刻绕过审批与记忆防投毒闸门 | P1 | 2026-12-02 |
| [BUG-146](BUG-146-cabinet-file-route-trailing-space-memory-cap-bypass-and-symlink-escape.md) | `/api/cabinet.file` 尾随空格绕过 `MEMORY.md` 200 行/25 KB 硬上限与增量同步，且 `GET` 跟随符号链接越界读任意文件 | P1 | 2026-12-02 |
| [BUG-147](BUG-147-conflict-accept-silent-drop-at-cap-and-duplicate-resolution-and-proposal-dismiss-break.md) | `/api/cabinet.conflict` 采纳时不替换旧条目、将 `[delete]` 原文写入记忆、触顶静默丢弃却返 200 且允许重复采纳；`/api/cabinet.memory-proposal` 允许 `dismiss` 已生效提案阻断撤回 | P1 | 2026-12-02 |
| [BUG-148](BUG-148-seat-create-and-clone-mutate-disk-before-manifest-validation.md) | `/api/cabinet.seat` 的 `create` / `clone` 在 `cabinet.yaml` 校验与提交前先写盘，失败时在磁盘残留孤儿 `advisors/<id>/{SOUL,MEMORY}.md` | P2 | 2026-12-02 |
| [BUG-149](BUG-149-document-reader-zip-bomb-unbounded-inflate-and-maxchars-bypass.md) | `extractDocumentText`（`read_document`）存在无上限 ZIP/PDF 解压放大，且单行超长文本完全击穿 `maxChars` 上限 | P1 | 2026-12-02 |
| [BUG-150](BUG-150-document-reader-xml-entity-crash-double-unescape-and-hex.md) | `document-reader` 的 `decodeXmlEntities` 遇越界数字实体抛未捕获 `RangeError` 崩溃、先解 `&amp;` 致二次反转义，且未解码十六进制实体 | P2 | 2026-12-02 |
| [BUG-151](BUG-151-memory-hub-overdue-restate-stuck-editor-and-fake-undo.md) | 「记忆与成果」到期承诺「改口径」保存后编辑器卡死不关闭，且弹出假「撤销」按钮（点击仅关编辑器不回滚磁盘） | P1 | 2026-12-02 |
| [BUG-152](BUG-152-commitments-ledger-renders-raw-html-comments-and-cancelled-rows.md) | 「承诺待办与定时提醒」直接渲染 `commitments.md` 原始 HTML 注释元数据、反引号 ID 及已作废/已完成条目 | P1 | 2026-12-02 |
| [BUG-153](BUG-153-routines-panel-source-session-truncated-to-literal-session-dash.md) | 「常规流程」面板来源对话按钮仍截断为 `来源对话 session-`（BUG-127 同源漏修） | P2 | 2026-12-02 |
| [BUG-154](BUG-154-corrupt-sidecar-json-silently-wiped-on-next-write.md) | 损坏的侧车 JSON 在读入时被静默视为空表，并在下一次写入时无告警无备份直接覆写清零用户数据 | P1 | 2026-12-02 |
| [BUG-155](BUG-155-cabinet-host-bootstraps-default-desk-before-reading-manifest-deskdir.md) | `CabinetHostService` 在读取 `cabinet.yaml` 的 `deskDir` 之前就执行 `bootstrapCabinetHome`，致搬家/自定义工作台缺失 `.cabinet-desk` 与子目录并幽灵重建旧 `desk/` | P1 | 2026-12-02 |
| [BUG-156](BUG-156-dev-start-instance-reuse-breaks-home-profile-and-patch-isolation.md) | `tools/dev/start.sh` 与 `instance.mjs` 复用账本无视 `ASSISTANT_DSH_HOME` / 附加 `--patch`、硬编码 `--profile dev`，且未校验 PID 归属即强杀无关进程组 | P1 | 2026-12-02 |
| [BUG-157](BUG-157-inbox-watcher-id-collision-drops-files-and-symlink-watch-bypass.md) | `DeskInboxWatcher` 用文件名明文 base64url 前 14 字符作 ID 致同前缀文件碰撞永久丢失，且实时监听接收越界符号链接 | P1 | 2026-12-02 |
| [BUG-158](BUG-158-remember-preference-conflict-substring-bypass-and-provenance-length-bugs.md) | `remember_preference` 存在三处契约漏洞：子串放行致语义反转扩写静默覆盖旧规矩、320/220 长度自相矛盾误拒合法条目、脏会话溯源字段未检注入与 URL 落盘 | P1 | 2026-12-02 |
| [BUG-159](BUG-159-reconcile-active-matters-wipes-pending-question-and-resurrects-answered-items.md) | `reconcileActiveMatters`（BUG-125 工作区实现）在每次 `/api/cabinet.state` 轮询时抹除待答标记与回复态待决项、复活已答复项，且干净启动非幂等重写 `matters.json` | P1 | 2026-12-02 |
| [BUG-160](BUG-160-roster-async-rmw-lost-updates-duplicate-schedules-and-reconcile-orphan-session.md) | `CabinetRosterService` 多处跨 `await` 读改写缺少并发串行化与重读，致重复原生定时任务、丢开关状态、复活已答复待决项、归档丢交付物与启动泄漏置顶孤儿会话 | P1 | 2026-12-02 |
| [BUG-161](BUG-161-validate-desk-dir-allows-cabinet-home-and-confidential-vault.md) | `validateDeskDir` 与 `/api/cabinet.desk` 允许将工作台搬家至 `<cabinetHome>/shared/confidential` 或 `<cabinetHome>` 根目录，致机密区被 `/api/cabinet.source` 越权读取 | P1 | 2026-12-02 |
| [BUG-162](BUG-162-diagnose-core-stale-dispatch-result-source-kind-causes-false-positive-calc-smell.md) | `diagnose-core.mjs` 仍匹配已废弃 `'cabinet-dispatch-result'` 致合法财务汇报 100% 误报 `v5-skipped-cabinet-calc` 且丢失 `linkedDispatchIds`，并漏检 `request/header.header.system` 泄漏 | P1 | 2026-12-02 |
| [BUG-163](BUG-163-relocate-desk-leaves-disabled-seat-stale-session-and-archive-matter-orphans-dispatches.md) | 工作台搬家跳过已停用席位致重新启用后仍绑旧工作台会话；专事结案归档未清理关联派单致 `activeDispatches` 长期残留孤儿 | P2 | 2026-12-02 |
| [BUG-164](BUG-164-diagnose-probe-crashes-on-null-matter-shadowed-zstd-and-fragile-yaml-regex.md) | `probes/diagnose/diagnose-probe.mjs` 在脏 `matters.json` 下单会话诊断崩溃、0 字节 `.zstd` 遮蔽合法 `.jsonl`，且正则 `readManifestLite` 破坏合法 YAML | P2 | 2026-12-02 |
| [BUG-165](BUG-165-cabinet-calc-readcsv-corrupts-quoted-multiline-rows.md) | `cabinet_calc` 的 `readCsv` 按换行硬切分再解析引号，遇 RFC 4180 单元格内换行静默截断并错位金额列 | P2 | 2026-12-02 |
| [BUG-166](BUG-166-citations-accepts-directories-and-misses-zh-evidence-heading.md) | `checkCitations` 静默放行指向目录的引用，且 `citationsFromRecord` 仅认英文 `## Evidence` 致中文交付引用门空转 | P2 | 2026-12-02 |
| [BUG-167](BUG-167-consolidate-broad-delete-and-commitments-html-comment-corruption.md) | 后台记忆巩固 `delete` 凭子串误删多条无关记忆、`rewrite` 受 `$&` 污染，且 `commitments.md` 含 `<!--` 往返损坏 `sourceSessionId` | P2 | 2026-12-02 |
| [BUG-168](BUG-168-ifc-hooks-missing-prepend-and-hard-guard-url-nested-dir-case-bypasses.md) | `ifc-hooks` 缺少 `prepend` 致守卫与 `WriteApprover` 失去最前端优先级，且 `checkHardGuardSync` 存在 `view-source:file://`、嵌套授权目录与 macOS ENOENT 大小写绕过 | P2 | 2026-12-02 |
| [BUG-169](BUG-169-untrusted-conflict-risk-guard-bypassed-in-three-surfaces.md) | 外部不可信来源记忆冲突（`untrusted: true`）在 AmbientDock、「TA 记得的」与「我的幕僚→档案与冲突」三处可一键覆写落盘，完全绕过 `NRiskConfirm` 风险弹窗 | P1 | 2026-12-02 |
| [BUG-170](BUG-170-markdown-safe-corrupts-math-emails-and-code-blocks-in-reader.md) | `MarkdownSafe` 交付物阅读器静默篡改财务不等式（`0 < margin && margin > 0.15` → `0 0.15`）、邮箱与代码块内 `on*=` 标识符（`const one = 1` → `const  1`） | P1 | 2026-12-02 |
| [BUG-171](BUG-171-memory-views-stale-after-proposal-confirm-or-revert.md) | 「TA 记得的」与「记忆与成果」在经 AmbientDock 确认或撤回记忆提案后不刷新正文，界面与磁盘 `USER.md` 长期脱节 | P2 | 2026-12-02 |
| [BUG-172](BUG-172-headless-dev-task-ignores-cabinet-presets-leaks-coding-tools-and-repo-skills.md) | Headless（`dev-task` + `profile-patch-headless.yml`）未激活 `cabinet-general` 预设，仍挂载编程 Agent 人格与 `bash`/`web_search` 并泄漏仓内 `AGENTS.md` 与开发技能 | P1 | 2026-12-02 |
| [BUG-173](BUG-173-bootstrap-zero-byte-pid-file-causes-start-stop-deadlock.md) | `bootstrap.mjs` 遇 0 字节损坏 `bootstrap.pid` 因 `process.kill(0, 0)` 误判存活，陷入启动与 `--stop` 死锁 | P2 | 2026-12-02 |
| [BUG-174](BUG-174-progress-board-pending-input-key-mismatch-drops-keystrokes.md) | 「进展与成果」活跃专事总览待拍板输入框因 key 不匹配每次按键清空输入，提交仅发出最后一个残字符 | P0 | 2026-12-02 |
| [BUG-175](BUG-175-ambient-dock-translucent-warn-pill-bleeds-scrolled-text.md) | AmbientDock 警告与错误胶囊使用半透明背景，在「进展与成果」等滚动视图中下方卡片正文直接透字重叠 | P2 | 2026-12-02 |
