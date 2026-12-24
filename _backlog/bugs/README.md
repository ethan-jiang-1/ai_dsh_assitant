# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<编号>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-1084，Next BUG ID = 1085。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。编号是十进制整数、不设位数上限：`<编号>` 越过 999 后照常进四位（BUG-999 的下一张就是 BUG-1000），文件名、索引行与 Gate 15 校验一律按整数值比对，无三位封顶、无翻号或重排动作。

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
| [BUG-1014](BUG-1014-retry-each-bypasses-static-guard.md) | P1 | gate | 排查中 | `it.each` 等链式调用的 `{ retry: N }` 逃过禁 retry 静态守卫，失败重试后整轮报绿 |
| [BUG-1015](BUG-1015-asset-discipline-baseline-missing-fail-open.md) | P1 | gate | 排查中 | `asset-discipline.baseline.json` 缺失时资产棘轮整段被跳过，删基线即关掉守卫 |
| [BUG-1016](BUG-1016-fail-open-ratchet-misses-early-return-shape.md) | P1 | gate | 排查中 | fail-open 棘轮只认显式 `else`/三元，`if (kind === 'ok') return value` 后接空 `return` 的常见形状完全漏检 |
| [BUG-1017](BUG-1017-ci-commit-evidence-first-push-only-last-commit.md) | P1 | gate | 排查中 | CI 首次推送新分支时 commit-evidence 只检查 `HEAD~1..HEAD`，同批更早提交不查 |
| [BUG-1018](BUG-1018-merge-commit-bypasses-commit-evidence.md) | P1 | gate | 排查中 | merge commit 绕过 commit-evidence——CLI 的 `git show --name-only` 对合并提交返回空文件表，CI 又用 `--no-merges` 跳过 |
| [BUG-1019](BUG-1019-markdown-comment-fence-swallows-verification.md) | P1 | audit | 排查中 | HTML 注释里的围栏起始行会开启永不闭合的围栏，吞掉之后的断链、占位符与 memo 结构 |
| [BUG-1020](BUG-1020-markdown-multiline-link-ref-definition-false-green.md) | P1 | audit | 排查中 | CommonMark 跨行链接引用定义不被识别，坏引用式链接静默假绿 |
| [BUG-1021](BUG-1021-deliverable-attribution-from-any-tool-args.md) | P1 | audit | 排查中 | 任意工具参数里的 deliverable 路径都被当「产出归属」证据，读一下别事项的交付包就错归给自己 |
| [BUG-1022](BUG-1022-revise-memory-user-explicit-origin-bypass.md) | P1 | contract | 排查中 | `revise_memory` 把模型改写文本标成 `origin: 'user-explicit'`，绕过 BUG-977 的 sleep 升级来源闸门 |
| [BUG-1023](BUG-1023-ftps-sftp-backslash-authority-ssrf-bypass.md) | P1 | contract | 排查中 | `ftps:`/`sftp:` 反斜杠 authority 在改写成 `https:` 后换主机，绕过 SSRF 双层检查 |
| [BUG-1024](BUG-1024-protocol-relative-idn-fullwidth-percent-host-ssrf.md) | P1 | contract | 排查中 | 协议相对 URL 的主机正则漏掉 WHATWG 归一化后的 IDN/全角/百分号编码/下划线主机，SSRF 层 1/2 均跳过 |
| [BUG-1025](BUG-1025-unkeyed-path-scan-ignores-object-keys.md) | P1 | contract | 排查中 | 未键名路径/URL 扫描只看 `Object.values`，敏感路径放在对象 key 即绕过 5a/5c/5d 与 SSRF |
| [BUG-1026](BUG-1026-tool-policy-pathargs-ignored-on-non-mcp-tools.md) | P1 | contract | 排查中 | `ToolPolicy.pathArgs` 只在 `mcp__*` 工具上生效，非 MCP 工具声明了也被静默忽略 |
| [BUG-1027](BUG-1027-bootstrap-stop-stale-pid-kills-unrelated-process-group.md) | P1 | audit | 排查中 | bootstrap `--stop` 只信 pid 文件、不校验进程身份——重启后 PID 复用会 SIGTERM 无关进程组 |
| [BUG-1028](BUG-1028-markdown-link-regex-commonmark-parse-gaps.md) | P1 | audit | 排查中 | `extractMarkdownLinks` 的扁平正则不懂 CommonMark 的嵌套标签/括号目的地/转义，链接门禁既假绿又假红 |
| [BUG-1029](BUG-1029-nightly-invariants-trace-vocabulary-blind.md) | P1 | gate | 排查中 | `nightly-invariants` 的离线 LTL 检查器对真实会话日志失明——事件名/dispatch 相位/结束标记全是自造词 |
| [BUG-1030](BUG-1030-e2e-eval-shallow-checkout-pin-unreachable.md) | P1 | gate | 排查中 | 定时 L4 live eval 在 `actions/checkout` 默认浅克隆下必红——`prompt_sha` 不在对象库，pin 可达性检查 exit 1 |
| [BUG-1031](BUG-1031-dispatch-fifo-promotion-misattributes-reply.md) | P1 | audit | 排查中 | `cleanupDispatchTracking` 把队列里的下一张派单直接升 running 并绑 active，下一回合是真人/例程消息时被写成「已完成」且真回复永久丢失 |
| [BUG-1032](BUG-1032-routine-disable-swallows-schedule-delete-failure.md) | P1 | audit | 排查中 | 停用例程时底层 `schedule.edit(delete)` 失败被吞——`toggleRoutine` 返回成功并丢掉 `scheduleId`，原生定时例程继续触发 |
| [BUG-1033](BUG-1033-seat-edit-revision-conflict-refresh-never-rebinds.md) | P1 | audit | 排查中 | 席位编辑遇 `revision_conflict` 后「刷新」不重绑 `expectedRevision`，永远 409 只能丢草稿 |
| [BUG-1034](BUG-1034-memory-inline-edit-load-latest-targetline-stale.md) | P1 | audit | 排查中 | Memory Hub 行内编辑「载入最新」只换 SHA、不重锚 `targetLine`，之后每次保存都 409 `target_missing` |
| [BUG-1035](BUG-1035-ambient-dock-prune-approve-one-click.md) | P1 | audit | 排查中 | AmbientDock「批准」对 prune 成长提案一键删技能，绕过 Memory Hub 的二次确认 |
| [BUG-1036](BUG-1036-eval-negative-control-allows-noop-pass.md) | P1 | gate | 排查中 | `auditEvalCases` 允许没有正向里程碑的负控——空操作 trace 也能把 negative-control 判成 PASS |
| [BUG-1037](BUG-1037-protection-floor-negative-coverage-only-grep.md) | P1 | gate | 排查中 | 「每道门都有负控覆盖」的 protection-floor 只是 grep 标识符，注释/字符串/正向调用都算覆盖 |
| [BUG-1038](BUG-1038-migrate-desk-follows-destination-symlink.md) | P1 | contract | 排查中 | `migrateDeskContents` 只查源树软链、不查目标目录既有软链——搬家可把机密交付物写到工作台外 |
| [BUG-1039](BUG-1039-sensitive-brief-home-profile-path-variants-missed.md) | P1 | contract | 排查中 | 跨席敏感简报检测漏 `$HOME` / `%USERPROFILE%` / `/root` 路径与 `~/.npmrc` 等凭据名，clean-query 直接放行 |
| [BUG-1040](BUG-1040-root-fallback-wait-timeout-loses-reply.md) | P1 | audit | 排查中 | root-session fallback 的 `wait:true` 同步派单超时/中止后把派单标成终态并清 active——专席仍在跑的回合结束后结果永久丢失 |
| [BUG-1041](BUG-1041-dream-lossless-clean-not-idempotent.md) | P1 | audit | 排查中 | `computeDeterministicLosslessClean` 不幂等——同一文件连续两次 DREAM 自动整理会再删一层 |
| [BUG-1042](BUG-1042-memory-guard-crlf-bypass.md) | P1 | contract | 排查中 | `edit` 的 MEMORY.md 200 行/25KB 守卫不归一化 CRLF——多行 `old_string` 匹配失败即放行超限写入 |
| [BUG-1043](BUG-1043-citations-section-anchor-accepts-fenced-heading.md) | P1 | audit | 排查中 | `checkCitations` 的 `#section=` 锚点校验不认围栏——代码块里的标题也能让引用通过（假绿） |
| [BUG-1044](BUG-1044-routine-spec-change-leaves-duplicate-live-schedules.md) | P1 | audit | 排查中 | 例程规格变更「建新删旧」时删旧失败——新旧两条 `[Routine]` 日程同时 active，例程被触发两次 |
| [BUG-1045](BUG-1045-second-waiting-approval-does-not-wake-caller.md) | P1 | audit | 排查中 | 同一派单第二次进入 `waiting_approval` 时不再唤醒调用者——`waitingNoticeSent` 在 resume 时未清 |
| [BUG-1046](BUG-1046-sleep-escalation-greedy-cluster-order-dependent.md) | P1 | audit | 排查中 | sleep 跨会话升级的贪心聚类先占用同会话样本——本可成立的跨会话规则永不触发（顺序依赖） |
| [BUG-1047](BUG-1047-overdue-commitment-cancel-one-click-no-confirm.md) | P1 | audit | 排查中 | 到期待复审区「作废」一键即取消，普通承诺同操作需二次点击 |
| [BUG-1048](BUG-1048-expired-fail-open-exemption-silently-allowed.md) | P1 | gate | 排查中 | 基线里已有额度的站点上，过期 `fail-open-ok` 被静默放行——TTL 失效 |
| [BUG-1049](BUG-1049-wake-counter-reset-overwritten-by-inflight-flush.md) | P1 | audit | 排查中 | `onHumanMessage` 的唤醒熔断重置被在途 `runFlushSettlements` 覆盖——人类新消息后的下一次回传被误熔断 |
| [BUG-1050](BUG-1050-pin-memory-tilde-fence-not-stripped.md) | P2 | audit | 排查中 | `pin-memory` 的代码块剥离只认三反引号，`~~~` / 4+ 围栏内容仍被钉进记忆 |
| [BUG-1051](BUG-1051-reader-truncation-splits-surrogate-pair.md) | P2 | audit | 排查中 | `readDeliverableFile` 的 262,144 字符截断按 UTF-16 码元切，切出孤立高代理 |
| [BUG-1052](BUG-1052-markdown-safe-tilde-fence-rendered-as-prose.md) | P2 | audit | 排查中 | 客户端 `MarkdownSafe` 只认三反引号围栏，`~~~` / 4+ 围栏内的代码被当正文渲染 |
| [BUG-1053](BUG-1053-reader-facts-include-html-comment-text.md) | P2 | audit | 排查中 | 客户端 reader 的事实抽取不剥 HTML 注释，宿主门禁剥——注释文字被当「事实」展示 |
| [BUG-1054](BUG-1054-deliverable-bundle-primary-content-truncated-no-flag.md) | P2 | audit | 排查中 | `DeliverableBundleView.primaryContent` 静默截断，且投影类型没有 `truncated` 字段 |
| [BUG-1055](BUG-1055-project-economics-skill-requires-absent-cabinet-calc.md) | P2 | audit | 排查中 | `project-economics` 技能在默认 `cabinet-general` 主理人可见，却要求调用该席没有的 `cabinet_calc` |
| [BUG-1056](BUG-1056-knowledge-index-schema-rejects-host-fields.md) | P2 | audit | 排查中 | knowledge-index JSON Schema 把宿主自写的 `index.yaml` 字段 `untrustedFiles` / `fileSources` 判为非法 |
| [BUG-1057](BUG-1057-reader-retry-reloads-previous-primary-file.md) | P2 | audit | 排查中 | Reader 子文件 404 后「重试」重载上一份 primaryFile，不是失败的子文件 |
| [BUG-1058](BUG-1058-kb-search-stale-response-after-query-change.md) | P2 | audit | 排查中 | KB 试搜的旧响应在查询已改后写回——输入框显示新词却展示旧词命中 |
| [BUG-1059](BUG-1059-growth-card-drops-confidential-badge-when-both-risks.md) | P2 | audit | 排查中 | 外源+涉密双风险成长提案在 Memory Hub 卡片只显示外源徽标 |
| [BUG-1060](BUG-1060-inline-fenced-json-after-prose-regressed.md) | P2 | audit | 排查中 | R7 共用 fence 解析器后，散文之后的「行内 JSON 围栏」不再被识别——HTTP-200 静默失败告警回归漏报 |
| [BUG-1061](BUG-1061-growth-corrupt-ledger-silent-empty-state.md) | P2 | audit | 排查中 | `growth-proposals.json` 损坏时 `/api/cabinet.state` 静默投影为 `growthProposals: []` 且无 error 标记 |
| [BUG-1062](BUG-1062-eval-pin-staleness-ignores-working-tree.md) | P2 | gate | 排查中 | eval pin 新鲜度只看 `git diff promptSha..HEAD`（已提交历史），工作区未提交的 prompt/技能改动不触发 pin 过期 |
| [BUG-1063](BUG-1063-eval-watch-paths-miss-tool-descriptions.md) | P2 | gate | 排查中 | `EVAL_PROMPT_WATCH_PATHS` 只有 5 条手写路径，漏掉真正模型可见的 tool description 与 `system-prompt/assemble` 过滤 |
| [BUG-1064](BUG-1064-gen-fail-open-baseline-launders-expired-exemptions.md) | P2 | gate | 排查中 | `gen-fail-open-baseline.ts` 把已过期的 `fail-open-ok` 豁免当历史债务写进基线——续 `_meta` 后跑一次生成器即洗白 |
| [BUG-1065](BUG-1065-eval-dataset-sha-contract-not-implemented.md) | P2 | gate | 排查中 | `docs/testing.md` 的 L4 契约要求 `eval_dataset_sha` 三重钉，但 `suite.yaml` 与 `checks/eval` 完全没有数据集哈希 |
| [BUG-1066](BUG-1066-fail-open-ratchet-misses-type-asserted-empty-values.md) | P2 | gate | 排查中 | fail-open 棘轮不识别 `[] as T` / `[] satisfies T` / `[]!` 等带类型断言的空值 |
| [BUG-1067](BUG-1067-fail-open-ratchet-exempts-compound-not-absent-guards.md) | P2 | gate | 排查中 | 复合条件 `kind !== 'ok' && kind !== 'absent'` 被整类豁免，空返回/undefined 分支不再被棘轮看见 |
| [BUG-1068](BUG-1068-raw-fs-ratchet-misses-nonliteral-dynamic-imports.md) | P2 | gate | 排查中 | raw-fs 棘轮漏掉非字面量说明符的动态 `import()`、`module.require` 与 `import = require` |
| [BUG-1069](BUG-1069-raw-fs-ratchet-flags-type-only-imports.md) | P2 | gate | 排查中 | raw-fs 棘轮把 `import type` / 内联 `type` 说明符当作真实 `node:fs` 导入（假红） |
| [BUG-1070](BUG-1070-mistake-classes-audit-accepts-empty-classes.md) | P2 | gate | 排查中 | `mistake:classes` 对水位线后 `classes: []` 的空声明不报问题（账本审计假绿） |
| [BUG-1071](BUG-1071-eval-sdk-disabled-assertion-only-checks-id.md) | P2 | gate | 排查中 | eval-sdk「剥离根平面工具」的守卫只查 `id: '<tool>'` 字符串，`disabled: true → false` 仍绿 |
| [BUG-1072](BUG-1072-cpu-budget-wiring-assertion-source-substring.md) | P2 | gate | 排查中 | CPU 预算接线断言是源码 `toContain('lowerProcessPriority()')`，删掉真实调用只留注释仍绿 |
| [BUG-1073](BUG-1073-docs-claim-all-scenarios-have-workspace-expected.md) | P2 | contract | 排查中 | docs 宣称 4 条 scenario 都含 `workspace.expected/` 世界核验，实际只有 2/4 有 |
| [BUG-1074](BUG-1074-host-tool-inventory-regex-only-single-quote-name-first.md) | P2 | gate | 排查中 | host-tool-contract-inventory 的「100% 登记」是只认单引号 + name-first 的源码正则，换写法的新工具不可见 |
| [BUG-1075](BUG-1075-double-slash-commitments-bypasses-unkeyed-fence.md) | P2 | contract | 排查中 | `shared//commitments.md` / `shared/./commitments.md` 未识别为本地路径，绕开未键名 MCP 写围栏 |
| [BUG-1076](BUG-1076-gate10-require-tmpdir-regression.md) | P2 | gate | 排查中 | Gate 10 AST 改写退化——`const o = require('node:os')` / 动态 import 的 `o.tmpdir()` 不再被拦 |
| [BUG-1077](BUG-1077-gate01-variable-spec-dynamic-import-regression.md) | P2 | gate | 排查中 | Gate 1 AST 改写退化——变量/模板动态 import 的 `@deepseek-ai/*` 不再被拦 |
| [BUG-1078](BUG-1078-untrusted-memory-url-misses-single-label-host.md) | P2 | contract | 排查中 | `hasUntrustedUrl` 漏单段主机名的协议相对 URL，污点记忆提案可写入裸内网 URL |
| [BUG-1079](BUG-1079-kb-search-dedupe-ignores-collection-id.md) | P2 | audit | 排查中 | KB 试搜去重键忽略 `collectionId`，跨集合同路径同行命中被吞 |
| [BUG-1080](BUG-1080-english-search-title-drops-shortcut-hint.md) | P2 | audit | 排查中 | 英文搜索按钮 title 丢掉快捷键提示 |
| [BUG-1081](BUG-1081-multiline-inline-code-still-parsed-as-link.md) | P2 | audit | 排查中 | 行内代码跨行时仍被当链接——合法文档被 `checkRelativeLinks` 误报断链 |
| [BUG-1082](BUG-1082-container-fences-and-indented-code-not-modeled.md) | P2 | audit | 排查中 | blockquote / 列表内围栏与 4 空格缩进代码未建模——代码示例被当链接，blockquote 引用定义又假绿 |
| [BUG-1083](BUG-1083-body-status-void-not-recognized-regression.md) | P2 | audit | 排查中 | 正文 `## 状态` 下的 `状态：已作废` 不再被判关档（BUG-982 收紧的回退） |
| [BUG-1084](BUG-1084-omitted-cells-sentinel-exceeds-maxchars.md) | P2 | audit | 排查中 | `omittedCells` 哨兵在 `maxChars` 用满后仍追加——输出超过声明上限 |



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
