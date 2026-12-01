---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-124：gate 15 只查「卡在索引里」、不查「索引里的卡是否存在」；`_backlog/bugs/` 则完全没有门

> 严重级别：P2（台账可信度）｜发现：2026-12-01（自主审计，在一次性克隆里双向实测）｜状态：已修（排查中 → 修复就绪 → 修复落地；授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — 探针 + 单测 + 全门禁 ｜ 去向：none）

`_backlog` 的两份索引现在靠自觉维持。改了名、删了卡、或手滑写了一行幽灵，没有任何机械检查会红——而索引正是「下一步做什么」的唯一入口。

## 现象与现场证据

三组实测，都在 `git clone --local` 的干净克隆里做，不动工作树：

1. **反向不查**：在 `_backlog/issues/README.md` 表格里插入 `| [261201-ghost](261201-ghost.md) | 推敲中 | 幽灵 |`，磁盘上没有这个文件 → `ok gate 15`。
2. **正向会查**：新建 `_backlog/issues/261201-orphan.md`（有 frontmatter `status`）但不入索引 → `FAIL gate 15 — not listed in _backlog/issues/README.md`。
3. **bugs 侧完全无门**：向 `_backlog/bugs/README.md` 的活跃清单追加一行指向 `BUG-999-nope.md` → 16 道门无一失败。

## 根因（读码确认）

[`checks/gates/docs-collab.mjs`](../../checks/gates/docs-collab.mjs) 的 gate 15 只实现 `card → README` 一个方向：

- `_backlog/issues/`：遍历磁盘卡，断言每张都有 `status:` 且出现在 README；
- `_backlog/research/`：遍历目录，断言每个都进了 `research/README.md`。

**没有** `README → disk` 的解析，`_backlog/bugs/` 也不在扫描范围内。

## 影响

- 重命名或归档一张卡之后，索引里会留下一条永久幽灵行，而门禁全绿；
- `Next BUG ID` 与磁盘最大号失配无人拦（本轮 6 张卡的号是我手改的）；
- 卡的 `severity` / `opened` 缺字段无人拦，严重级写出 `P3`/`P4` 这种词表外的值也无人拦（本轮我实际写出过一次，是自查才发现）；
- 一句话：**索引的准确性目前只有「写它的那个 agent 当时很小心」这一条保证**。

## 复现

1. `git clone --local --shared . runtime/tmp/x/repo`；
2. 在 `_backlog/issues/README.md` 表格加一行指向不存在的 `261201-ghost.md`；
3. `node checks/verify/run.mjs --fast` → gate 15 `ok`（对照：不加索引只建卡文件，则 gate 15 红）。

## 修复方案（候选，未选定）

1. **补反向**：gate 15 解析两份 README 表格里的相对链接，逐个断言磁盘存在（与 BUG-119 同一手法：解析路径再判断，不靠字面包含）。
2. **把 bugs 纳入同一套门**：`status` / `severity` / `opened` 必填、`severity ∈ {P0,P1,P2}`、`Next BUG ID == 磁盘最大号 + 1`、活跃清单双向一致。

两条可以一次做完；只做 1 会让 bugs 继续裸奔。

## 修好定义

- `pnpm probe:gates` 中对应探针由 `expect: 'miss'` 升为 `'catch'`，且整表符合预期；
- `tests/checks/v2-gates.test.mjs` 内新用例通过；
- `pnpm verify` 全绿。

## 修复结论

已达成上面三条，证据见同次提交的探针表与单测输出。
