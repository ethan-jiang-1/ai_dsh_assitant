# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-662，Next BUG ID = 663。**日常报 bug 只需直接读取并自增这一行的 `Next BUG ID`**（绝不需要打开或修改 `_backlog/_archive/ledger.json`，也无需翻扫归档目录）；本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)、[`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 与 `_backlog/_archive/ledger.json`（已出树冷水位线 `watermark.maxPrunedBugId`）四者取最大号加一，是 `pnpm verify`（Gate 15）在校验阶段自动执行的防回退兜底；`ledger.json` 仅在定期执行 `pnpm backlog:gc -- --apply` 时原子更新。

## 活跃清单

| 卡 | 严重级 | 状态 | 一句话 |
|---|---|---|---|
| [BUG-653](BUG-653-mcp-web-name-classification-false-positives.md) | P1 | 排查中 | `isBrowserOrWebTool` 的 MCP 名称关键词匹配过宽，`*_search_*` / `*_fetch_*` 类业务 MCP 被当成公网工具：非 URL 参数撞 URL 白名单被硬拒、`confidentialRead` 下整工具被拒 |
| [BUG-654](BUG-654-companion-declared-remote-route-bypasses-fs-fences.md) | P1 | 排查中 | `pathSemantics: 'remote-route'` 由被约束的伴生插件自行声明即可关闭 5c/5d 全部本地路径围栏，写能力 MCP 可越界写宿主任意不存在的路径 |
| [BUG-655](BUG-655-mcp-mutating-verb-list-gaps-bypass-write-fences.md) | P1 | 排查中 | MCP 写语义动词表缺 `commit/push/store/insert/add/apply/upload/import/reset/restore/merge/run/execute` 等，写能力 MCP 逃过只读席位与写围栏检查 |
| [BUG-656](BUG-656-xlsx-silent-cell-truncation-and-corrupt-mislabel.md) | P1 | 排查中 | `read_document` 对宽表 `.xlsx` 静默截断到 4096 个非空单元格（无 `truncated` 标记），且列号越界被误报为「ZIP 损坏」并整簿丢弃 |
| [BUG-657](BUG-657-external-deliverable-ingest-curated-trust.md) | P1 | 排查中 | `cabinet-external` 席位产出的交付物经 `ingest-deliverable` 进共享知识库时被标为 `trust: curated`，外源内容洗白进入全员可信集合 |
| [BUG-658](BUG-658-kb-ingest-readme-filename-collision.md) | P1 | 排查中 | 知识入库按原文件名落盘，交付包主文件惯例 `README.md` 导致共享知识库被反复覆盖（后一次入库覆盖前一次内容，旧版只落 `.archive/`） |
| [BUG-659](BUG-659-preset-switch-clamp-misses-tier-only-disable-native-tools.md) | P1 | 排查中 | `BUG-649` 的档位切换裁剪不完整：`disableNativeTools` 里「源档合法、目标档不继承」的工具（如 `session_recall`）未被裁掉，UI 切档仍稳定 400 |
| [BUG-660](BUG-660-collection-level-trust-ratchet-degrades-curated-handbook.md) | P1 | 排查中 | 单篇外源文档入库就把整个知识集合 `trust` 升级为 `external-untrusted`，共享手册/协同规范被整体降级为「不可信外源数据」 |
| [BUG-661](BUG-661-collections-form-index-ingest-orphan-invisible.md) | P1 | 排查中 | 知识目录使用 `collections:` 形态 `index.yaml` 时，入库文件写到集合根却无人索引（`kb_search` 永远 0 命中、`trust` 也不棘轮），入库静默变空操作 |
| [BUG-662](BUG-662-memory-panel-dismiss-on-applied-proposal-409.md) | P2 | 排查中 | 记忆面板对「已生效（`applied`）」的进修提案仍渲染「忽略」按钮，点击必得 409「is not pending」错误提示 |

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

修完就 `git mv` 到 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)，文件名不变，frontmatter 的 `status` 改成 `已修`，状态行补修复结论与 `审查：`。查明了、还没修的，进 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md)，`status` 改 `待修`——挂起不是修好（该池永久豁免 GC）。入归档后的热窗、水位线防回退与 L2 还原规程见 [`../_archive/AGENTS.md`](../_archive/AGENTS.md)。卡与去向载体（note/trigger）同变更；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
