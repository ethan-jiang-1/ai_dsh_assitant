---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-435：待决项标签在落盘时被硬截到 90 字（「T4 会所是否自带桌椅音响（D-…」），关键选项永久丢失且界面无展开

> 严重级别：P1（主人要在「待你拍板」里做决定，但决定所依据的文字在存储层就被截断：T4/T5/T6、earn-out 结构等关键内容只剩「…」；界面单行显示、无 title/展开，用户只能先打开交付物原文自己找）｜发现：2026-12-05（`matters.json` + 实机行列表 + 读码）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857。

1. `matters.json` 里待决项的 `label` 本身就以省略号结尾（不是 UI 截断）：
   - `待主人/太太回填：T1 最终人数与素食数（D-10）、T2 会所档期与明火许可（D-30 递交后 3–7 个工作日）、T3 押金金额（D-21）、T4 会所是否自带桌椅音响（D-…`
   - `三个待拍板项（主文件第 10 节，默认选项已给）：控制权底线（默认接受创始人 20% + CEO 12 个月 KPI）、支付结构（默认首付 ≤60%、现金 ≤ 首付 70%、ea…`
   - `口径冲突提示：shared/MEMORY.md 中另有一条「芭比主题派对（非烧烤形态），20–30 人，自宅/露台，1 万内」的既有口径，与本方案的 BBQ + 会所 + 8k …`
2. 界面（事项「进展与成果」→ 待你拍板）把 `label` 放在 `.dsha-pending-label` 单行里，`title` 为空、没有展开按钮/`details`；输入框的 `aria-label` 也只是这段截断文本。
3. 后果：T4 之后的内容（桌椅音响、T5 惊喜元素、T6 时间）在待决清单里完全不可见；支付结构的 earn-out 条款被切在 `ea…`；口径冲突的「与本方案的差异」被切在 `8k …`。用户要决定，只能离开拍板区去翻交付物原文。
4. 90 字上限来自代码常量，不是单个交付物的偶发：`MAX_PENDING_LABEL_CHARS = 90`（见下）。

**证据文件**（scratch，不入库）：
- `runtime/harness-home/cabinet/shared/matters.json`（上列 label 原文）。
- `runtime/tmp/scratch/r2/evidence/t08/`（5 行 DOM：label 文本、`title: null`、输入 aria-label 同截断）。
- `runtime/tmp/scratch/r2/evidence/B-matter/b05-dup-typed.png`（行内只显示截断文本）。

## 根因（读码确认）

[`matters.ts`](../../packages/cabinet-core/src/roster/matters.ts) `cleanPendingLabel`：

```ts
const MAX_PENDING_LABEL_CHARS = 90
...
return bounded.length > MAX_PENDING_LABEL_CHARS ? `${bounded.slice(0, MAX_PENDING_LABEL_CHARS - 1)}…` : bounded
```

抽取阶段就把 label 截到 90 字并存进 `matters.json`；之后无论 UI 怎么排版都拿不回完整决策文本。UI 侧 [`cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) `renderMatterPendingBlock` 只用 `<span className="dsha-pending-label">{item.label}</span>`，没有 `title`、没有展开。

## 复现

1. 打开「太太的 BBQ Party」→「进展与成果」。
2. 看第一行「T1…T4 会所是否自带桌椅音响（D-…」：文本以 `…` 结束，鼠标悬停无提示，行内无展开。
3. `GET /api/cabinet.state` 或 `matters.json`：`pendingItems[0].label` 同样以 `…` 结尾（存储层已截断）。

## 修复方案（候选，未选定）

- 方案 A：存储层保留全文（`label` 不截断，或另存 `labelFull`），UI 单行省略但加 `title` + 点击展开 `details`；回答消息仍用全文。（代价：`matters.json` 体积略增；需处理已有截断数据的迁移/回填。）
- 方案 B：把上限抬到 200–300 字并在 UI 允许 2–3 行换行；超长才截断且提供展开。（代价：卡片变高，最省事。）
- 方案 C：抽取时只保留「动作 + 选项」的短句（如「T4 会所是否自带桌椅音响：是/否」），把长解释留在交付物链接里；同时在行内给「查看原文」。（代价：需要改写抽取与交付物模板，但拍板区最干净。）

## 修复方案（选定）

采用方案 A + B 的组合：

1. `cleanPendingLabel` 不再在 90 字处截断；保留全文，上限放宽到 400 字（`MAX_PENDING_LABEL_CHARS = 400`），仅在超过 400 时才以 `…` 收尾。落盘 `label` 即完整决策文本，回答消息也使用全文。
2. `renderMatterPendingBlock` 的标签改为可换行（现有 `overflow-wrap:anywhere`）并补 `title` 全文；不做单行省略，因此 T4/T5/T6、earn-out、口径差异在主路径直接可读。
3. 历史已截断的 `label`（以 `…` 结尾且长度恰为 90）无法回填原文，不伪造内容；新的抽取与合并即可阻止继续截断。
4. 回归测试：长决策行（>90 字）抽取后 `label` 与原文一致（不以 `…` 截断）；UI 渲染断言 `title` 等于完整 label。

## 修好定义

1. 对卡上三条 90 字以上原文，`extractPendingItems` 返回的 `label` 不再以 `…` 于 90 字处截断；长度 > 90 时与原文（清洗后）一致。
2. `label.length > 400` 时才截断，且截断只发生在极端超长文本。
3. `renderMatterPendingBlock` 每个标签节点带 `title` 且等于完整 `item.label`，文本节点包含完整标签。
4. 回归测试先红后绿，`matters.json` 落盘保存完整 label。

## 验收证据

- `pnpm test:spec -- bug-109-114-contracts`：120+ 字长决策行抽取后 label 与原文一致、不以 90 字省略号截断。
- `pnpm test:spec -- cabinet-ui-slots`：断言 `.dsha-pending-label` 的正文与 `title` 都是完整 label。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
