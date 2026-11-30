---
status: 已结
opened: 2026-11-30
---

# 收口：把 implemented note 的现态引用变成门禁，并修掉存量死链

> 立卡：2026-11-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-30-agent-note-system-adoption.md](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)） ｜ 可关闭：是 ｜ 结案：2026-11-30
>
> 审查：agent — 变异测试真红：往一篇真实 note 追加 `docs/does-not-exist.md` → 门禁 16 FAIL 并点名该文件 → 还原后 16/16 绿；负例测试断言 6 条（死路径、死链接、探索层链接、冻结层链接、层名放行、代码块放行、proposed 不查）；`node checks/verify/run.mjs --fast` 全绿。
>
> 授权来源与状态史：用户本轮批准切片「A. 修 6 条死链 + 2 条形状门禁」。状态史：推敲中 → 待落地 → 已结（同改动开卡与归档）。**一处对批准内容的偏离**：第二条门禁原计划是「note 里的数字必须带 owner」，实施前判定该规则不可靠（正则误报 `Day-0 行为`、漏报 `1,000 行以内`、同句任意路径即可绕过），改为「不得依赖探索层与冻结层」，理由记入去向 note 的备选节。用户批准的是一对形状门禁，第二条的形态由本轮 owner 重新选定并在此披露。

**问题与期望结果：** `notes/implemented/` 的规范要求事实随交付就地更新，但这条义务没有任何检查：门禁 13 的链接与路径扫描只覆盖 `docs/**` 与 4 个 notes 规则文件，note 正文不在作用域内。实测 6 条死引用（`docs/decisions.md`、`docs/i18n/README.md`、`packages/AGENTS.md`、`seeds/default-showcase/` ×2、`.agents/notes`）分布在 4 篇，而同一时刻 `pnpm verify` 16/16 全绿。期望：让「note 引用了不存在的东西」与「现态 note 依赖会被搬走的层」在提交前变红，并且存量清零。

## 外部结果三要素

- **触发：** 任何一次改路径、删文件、移目录、把提案毕业、把 note 归档的变更。
- **用户得到：** 一篇不会引用幽灵文件的 `implemented` 语料；改坏时门禁点名到文件与那一条引用；退役的构件不再被现态 note 当成活着的家。
- **完成条件：** `implemented/` 正文里的仓内路径与相对链接全部解析；6 条存量死链清零；两条规则有负例；契约三处同步。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | `implemented/` 正文的反引号仓内路径与相对链接必须解析（相对仓根或两个包根）；fenced 代码块除外 | 负例：`docs/gone.md`（路径）与 `../../../docs/gone.md`（链接）均报 `does not resolve`；放行例：`docs/policy.md`、`src/index.ts`、代码块内的 `cat docs/gone.md` |
| AC-2 | 不得指向 `_backlog/`、`notes/proposed/`、`notes/archived/{class}/` 里的文件；层名本身可点名，规则与机具文件除外 | 负例：`_backlog/issues/…` 链接报 `points into the exploratory backlog`；`notes/archived/feature/…` 报 `points into frozen history`；放行例：三个层名的裸引用、`notes/archived/manifest.json` |
| AC-3 | 只查 `implemented/`；`proposed/` 允许引用未建文件，`rejected/` 与 `archived/` 是冻结快照 | 负例测试里 `proposed/` 的死路径不产生告警 |
| AC-4 | 存量 6 条死链全部改准，不靠加标记绕过 | 4 篇 note 就地改准；采纳 note 里被本变更删除的那份决定索引改写成「`docs/` 下那份决定索引」而非路径 |
| AC-5 | 契约同步：规则、门禁说明与政策表一致 | [`notes/README.md`](../../../notes/README.md) 新增「正文里的仓内引用」节；[`notes/implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md) 写明义务已有一半机械；[`docs/policy.md`](../../../docs/policy.md) 门禁 16 行改「树/格式/正文引用/冻结归档」 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 清存量 | 完成 | 6 条死链改为真实路径或改写为「不写路径写理由」；`docs/decisions.md` 的 4 处指称全部改写（含被本变更删除前后的两处自指） |
| S2 门禁核 | 完成 | [`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs) 新增 `noteBodyProblems`（引用解析 + 层依赖 + 层名放行 + 代码块跳过）；折进门禁 16，未新增门禁号 |
| S3 接线 | 完成 | [`checks/verify/verify-checks.mjs`](../../../checks/verify/verify-checks.mjs) 导出 + [`checks/verify/run.mjs`](../../../checks/verify/run.mjs) 真实调用；`wiring` 元门禁绿 |
| S4 负例 | 完成 | [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) 新增 1 个 `it`、7 条断言，逐条点名目标消息；真实树变异测试见审查行 |

## 方案与取舍

- **采：折进门禁 16。** 门禁 16 已拥有 `notes/`；新开编号会破坏「16 条精兵门禁」的单一计数（先例：测试五级台阶折进门禁 2）。
- **采：只查 `implemented/`。** 提案要能写还没建的文件；`rejected/` 与 `archived/` 是冻结快照，可编辑性为零。
- **采：包根也解析。** note 会引 `src/index.ts` 这类包内路径，只认仓根会把正确引用判死。
- **采：层名可点名。** 三个层名是规则自己的词汇；不许点名会让「写清规则」和「过门禁」自相矛盾。边界定在「层里的具体文件」。
- **否：禁止 note 里的数字（原计划的第二条门禁）。** 见状态行的偏离说明。
- **缓：门禁号→内容的时效。** 「门禁 7 守住 2,500 行」这类引用，号存在而内容会变；能查的只有号存在，内容仍靠人读，留给 M4 体检。

## 关闭条件

`pnpm verify` 与新增负例全绿且真实树变异测试见红；6 条存量死链清零；三处契约同步；本卡与去向 note 同变更归档。
