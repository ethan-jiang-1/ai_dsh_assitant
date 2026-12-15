# research/ · 研究题与活跃材料

研究按**研究题**组织：一个研究题 = 一个目录 + 一张题名页（`README.md`）。题名页是这轮研究的**名头**：
它回答「研究什么、服务谁、长出了哪些卡、有哪些材料」。材料住在题名目录内；研究的最后一个活消费者
离开后，整个目录原样迁入 [`_archive/research/`](../_archive/research/README.md)。

总流程见 [_backlog 入口](../README.md)；与 issue / bug 的边界见 [AGENTS.md](../AGENTS.md)。

## 一个研究题长什么样

```
research/
  README.md              ← 本页：活跃题名索引
  <topic>/               ← 研究题（目录名 = YYMMDD-稳定 slug，归档不改名）
    README.md            ← 题名页（不是研究正文）
    YYMMDD-<slug>.md     ← 研究正文
    <asset>.png / .svg   ← 同题资产
```

题名页模板（`> 结论：` 在 `已定性` 时填；`> 归档：` 行只在归档后填）：

```markdown
---
status: 调研中
opened: YYYY-MM-DD
---

# <名头>：<一句话>

> 状态：调研中 ｜ 立题：YYYY-MM-DD
> 问题：这轮研究要回答什么
> 消费者：<正在使用它的卡、note、触发行或方向判据；写相对链接>（历史消费者另起一句）
> 产出的卡：<研究结束后由它新立的卡；没有写 —>
> 结论：<已定性时填；证据评审后的结论>
> 归档：YYYY-MM-DD（归档后补）

## 材料
| 文件 | 作用 | 日期 |
|---|---|---|
| [YYMMDD-<slug>.md](YYMMDD-<slug>.md) | 一句话作用 | YYYY-MM-DD |
```

## 状态怎么翻

frontmatter `status` 是研究题当前阶段的唯一家；题名页 `> 状态：` 镜像它。状态只有两个：`调研中` → `已定性`。归档是移动 + `> 归档：`，不是第三个状态。

| From | 守卫 | To | 谁 |
|---|---|---|---|
| （开题） | 研究题成立、题名页与材料就位 | 调研中 | agent |
| 调研中 | 问题已答 + `> 结论：` 非空 + `> 产出的卡：` 已链 + 证据评审 | 已定性 | agent |
| 已定性 | 最后一个活消费者离开 | 归档（status 保持 `已定性`） | agent |

`已定性` 是结论态；结论被证伪或出现新问题 = 引用旧题开新题，不把旧题改回 `调研中`。

## 约定

- **目录名**：`YYMMDD-<slug>/`，日期 = 研究题首写日；slug 小写 kebab-case，归档不改名。
  （沿用本仓 `YYMMDD` 六位口径；不用全日期，也不给目录追加第二套日期格式。）
- **题名页**：frontmatter `status: 调研中 | 已定性` + `opened: YYYY-MM-DD`；`> 状态：` 镜像 frontmatter，三行名头 `> 问题：` / `> 消费者：` / `> 产出的卡：` 必填——缺一行就是名头没交代清楚；`> 结论：` 在 `已定性` 时非空；`> 归档：` 只在归档区写。材料表逐份点名 `.md` 文件；资产（图片、原型）按文件或目录点名即可。
- **材料名**：`YYMMDD-<slug>.md`，日期 = 材料首写日。frontmatter 首字段 `topic`、第二字段 `intent`，
  **不写 `status`**（由评审把关，不把原料伪装成结论）。`topic` 说这份材料自己（自由文本），**不再与目录名挂钩**；旧料的
  `定位` / `技术` / `使用` / `自更新` / `记忆面板` / `上游` 保留不改。
- **消费者与产出的卡**：消费者 = 现在还在取用这轮研究的卡、note、触发行或方向判据；已结的卡写在
  「历史消费者」一句里。产出的卡 = 研究结束后由它长出来的 issue / bug 卡。两者都写相对链接，没有就写 `—`。
- **生命周期——跟着消费者走**：活跃区的研究题必须至少有一个活消费者；`调研中 → 已定性` 后，最后一个离开时
  `git mv` 整个题名目录到 `_archive/research/<topic>/`，题名页补 `> 归档：YYYY-MM-DD` 并把
  `> 消费者：` 行改成 `> 历史消费者：`，status 保持 `已定性`；归档索引只加题名一行。材料可以供多个消费者使用；归档后仍可被引用，
  引用不等于让研究「复活」。入归档满 30 天且确认常青结论已晋升进 `docs/` 或 `notes/` 后，可按 [`../_archive/AGENTS.md`](../_archive/AGENTS.md) 经 `pnpm backlog:gc -- --include-research --apply` 转入 L1/L2 冷史。
- **材料无 status**：不把原料伪装成结论。题名页的 `status` 是研究题当前阶段的唯一家；活跃研究目录与本页索引的双向一致由 `pnpm verify` 的
  Gate 15（[`checks/gates/docs-collab.ts`](../../checks/gates/docs-collab.ts)）机械对账；题名页的 `status` / `opened` / `> 状态` / `> 结论` / 名头三行、材料逐份点名且无 `status` 与证据质量由评审把关（Gate 15 只核验活跃目录与本页索引双向存在，不证正文、URL 或实现效果）。
- **卡片怎么链**：卡直接链材料路径（`research/<topic>/<file>.md`），不必改链题名页；题名页负责把
  材料与消费者对起来，是这轮研究的入口而不是卡的指针。

## 索引

一题一行；逐文件清单住在各题的题名页，不在本页重复。状态住题名页 frontmatter，索引不复制第二份。

| 名头 | 问题 | 消费者 | 材料 |
|---|---|---|---|
| [261215-dream-memory-and-skill-consolidation](261215-dream-memory-and-skill-consolidation/README.md) | 网上所说的「DREAM 机制」（定时/空闲整理 memory、skill）到底是什么，有哪些真实实现，值不值得为私人助理借鉴 | 用户（立题人）；[261215-dream-consolidation-mechanism.md](../issues/261215-dream-consolidation-mechanism.md)（DREAM 机制）；[261215-memory-experience-redesign.md](../issues/261215-memory-experience-redesign.md)（记忆体验） | [261215-dream-mechanism-research.md](261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md) |
| [261215-memory-experience-redesign](261215-memory-experience-redesign/README.md) | 记忆区历史上为何一直让人不知所措，如何做到默认不操心又保留清晰可管的路径；DREAM 如何融入，以及其内部状态/数据底座/容错如何设计 | 用户（立题人）；独立 reviewer；[261215-memory-experience-redesign.md](../issues/261215-memory-experience-redesign.md)（记忆体验）；[261215-dream-consolidation-mechanism.md](../issues/261215-dream-consolidation-mechanism.md)（DREAM 机制） | [评审交接](261215-memory-experience-redesign/261215-review-brief.md) · [研究底稿](261215-memory-experience-redesign/261215-memory-experience-research.md) · [HTML 评审稿](261215-memory-experience-redesign/261215-memory-experience-presentation.html) · [状态与容错深潜](261215-memory-experience-redesign/261215-dream-state-and-fault-tolerance.md) |

归档题名见 [_archive/research/README.md](../_archive/research/README.md)；本页只列活跃题名。

## 收什么 / 不收什么

- **收**：服务活跃卡、值得保留的调研材料——推敲时攒的、被卡引用的、喂毕业判断的；半成品合法。
- **不收**：抛弃型草稿（按 [AGENTS.md](../../AGENTS.md) 留在树外）；价值越过所有卡的留存型参考
  （持久结论进 [notes](../../notes/README.md) 的决定 note，不另留调研目录）。

## 维护

- 新研究先建题名目录与题名页，再写材料；不要先在 research 根落文件，也不要为一份材料新开一个题
  ——它属于哪个研究题就进哪个目录。
- 同一研究题追加材料：放进题名目录，并在同一次改动里更新题名页材料表与索引的「材料」列。
- 题名页的「消费者 / 产出的卡」随卡的生命周期更新；没有活消费者时整目录迁归档。
- 本页只列活跃题名一行；归档索引一题一行。逐文件清单不在两个索引里重复。
