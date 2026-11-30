---
status: 已结
opened: 2026-11-30
---

# 收口：卡的去向默认 `none`，写 note 前先答「谁拥有这个决定」

> 立卡：2026-11-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-30-note-intake-owner-first.md](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)） ｜ 可关闭：是 ｜ 结案：2026-11-30
>
> 审查：agent — 机械 `node checks/verify/run.mjs --fast` 15/16 → 16/16（中途只有 research 未入索引一条，修完后绿）；语义自审（三份契约说的是同一条规则、`bug-fix` 特例在上游数据与本仓入口上都能成立）。用户验收：本轮用户明确点名「去调整 issue 往 note 上转那个地方」「bug 往往不会是出 notes」「尽量固化到流程里」。
>
> 授权来源与状态史：用户本轮点名要求调整收件口径并把 DSH 原生思路固化进流程。状态史：推敲中 → 待落地 → 已结（同改动开卡与归档）。

**问题与期望结果：** 收件入口是 issue/bug 卡，`去向` 五值里三个指向 `notes/`，但关闭卡的动作里没有一步是「这条决定是否已被现有 note 拥有」。能否进 note 取决于写卡 agent 的判断；异构 agent 口径不可比，且没有记录能事后分辨。上游 `implemented/` 296 篇中 `bug-fix` 仅 11 篇（3.7%），因为它的入口不是 bug 驱动；本仓恰好相反，照搬去向表会把例外变成常规。期望：默认 `none`，note 是例外；「谁拥有这个决定」先于「写在哪」。

## 外部结果三要素

- **触发：** 关闭任何 issue / bug 卡、为结论选 `去向` 的那一刻。
- **用户得到：** 一个 note 不再随卡数线性增长的语料；缺陷的理由留在卡与测试里，不被抄成第二份会漂移的事实。
- **完成条件：** 三份契约（`_backlog/AGENTS.md` 去向节、`_backlog/methods/issue-to-note.md` §0、`notes/AGENTS.md` 收件节）说的是同一条规则；去向 note 记录了备选与否决理由；后续卡按新默认执行。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | `去向` 默认 `none`，且写清「已拥有 / 部分重叠 / 都没有」三种判断 | `_backlog/AGENTS.md` 去向节新增默认值段与 owner 检查句 |
| AC-2 | 判断顺序成为可执行步骤，而不是一句原则 | `_backlog/methods/issue-to-note.md` 新增 §0（三档 + bug 特例 + 上游分布） |
| AC-3 | note 侧收件规则同口径 | `notes/AGENTS.md` 收件节新增「默认是 `none`，note 是例外」与「零 note 是合法收尾」 |
| AC-4 | 决定与其备选有持久记录 | [`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)（4 条被否路线 + 代价） |
| AC-5 | 不发明新门禁 | 未改 `checks/`；门禁 16 不变；`wiring` 绿 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 去向默认值 | 完成 | `_backlog/AGENTS.md`：默认 `none` + owner 检查 + bug 卡默认 `none` |
| S2 路由方法 | 完成 | `_backlog/methods/issue-to-note.md`：新增 §0；`Output` 行补「`none` 也是目的地」 |
| S3 收件口径 | 完成 | `notes/AGENTS.md`：收件节补默认值与 bug 特例 |
| S4 决定记录 | 完成 | 新 note（`process`）：Problem / Decision / 4 条被否备选 / Consequences / Testing |
| S5 机械地板 | 完成 | `node checks/verify/run.mjs --fast` 16/16 绿（门禁 13/15/16 覆盖链接、索引与 notes 树） |

## 方案与取舍

- **采：默认 `none`。** note 是例外，不是收尾动作；`none` 必须说理（链已有载体）。
- **采：owner 检查先于去向。** 它把「写不写」从偏好题变成查找题：已拥有 → 链；部分重叠 → 就地更新；都没有 → 才过四判据。
- **采：`bug-fix` 默认不写。** 缺陷的 why 住根因与复现测试；只有修复暴露持久权衡才写。
- **否：照搬上游去向表不改。** 入口前提不同，照搬的是分布不是规则。
- **否：只禁 campaign 型命名。** 治的是「一篇装五条」，不治「该不该写」；那属于存量重切卡。
- **否：存在性门禁 / 配额抽查。** 语义判断无法机械化；配额需要一个不腐烂的计数与一个执行者。
- **披露：** 本卡落地后 `bug-fix` 类将长期接近零篇。这是有意的代价，不是漏记。

## 关闭条件

三份契约同口径；去向 note 记录决定与备选；机械地板绿；本卡与去向 note 同变更归档。
