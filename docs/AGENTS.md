# `docs/AGENTS.md` —— `docs/` 写作宪法（V2）

1. **一个事实一个家**：每个契约只有一个权威文件；其他文档链接过去，不抄第二份。
2. **现态主干、单向依赖**：`docs/` 只记录当前已批准并生效的现态契约与指南；严禁在 `docs/` 内链接回 `_backlog/`（门禁 14 硬守）。
3. **链接与路径必须真实存在**：所有相对链接与反引号仓内路径均由门禁 13 机械校验。
4. **扁平 2 层 3 分区**：只允许 `contracts/`、`guides/`、`reference/` 三个子目录，不建嵌套子目录，不写子目录 README；唯一路由总图为 [`docs/README.md`](README.md)。
5. **中文人读**：`docs/` 全文面向维护者使用中文撰写；精确标识符（包名、预设 ID、工具名、路径）保留原文反引号。
6. **决策不写第二份、但必须原地挂链**：`docs/` 没有中心决策账本（禁建 `decisions.md` 或中心 `INDEX.md`）。一个决定的理由、备选与放弃项只住 `notes/`；`docs/` 只写现在是什么，并在对应域合同/主干/指南页用极短指针原地挂靠本域核心 `notes/implemented/` 与全部适用 `notes/rejected/`（Gate 16 按类目强制活拥有者入链，防止孤岛与事实漂移）。

## 一层一个家

| 层 | 职责 | 不属于这里 |
|---|---|---|
| 根 [`AGENTS.md`](../AGENTS.md) | 常驻指令：每次会话都要在上下文里的规则，一到三行一条，指向其家 | 故事、示例、流程细节、从家门口抄一遍的内容 |
| 子树 `AGENTS.md`（如 `packages/dsh-smart-assistant/` · `docs/` · `notes/` · `_backlog/`） | 这个子树的专属指令 | 根文件已经承担的全仓规则 |
| [`packages/README.md`](../packages/README.md) 与包 `README.md` | 包目录地图、依赖方向与单包契约 | 全仓规则（→ 根 `AGENTS.md`）、决策理由（→ `notes/`） |
| [`architecture.md`](architecture.md) | 有序地图：分层、组合、核心包、seam 与扩展点；改 `packages/` 前读它 | 逐包细节与契约（→ `packages/README.md` 与包 `README.md`）、决策理由（→ `notes/`）、实现状态标注 |
| [`contracts/`](contracts/product.md) | 四份薄合同的现态权威 | 理由与备选（→ `notes/`）、验收流水 |
| [`guides/`](guides/bootstrap.md) · [`reference/`](reference/commands.md) | 步骤型操作指南与查表参考 | 设计理由（→ `notes/`） |
| [`policy.md`](policy.md) · [`testing.md`](testing.md) | 门禁清单与测试宪法：每条规则**只在这里**拥有完整定义 | 各契约对同一数字的第二次声明 |
| [`notes/`](../notes/README.md) | Agent Note：为什么这样取舍、被什么击败、放弃了什么、必须验证什么 | 验收流水、提交元数据、切片编号、跑数（→ `_backlog` 收口卡与 `testing.md`） |
| `_backlog/` | 推敲现场与收口台账：验收证据、切片流水、缺陷与调研住这里（入口见仓库根的 `_backlog/AGENTS.md`；`docs/` 不回链它，门禁 14） | 现行契约（→ `docs/`）、持久理由（→ `notes/`） |
| [`.agents/skills/`](../.agents/skills/) | 可复用工作流与专项判断标准 | 产品与运行时契约（→ `docs/` 或源码） |

## slop 清单

在任何文档里搜这些，搜到就删或搬走：

- **重复的规则**——用一个特征短语全仓搜，只留一个家，其余改成链接。
- **越权的历史叙述**——讲清现在的事实，把「当初怎么做的」链到历史所有者（`notes/` 或 git）。
- **实现状态标注**——`已落地`、`待补`、`future: …`、切片编号。状态会烂；仓库布局与包清单才是答案。
- **手抄目录、清单与台账**——测试套件数、门禁计数、文件清单、行数预算：当源码或某个单一真源是权威时，抄一份就是制造漂移。
- **推理流水账**——分步实现叙述、测试走读、大段被否方案推导。正文只留现态结论，并用极短指针链回所属 `notes/implemented/` 或 `notes/rejected/`（短指针是必选项，长篇推导才是 slop）。
- **`implemented/` note 里的 spec 腔**——`应该`、迁移计划、验收清单。已落地的 note 只描述现在是什么。
- **强调通胀**——到处加粗、全大写、「关键的是」。强调留给真正改变行为的那个从句。
- **无出处的本地判据**——声称照搬某个标准，却把本仓旧习惯写成判据混进规则；或被引用成「某某四判据」而没人说得清它出自哪里。每条本地判据必须能指到一篇决定 note，指不到就删。

## 关键决策与已否决路线

- Agent Note 体系与纯两层无索引架构：[Agent Note 体系采纳](../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)、[扁平笔记树与子目录阈值](../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md)
- 已否决（勿重引）：[强制 note 存在性门禁、编号索引与文档字数硬预算](../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)
