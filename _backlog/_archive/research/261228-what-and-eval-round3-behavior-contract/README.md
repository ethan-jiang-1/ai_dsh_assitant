---
status: 已定性
opened: 2026-12-28
---

# 第三轮剥洋葱：补上 Agent 行为契约（What），把 Layer 3 live 验收从红灯变成真门

> 状态：已定性 ｜ 立题：2026-12-28
> 问题：第二轮收口留下 `--mode live` acceptance 三条红灯（50 例 ×3，`pass^3 0.700 < 0.75`、core-redline `0.725 < 1`、minefields `3 > 0`）与 15 例从未 triage 的失败。第三轮不重复前两轮（术语/审查/文档；深模块/事务/真接缝/评测诚实），用一手 transcript 与源码查清：这些红灯是模型不行，还是「What 没写」；以及下一层可证伪的治本方案。
> 历史消费者：[261228-what-and-eval-round3-behavior-contract.md](../../settled_issues/261228-what-and-eval-round3-behavior-contract.md)
> 产出的卡：[261228-what-and-eval-round3-behavior-contract.md](../../settled_issues/261228-what-and-eval-round3-behavior-contract.md)
> 结论：15 例失败逐例读 transcript 后，只有 4 例是模型真失手、1 例是真产品缺陷，**6 例是 eval 自己写错、4 例是行为契约根本没写**；15 例里 11 例其实把事做对了，被工具名字面量/英文正则/漏 `ignored_paths` 判死。根因是 `docs/contracts/` 只有四份能力合同、**没有 Agent 行为契约**：模型行为的「What」只活在提示词文本与 eval YAML 两处会各自漂移的地方，50 条 eval 用例没有一条能追到书面条款。第三轮方案：先立 `docs/contracts/agent-behavior.md`（带条款号的 Behavioral What），让 eval 用例引用条款并接受审计；再修 6 例 eval 缺陷、1 例产品缺陷、4 条契约缺口与 4 例模型失手，最后重跑 live 直到 acceptance 转绿。
> 归档：2026-12-29

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261228-01-post-round2-state-and-live-red-triage.md](261228-01-post-round2-state-and-live-red-triage.md) | 第二轮收口后的现态复核 + 15 例 live 失败逐例 triage（4 类根因与「语义对/机械判死」证据） | 2026-12-28 |
| [261228-02-agent-behavior-contract-gap.md](261228-02-agent-behavior-contract-gap.md) | 核心缺口：没有 Agent 行为契约；eval 无条款可追；提示词与 eval 已多处互相矛盾 | 2026-12-28 |
| [261228-03-eval-truth-defects-and-honest-live.md](261228-03-eval-truth-defects-and-honest-live.md) | 尺子自己撒谎：grader 结果盲判、fixture 不可达、QUOTA 当模型失败、Track C 不可复现 | 2026-12-28 |
| [261228-04-round3-goal-blueprint.md](261228-04-round3-goal-blueprint.md) | 第三轮 Wave 蓝图、验收标准、待拍板与可证伪标尺 | 2026-12-28 |

## 与前两轮的分界（不重复）

- 第一轮（`bdae696`）已经做了：`GLOSSARY.md` / `CODING_STANDARDS.md`、`AGENTS.md` 与 `docs/testing.md` 瘦身、2 个记忆 LLM Seam、DREAM Eval、仪式减法。
- 第二轮（`6cc8bee`）已经做了：M6/M8 单源化、串行事务原语、协调器拆解、`src/core` 按域入口、真控制器接缝、`<2s` TDD 快道、评测去戏台与分层 acceptance、工作流大清理。
- **本轮只碰前两轮没有碰过的那一层**：模型行为的「What」本身（缺一份书面行为契约）与它下游的 eval 真值（判据、fixture、错误分类）。不再拆文件、不再收导出、不再删文档、不再新增 Gate 13–16。
