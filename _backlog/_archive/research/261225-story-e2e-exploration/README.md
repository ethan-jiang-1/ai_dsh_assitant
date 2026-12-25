---
status: 已定性
opened: 2026-12-25
---

# Story Charter 端到端探索与 E2E 下沉：pilot 研究

> 状态：已定性 ｜ 立题：2026-12-25 ｜ 归档：2026-12-25
> 问题：Story Charter 驱动的隔离 E2E 探索能否找到 17 道门 + 八轮审计没抓到的产品缺陷？找到的缺陷最低能沉到哪一层、E2E 能缩到多小？
> 历史消费者：[261225-story-driven-e2e-exploration-and-downshift](../../settled_issues/261225-story-driven-e2e-exploration-and-downshift.md)
> 产出的卡：[BUG-1088](../../../bugs/BUG-1088-matters-corrupt-state-silent-empty.md)、[BUG-1087](../../../bugs/BUG-1087-walk-dirty-session-reference-released.md)、[BUG-1086](../../../_archive/fixed_bugs/BUG-1086-walk-dirty-composer-loses-text-onboarding-inert.md)、[BUG-1085](../../../_archive/fixed_bugs/BUG-1085-j6-delegate-menu-closed-during-onboarding-inert.md)
> 结论：一轮 pilot 证明这条路能供血——SC-01 找到产品缺陷 BUG-1088；同时跑现有 E2E 门禁抓到 BUG-1085/1086/1087（两个已修）。可采纳：低频 Story Charter 探索（不进 PR 门禁）+ 下沉优先 + 冷启动显式就绪边界；不新增门禁编号。

## 材料
| 文件 | 作用 | 日期 |
|---|---|---|
| [261225-story-e2e-exploration.md](261225-story-e2e-exploration.md) | 试点设计、Story Charter、探索记录 | 2026-12-25 |
| [261225-downshift-audit.md](261225-downshift-audit.md) | J1–J12 断言→最低可测层审计与首批样张 | 2026-12-25 |
