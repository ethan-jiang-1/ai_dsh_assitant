---
status: 已结
opened: 2026-11-30
---

# 收口：把上游 DSH 的 Agent Note 体系内化为本仓决策记忆宪法

> 立卡：2026-11-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-30-agent-note-system-adoption.md](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)） ｜ 可关闭：是 ｜ 结案：2026-11-30
>
> 审查：agent — 机械 `pnpm check` 全绿（typecheck 0 错、168 测试通过 / 1 自跳、门禁 17/17）+ 语义自审（跨面：门禁核 / 语料 / 文档合同 / 技能 / 诊断探针 / 归档封条）。用户验收：方向由用户两次拍板（全套照搬上游、不留自创变体、删除 `docs/decisions.md`、把它升到宪章层），实现细节未逐条验收。
>
> 授权来源与状态史：本轮用户先以「完全借鉴 DSH…别短视」批准全套结构迁移与删除决策账本；中途追加「一定要在 repo 里内化，上宪章…哪些是、哪些不是、进到哪儿都得有判断」。状态史：推敲中 → 待落地 → 已结（同改动归档）。

**问题与期望结果：** `notes/` 长期只有四个扁平目录与一份留存四判据，其余靠自觉。几个纪元之后暴露的不是「记得太少」而是「记下的在腐烂且无人发现」：九篇同期 note 六种自创骨架；备选只写在四篇里（三个不同标题）；一篇活着的 note 至今写着「客户端 `<1,000` 行 / 953 行」而客户端已 2,178 行（预算两次上调，真源在 `docs/policy.md`）；提交 SHA、套件数、截图路径、切片编号灌进 note；同一个决定在 `notes/`、`docs/decisions.md`、`docs/contracts/` 三处各存一份；没有删除路线，语料只增不减。期望：把上游 `vendor/dsh/.agents/notes/` 那套被三百余篇活跃 note 与九百余个冻结归档主题敲打过的体系整体搬进来，并把它升到宪章层（根 `AGENTS.md` 常驻规则 + 一份校准过的判断技能），使今后每条新 note 的「该不该写 / 算什么类 / 放哪儿 / 删还是归档」都有可执行的判断依据。

**当前情况：** 已落地并收口。体系规则见 [`notes/README.md`](../../../notes/README.md)，收件与取代巡检见 [`notes/AGENTS.md`](../../../notes/AGENTS.md)，新鲜度义务见 [`notes/implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md)，冻结与封条见 [`notes/archived/AGENTS.md`](../../../notes/archived/AGENTS.md)，判断标尺见 [`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md)，设计取舍见[去向 note](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)。

## 外部结果三要素

- **触发：** 任何一次「要不要记一条 note / 记完放哪儿 / 旧 note 是不是该冻结」的判断，以及任何改动 `notes/` 结构的变更。
- **用户得到：** 一个只有统一骨架、每篇都带真实备选、且不会悄悄说假话的决策语料；一道会红的门禁（树 / 格式 / 冻结）与一条只追加的归档封条；一条「决定只有一个家」的常驻规则。
- **完成条件：** 存量全部迁移并重写；`pnpm verify` 门禁 16 红绿可控；封条可追加不可改；`docs/decisions.md` 及其入链清零；根 `AGENTS.md` 携带常驻规则；判断技能可独立执行。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | 树改为 `{lifecycle}/{class}/yyyy-mm-dd-topic.md`，lifecycle 与 class 均为封闭集合，禁 `INDEX.md` | 门禁 16a 负例全部见红：未知 class `writing`、深度 4、`INDEX.md`、生命周期根下的 `README.md`、`.zh.md`、未知生命周期目录 |
| AC-2 | 每条活跃 note 满足头部块 + 生命周期骨架 + 强制 `## Alternatives considered`；`implemented/` 禁提案期标题 | 门禁 16b 负例全部见红：坏头部、错状态文法（含跨目录状态）、非 `## Problem` 开头、缺备选、`## Plan` 混入 implemented、重复 `Status:` 行 |
| AC-3 | 归档冻结：`Status: implemented` + `Archived: YYYY-MM-DD`；`manifest.json` 由 `--write` 只追加，门禁检测已封存内容被改、文件缺失、未封存新文件 | 门禁 16c 负例全部见红：缺 `Archived:`、非法日期、非 `implemented` 状态、`archived/implemented/`、封条哈希被改、未封存新文件、**已封存文件被删**；`pnpm verify-notes-archive` 在封条不符时拒绝 `--write`。**边界**：清单与内容同仓，两者被协调改写（删文件同时删条目、改内容同时改哈希）只能靠 git 历史发现——与上游同构，已在 `notes/archived/AGENTS.md` 写明 |
| AC-4 | 存量 11 篇全部迁移并重写为新骨架：决定与负知识逐条保留，验收流水与提交元数据剥离，过期事实就地改准 | 11 篇全部迁入 class 目录；正文 465 → 526 行（+61，补备选与负知识所致）；`## Alternatives considered` 11/11；`<1,000 行` 旧事实改指 `docs/policy.md`；`## Testing` 引用的测试文件逐个核实存在 |
| AC-5 | 决定只有一个家：`docs/decisions.md` 删除，其入链清零；`docs/AGENTS.md` 补「一层一个家」表与 slop 清单 | `git grep decisions.md` 仅剩历史归档与本卡/note 的叙述；活跃树里最后一处依赖退役决策 ID 的 [`_backlog/methods/bug-to-fix.md`](../../../_backlog/methods/bug-to-fix.md) 已改为指向门禁 2 与安全合同；门禁 13、14 绿；`docs/README.md` 增「决策理由不住 docs/」路由行 |
| AC-6 | 宪章层：根 `AGENTS.md` 新增常驻规则 11 | [根 `AGENTS.md`](../../../AGENTS.md) 第 11 条「决策记忆的家」 |
| AC-7 | 判断可执行：技能覆盖「该不该写 / lifecycle / class 与 tie-break / 取代巡检 / 删 vs 归档（含本仓校准样本）/ 归档封条」 | [`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md)；`probes/diagnose/diagnose-core.mjs` 的 dev-skill 标记同步改名 |
| AC-8 | 门禁不新增编号：全部折进门禁 16，`wiring` 仍通过 | `checks/verify/run.mjs` 门禁 16 聚合 4 个 core；`wiring` 绿；`docs/policy.md` 第 16 行同步 |
| AC-9 | 全仓地板绿 | `pnpm check` 退出 0：typecheck 0 错；168 通过 / 1 self-skip（`live` lane 无 Key）；门禁 17/17 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 门禁核 | 完成 | 新增 [`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs)（tree / format / archive 三段；`noteArchiveArtifactProblems` 拆出供封条工具复用）；`docs-collab.mjs` 只留 `skillsHomeProblems`；门禁 16 聚合 4 个 core，`wiring` 绿 |
| S2 封条工具 | 完成 | 新增 [`checks/verify/seal-notes-archive.mjs`](../../../checks/verify/seal-notes-archive.mjs) + `pnpm verify-notes-archive`；`--write` 输出 `sealed 1 new artifact(s), 1 sealed in total`；只读复跑 `1 sealed artifact(s), all hashes match` |
| S3 树迁移 | 完成 | 11 篇 `git mv` 进 `implemented/{architecture,feature,testing}` · `archived/feature` · `rejected/architecture`；删 4 份生命周期 `README.md`；`notes/proposed/.gitkeep` 保留空生命周期 |
| S4 语料重写 | 完成 | 11 篇按统一骨架重写；正文 465 → 526 行（+61）；提交 SHA / 套件数 / 截图路径 / 盲审裁决 / 切片编号全部回收口卡；过期预算事实改指 `docs/policy.md`；护栏清单改指门禁 2 |
| S5 宪法 | 完成 | 根 `AGENTS.md` 第 11 条；`notes/README.md` 增「什么不算 note」表与「怎么放（判断顺序 + tie-break）」；`docs/AGENTS.md` 增「一层一个家」表与 7 条 slop 清单；`docs/README.md` 增路由行 |
| S6 判断技能 | 完成 | `note-archive-judgment` → `agent-note-judgment`，扩为全生命周期校准判断，含 6 组本仓真实样本（keep ×4 / archive ×1 / borderline keep ×1）与 delete 判据 |
| S7 撤掉第二份 | 完成 | 删除 `docs/decisions.md`；修 `README.md`、`docs/README.md`、根 `AGENTS.md`、`_backlog/methods/{README,issue-to-note}.md`、`docs/policy.md`、`tools/maintenance/sync-dsh.mjs`；`_backlog` 内 11 篇移动 note 的入链机械修复 |
| S8 负例测试 | 完成 | [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) 新增 3 个 `it`（树 / 格式 / 归档），逐条断言目标消息；修一个真 bug：`listRelative` 递归未传 base 导致嵌套文件被当扁平文件 |
| S9 顺带漂移修复 | 完成 | `docs/contracts/security.md` 与 `docs/README.md` 的「4 条 DSH 跨版本护栏」改 5 并补第 5 条正文（门禁 2 实际守 5 条；根 `AGENTS.md` 早已写 5）。**这是本片唯一未被用户请求的改动**：它与本片「事实要么准要么别说」直接冲突，因此保留，但它本该单独成卡 |
| S10 自审与复审修复 | 完成 | 两个独立子代理（Standards / Spec 两轴）+ 自查在真实树上做变异测试，共修 12 处：`465→526` 假证据（3 处）、退役决策 ID 残留在活跃方法卡、`7b` 补进 `policy.md`、`pnpm verify-notes-archive` 补进 `commands.md`、上游语料数从错误的 1,273 改成准确量级、`.i18n.yaml` 与杂散文件不再能溜进树、封条写入改临时文件 + rename、`Archived:` 三类失败分开报、测试去空断言/去重复/改用具名哈希/补「已封存文件被删」负例、归档 note 出链修正后重切封条、类目表去掉同一文件内的二次复述 |

## 方案与取舍

- **采：整体照搬上游。** 路径编码、封闭类目、固定头部块与骨架、强制备选、删除路线、取代巡检、冻结封条与只追加清单——一条不改。上游用三百余篇活跃 note 与九百余个冻结归档主题验证过这套；本仓的问题正是「自创轻量版」。
- **采：折进门禁 16，不新开第 17 条。** 门禁 16 本就拥有 `notes/` 与技能；新增编号会破坏「16 条精兵门禁」的单一计数叙事（先例：测试五级台阶折进门禁 2）。
- **采：单语。** 上游的 en/zh 双语对 + `.i18n.yaml` 逐节哈希服务「同时发行两个市场」；本仓产品与维护者只有中文读者。机器 token 与小节名保留英文原样（上游 `.zh.md` 也这么做），门禁**拒绝** `.zh.md` 以防半采纳。重新引入条件写进 `notes/README.md`。
- **否：保留扁平四目录只加格式门禁。** class 轴是上游用规模换来的一条结论：`architecture`（发布的源码怎么组织）与 `process`（围绕它的工具与门禁）混在一起，「这算不算架构决定」永远要重吵；找东西只能靠搜索。
- **否：`docs/decisions.md` 降级为纯链接表。** 只要它存在，下一个人就会往里补「一句话决定」；漂移的根不是摘要长度，是第二份存在。中心化索引本身也被上游明令禁止。
- **否：现在就上双语层。** 没有第二个语言市场，配对操作只会让每次编辑变贵、文件数翻三倍。
- **否：只约束新 note、存量不动。** 那篇写着 `<1,000` 的活 note 会继续被当权威，而它已错了 2.2 倍。迁移一次性，漂移持续。
- **否：关掉封条只靠纪律。** 封条是唯一能发现「归档文件被悄悄改过」的机制；纪律在 900 篇规模上从未成立，在 1 篇规模上也没理由假设它成立。
- **缓：一个自然段一行（上游 `verify-md-wrap`）。** 需一次全仓文档改写才配得上机械校验，单改 `notes/` 会变成半采纳；留给下一次文档层整理。

## 仍未取

- **一段一行（`verify-md-wrap`）与字数预算**：本仓 `docs/` 仍是硬换行，需整层改写后再上机械校验。
- **`_backlog/_archive` 里的一条既存死链**：`261127-clean-slate-long-term-options.md` 指向 V2 已删除的 `2026-09-29-openviking-adoption-rfc.md`，属历史现场，本次未动。

## 关闭条件

`pnpm check` 全绿且 `## 切片台账` 每片有实跑证据；`notes/` 无遗留旧路径引用；本卡与去向 note 在同一改动内归档。
