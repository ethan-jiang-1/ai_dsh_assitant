# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-773，Next BUG ID = 774。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。

## 来源分类

每张卡的 frontmatter `source` 是来源的机器可读正本；`## 抓法` 写具体怎么抓到。每张卡只记一个主要来源，同一缺陷如由多个手段复现，在「抓法」里补充。

| `source` | 来源 | 定义 | 本批数量 |
|---|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接报告、或在真实使用状态中暴露 | 0 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP，在真实页面状态上操作并观察 | 0 |
| contract | 合同定向探索 | 先读合同/源码，再针对边界输入直接调用引擎、工具或 route resource 的临时脚本 | 25 |
| audit | 读码审计 | 对照现行合同/文档与实现源码，静态确认声明与实现不一致 | 6 |
| toolchain | 工具链自测 | 对 harness、build-dist、打包等开发工具做隔离自测 | 0 |
| gate | 既有门禁 | 被现有 `pnpm test`/`verify`/`gate-negative`/`probe` 当场拦住 | 2 |

说明：本批 33 张卡（`BUG-741`–`BUG-773`）来自 2026-12-21 Round-3 对抗审计（全界面中文化新面 + Round-2 已修根因邻格 + Round-1 安全邻格）：1 P0 + 21 P1 + 11 P2。Round-2 的 27 张（`BUG-714`–`BUG-740`）与 Round-1 的 43 张（`BUG-671`–`BUG-713`）已归档在 `_backlog/_archive/fixed_bugs/`。

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-741-seat-yaml-overlay-drops-retired-session-ids-restart](BUG-741-seat-yaml-overlay-drops-retired-session-ids-restart.md) | P0 | contract | 排查中 | seat.yaml 覆盖层丢弃 retiredSessionIds：轮转旧章重启后回落 primary-topic（BUG-714/726 回归） |
| [BUG-742-corrupt-knowledge-index-overwritten-downgrade](BUG-742-corrupt-knowledge-index-overwritten-downgrade.md) | P1 | contract | 排查中 | 损坏的 index.yaml 被下一次 ingest 静默覆盖并降级：confidential/external-untrusted → internal/curated |
| [BUG-743-mcp-unkeyed-path-fence-depth-4-bypass](BUG-743-mcp-unkeyed-path-fence-depth-4-bypass.md) | P1 | contract | 排查中 | MCP 参数值路径围栏在嵌套深度 >4 时静默放弃：`{meta:{x:{y:{z:{w: ~/.ssh/id_rsa}}}}}` 放行 |
| [BUG-744-mcp-url-fence-depth-5-bypass-ssrf](BUG-744-mcp-url-fence-depth-5-bypass-ssrf.md) | P1 | contract | 排查中 | MCP 参数 URL 围栏在嵌套深度 >5 时静默放弃：深层 `http://169.254.169.254/…` 跳过 SSRF 与机密外联检查 |
| [BUG-745-unknown-native-tool-default-allow-sealed](BUG-745-unknown-native-tool-default-allow-sealed.md) | P1 | contract | 排查中 | 未列入策略的原生工具默认放行（含 cabinet-sealed）：DSH 升级新增的工具直接穿透物理天花板 |
| [BUG-746-commitments-ledger-missing-write-fence](BUG-746-commitments-ledger-missing-write-fence.md) | P1 | contract | 排查中 | shared/commitments.md 不在宿主写入围栏：普通席可用 write 直接改写注入全席热记忆的承诺账本 |
| [BUG-747-session-reference-direct-child-skips-clearance](BUG-747-session-reference-direct-child-skips-clearance.md) | P1 | audit | 排查中 | @session 引用：直系子会话在保密级别检查之前直接放行，internal 席可读 confidential 子席原文 |
| [BUG-748-sync-dispatch-error-paths-skip-taint-propagation](BUG-748-sync-dispatch-error-paths-skip-taint-propagation.md) | P1 | audit | 排查中 | 同步专席派单的错误收尾跳过污点传导：confidentialRead/untrustedInput 未置位即结束 |
| [BUG-749-ifc-approval-zh-display-reason-lost-tool-hash](BUG-749-ifc-approval-zh-display-reason-lost-tool-hash.md) | P1 | contract | 排查中 | 中文化把审批卡的 tool 名与载荷 sha256 删了：用户看不到在批准哪个工具、哪份载荷 |
| [BUG-750-dispatch-coordinator-archived-matter-updatedat-bump](BUG-750-dispatch-coordinator-archived-matter-updatedat-bump.md) | P1 | contract | 排查中 | 归档后派单仍回写 updatedAt：`dispatch-coordinator.ts` 两处 commitMatter 无 archived 守卫，30 天续接窗口被重开 |
| [BUG-751-matter-seq-guard-drops-freshest-snapshot](BUG-751-matter-seq-guard-drops-freshest-snapshot.md) | P1 | contract | 排查中 | BUG-735 的新 matterSeq 守卫会丢掉更「新」的快照：请求序号不等于提交后的服务端快照新度 |
| [BUG-752-concurrent-close-archive-rebumps-updatedat](BUG-752-concurrent-close-archive-rebumps-updatedat.md) | P1 | contract | 排查中 | 并发 `closeAndArchiveMatter` 两次都过 archived 守卫：await 后再 commit，第二次又把 updatedAt 刷新（BUG-728 残留） |
| [BUG-753-localize-audit-detail-erases-security-facts](BUG-753-localize-audit-detail-erases-security-facts.md) | P1 | contract | 排查中 | `localizeAuditDetail` 把不认识的英文详情统一压成一句空话：安全审计表丢掉全部事实（谁被拦、拦了哪条会话/哪个文件） |
| [BUG-754-model-prompt-still-references-old-renamed-ui-label](BUG-754-model-prompt-still-references-old-renamed-ui-label.md) | P1 | audit | 排查中 | 模型可见提示仍指向已改名的界面入口「私人助理」/「← 回到私人助理」：用户会被指去点一个不存在的按钮 |
| [BUG-755-dream-tab-raw-english-host-strings](BUG-755-dream-tab-raw-english-host-strings.md) | P1 | contract | 排查中 | 后台整理记录与恢复仍直出英文宿主串：`lastError` 与自动精简 `summary` 未本地化，纯度测试 fixture 没覆盖到 |
| [BUG-756-review-trigger-raw-english-leak](BUG-756-review-trigger-raw-english-leak.md) | P1 | contract | 排查中 | 记忆「复审」字段直出 `reviewTrigger` 原文：纯度测试 fixture 明明放了 `quarter`，断言却仍要求看到 `复审 quarter` |
| [BUG-757-reader-error-path-bypasses-fmtErr-http-status](BUG-757-reader-error-path-bypasses-fmtErr-http-status.md) | P1 | contract | 排查中 | 阅读器错误路径绕过 fmtErr：源文件读取失败时 zh 界面显示裸 `HTTP 422`，不是中文原因 |
| [BUG-758-errorcode-dictionary-and-coverage-gaps](BUG-758-errorcode-dictionary-and-coverage-gaps.md) | P1 | contract | 排查中 | errorCode 字典与宿主实际发射不闭合 + 76 处 `ok:false` 响应仍无 errorCode：新 fmtErr 兜底把具体原因压成泛化句 |
| [BUG-759-cabinet-panel-activepack-english-id-leak](BUG-759-cabinet-panel-activepack-english-id-leak.md) | P1 | contract | 排查中 | 「我的幕僚」页直出内部蓝图 id：`· 蓝图: executive-cabinet`（zh 纯度 fixture 没设 activePack） |
| [BUG-760-malformed-audit-entry-crashes-cabinet-panel](BUG-760-malformed-audit-entry-crashes-cabinet-panel.md) | P1 | contract | 排查中 | 缺 `detail`/`toolName` 的审计记录让「安全记录」页抛 TypeError：新增的 `localize*` 对不可信 JSONL 字段直接 `.trim()` |
| [BUG-761-audit-kind-tool-policy-ask-missing-zh-label](BUG-761-audit-kind-tool-policy-ask-missing-zh-label.md) | P1 | contract | 排查中 | 安全记录把 `tool-policy-ask` 原样显示成英文枚举：auditKindLabel 的映射表漏了这个真实写入的 kind |
| [BUG-762-zh-cn-purity-cdp-probe-missing-claim-false-green](BUG-762-zh-cn-purity-cdp-probe-missing-claim-false-green.md) | P1 | audit | 排查中 | 宣称的 zh-CN 中文纯度 CDP 巡检并不存在：walk 只在 en 态查纯度，zh 态 allowCjk:true 只查裸 UTC |
| [BUG-763-localize-memory-scope-free-text-becomes-generic](BUG-763-localize-memory-scope-free-text-becomes-generic.md) | P2 | contract | 排查中 | 自由文本 `scope` 被当枚举本地化：英文 scope（如「Q4 planning」）显示成「通用」，丢掉真实适用范围 |
| [BUG-764-localize-verify-meta-leaves-english-field-names](BUG-764-localize-verify-meta-leaves-english-field-names.md) | P2 | contract | 排查中 | `localizeVerifyMetaZh` 只换动词不换字段名：zh 里仍有「checks 字段格式非法」「totals 字段格式非法」 |
| [BUG-765-watermark-advances-on-invalid-json-consolidation](BUG-765-watermark-advances-on-invalid-json-consolidation.md) | P2 | contract | 排查中 | 水位仍会在「无效 JSON / 降级」巩固后推进：垃圾 JSON 只换一次 LLM 调用，后续 archive 不再重试（BUG-731 残留） |
| [BUG-766-mark-matter-seen-bypasses-matter-seq-guard](BUG-766-mark-matter-seen-bypasses-matter-seq-guard.md) | P2 | contract | 排查中 | BUG-735 的 matterSeq 守卫漏了 `markMatterSeen`：迟到 seen 响应可把刚归档的 matters 快照盖回旧状态 |
| [BUG-767-interrupted-dispatch-not-alert-in-sidebar-dot-and-poll](BUG-767-interrupted-dispatch-not-alert-in-sidebar-dot-and-poll.md) | P2 | contract | 排查中 | BUG-721 只修了 role-projection：侧栏 leading dot 与 2s 轮询仍只认 waiting_approval，`interrupted` 派单被当普通状态 |
| [BUG-768-subagent-preview-reregister-key-misses-seat-binding](BUG-768-subagent-preview-reregister-key-misses-seat-binding.md) | P2 | audit | 排查中 | subagent 预览的 re-register key 只含 child session id：同一子会话被重绑到别的席位/事项时不会重新注册 |
| [BUG-769-turn-intent-authority-ignores-retired-session-ids](BUG-769-turn-intent-authority-ignores-retired-session-ids.md) | P2 | audit | 排查中 | turn-intent 的席位权限判定只认 currentSessionId：轮转旧章会回退到主理人的 canDispatch/canConsult |
| [BUG-770-gate-4-misses-cabinet-general-forbidden-plugin](BUG-770-gate-4-misses-cabinet-general-forbidden-plugin.md) | P2 | gate | 排查中 | Gate 4 的物理隔离扫描漏了 cabinet-general 预设：往 general 塞 `dsh-tool-bash` 也不报错（只查 external/sealed） |
| [BUG-771-gate-13-skips-cjk-repo-path](BUG-771-gate-13-skips-cjk-repo-path.md) | P2 | gate | 排查中 | Gate 13 的 REPO_PATH_RE 只认 ASCII：唯一带中文的已跟踪路径 `_dist/安装手册.md` 永远不会被校验 |
| [BUG-772-leftover-1-dui-1-wording-in-zh-ui](BUG-772-leftover-1-dui-1-wording-in-zh-ui.md) | P2 | contract | 排查中 | 术语表已定「1v1 直连/对话 → 单独对话」，但 zh UI 仍有「1 对 1 专项沟通」「1 对 1 专属对话」两处残留 |
| [BUG-773-search-shortcut-hint-wrong-on-non-mac](BUG-773-search-shortcut-hint-wrong-on-non-mac.md) | P2 | contract | 排查中 | 看板搜索的按钮 title 说 `Alt+Ctrl+K`（Mac 说 `Alt+⌘K`），实际快捷键是 `Alt+K`（裸 K 也接受） |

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
