---
status: 已定性
opened: 2026-12-27
---

# 三面散文卫生、AI 控制流派与事前实证阶梯：怎么把极端思考化为经得住证伪的本仓纪律

> 状态：已定性 ｜ 立题：2026-12-27
> 问题：AI Coding 时代什么是真正有毒的坏注释与散文负债？业界控制 AI Agent 生产软件与生产智能体的主流流派各有何边界？本仓传统代码、智能体提示词/配置、治理文档三面的真实熵增在哪里？以及——超越同模型红蓝对抗，如何在动手之前真正证明某项改动有效？
> 消费者：[261227 三面散文卫生与控制框架落地卡](../../issues/261227-three-plane-prose-and-agent-control-hygiene.md)
> 产出的卡：[261227 三面散文卫生与控制框架落地卡](../../issues/261227-three-plane-prose-and-agent-control-hygiene.md)
> 结论：已通过 3 项收官只读实证探针补齐全部底数——① 本仓 `src/` 存量与近 30 提交增量坏注释/抑制/死代码均接近 0，且 36 处 `fail-open-ok` 为 M4 防线正当摩擦，均不大动；② 实锤 `checks/eval/` 3 处确定性尺子缺陷（7 条非 `chief` 专席走 `sdk` 静默跳过 `SOUL.md`、`EVAL_PROMPT_WATCH_PATHS` 漏 `patches/`、`stats.ts` 优效门死锁非劣效消融）与根 `AGENTS.md` / `mistake-classes` 事实漂移；③ 形成零新增门禁、零碰生产源码的 3 切片 `a（修存量）+ b（防未来）` 最小闭环方案（见材料 5），2026-12-27 已获用户授权推动落地。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261227-bad-comments-taxonomy-and-repo-audit.md](261227-bad-comments-taxonomy-and-repo-audit.md) | AI 时代坏注释实证分类学 + 本仓 `src/` / `checks/` / `tests/` 注释与抑制初稿审计（附对抗勘误锚点） | 2026-12-27 |
| [261227-agent-control-schools-and-proof-ladder.md](261227-agent-control-schools-and-proof-ladder.md) | 五大控制流派对标（含 DSH 自身）+ 红蓝对抗认识论边界与初版证明阶梯（附对抗勘误锚点） | 2026-12-27 |
| [261227-governance-and-prompt-snr-audit.md](261227-governance-and-prompt-snr-audit.md) | 本仓治理文档（`AGENTS.md` / `docs/` / 研发技能）与运行态智能体内容面信噪比初稿审计（附对抗勘误锚点） | 2026-12-27 |
| [261227-red-blue-adversarial-review.md](261227-red-blue-adversarial-review.md) | 双路独立 Fresh-Context 红队 A/B 源码级证伪、9 项事实勘误、4 个事前验尸场景、K1–K6 最终裁决与 EVOI 三轨实证方案 | 2026-12-27 |
| [261227-final-probes-and-release-blueprint.md](261227-final-probes-and-release-blueprint.md) | 3 项收官只读探针实测（近 30 commit 坏注释增量、36 处 `fail-open-ok`、`checks/eval/` 37 题全量核查）与最终 `a+b` 3 切片落地蓝图 | 2026-12-27 |
