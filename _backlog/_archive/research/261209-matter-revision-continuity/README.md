---
status: 已定性
opened: 2026-12-09
---

# 事项改口连续性：同一件事改口 N 次不该变成 N 张卡——先查、拿不准就问、没有才新开

> 状态：已定性 ｜ 立题：2026-12-09 ｜ 归档：2026-12-09
> 问题：主人对同一件事反复改口（BBQ → 芭比 → 川菜 → Camping）时，左栏被拆成多张看起来同样有效的事项卡；如何让智能体识别「同一件事的又一次变化」、拿不准时向主人一键确认、没有才新开，且尽量复用 DSH 原生能力、不大改框架？
> 消费者：[261209-matter-revision-continuity](../../settled_issues/261209-matter-revision-continuity.md)（已结，历史消费者）
> 产出的卡：[261209-matter-revision-continuity](../../settled_issues/261209-matter-revision-continuity.md)
> 结论：根因是立项时智能体看不见自己的事项台账、宿主又只按标题全等复用，不缺新概念层。最小解：`cabinet_open_matter` 在工具结果里返回最新候选清单（未归档 + 近 30 天归档，排除同轮兄弟），新增 `matterId` 续接（可改名、可恢复归档）与 `asNew` 新建，拿不准时用原生 `ask_user_question` 问一次；旧方案用交付物既有「已被取代」契约留档，长会话由 DSH compaction 承接。门控只加在模型工具路径，客户端只跳过 `needs_choice` 结果；core 只改快照一句提示文案，域模型、数据模型与侧栏不动。否决：版本链 / threadId、清单进冻结快照、挂载 `tool-session-query`（cwd 授权绕开 Lite-IFC、中文 FTS 失效）、宿主启发式自动合并、每次改口新开会话。证据评审：agent — 一手核对 `matter-coordinator.ts` / `snapshot.ts` / `brain-hooks.ts` / `deliverable-contract.ts` / `matter-cards.tsx`、真实 `matters.json`（13 卡约 6–7 件事）与 `--dump-config`（`tool-ask-user`、`compaction-basic`、`session-query-sqlite` 已组装）；2026-12-09 追加 [可行性复核与测试设计](feasibility-and-test-plan.md)，真实宿主探针验证 rename 调用链 / archive→reopen→reuse / 工具路径执行 / `user-questions/request` 脚本作答，并给出 S1–S4 测试矩阵（可行，无阻断项；细节见该文 §二、§三）。

> 归档：2026-12-09

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261209-matter-revision-continuity.md](261209-matter-revision-continuity.md) | 根因（立项时看不见台账 + 标题全等复用）、DSH/本仓现成能力盘点、推荐方案（工具结果内候选清单 + `matterId` 续接 + 原生 `ask_user_question`）、三条落地边界、否决方向与 Owner 裁决 | 2026-12-09 |
| [feasibility-and-test-plan.md](feasibility-and-test-plan.md) | 落地前复核：逐项核实 DSH 机制（rename / reopen / reuse / ask / 同轮钩子 / 客户端槽位 / 金样 / 评测读取）、6 个必须钉住的实施细节、S1–S4 可执行测试矩阵与已知评测缺口（A9 replay 固定 `matterId`、A10 自动作答器）；含真实 `createRealCabinetHarness` 探针证据 | 2026-12-09 |
| [sidebar-before.jpg](sidebar-before.jpg) | 实机左栏截图：同一件事的 4 张卡被用户圈出 | 2026-12-09 |
