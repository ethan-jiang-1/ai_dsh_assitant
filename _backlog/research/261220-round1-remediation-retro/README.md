---
status: 已定性
opened: 2026-12-20
---

# Round-1 43 项缺陷修复复盘：把一次性对抗审计变成可复用的提前防线

> 状态：已定性 ｜ 立题：2026-12-20 ｜ 定性：2026-12-20
> 问题：Round-1 以合同定向探索和临时 tsx PoC 抓出 43 个 P0/P1，既有 945 条绿测与 17 道门却一张都没抓到；修复中又因旧测试合同冲突、门禁静态项、车道命名、重复代码与并发超时返工 4 次。测试资产、门禁与流程有哪些可复用的提前防线？
> 消费者：[测试与门禁契约（docs/testing.md）](../../../docs/testing.md) · [质量治理政策（docs/policy.md）](../../../docs/policy.md)
> 历史消费者：[收口 issue（已结）](../../_archive/settled_issues/261220-round1-retro-hardening.md)
> 产出的卡：[261220-round1-retro-hardening.md](../../_archive/settled_issues/261220-round1-retro-hardening.md)
> 结论：既有防线擅长守“已枚举的显式路径”，怕的是值域空白（`undefined`/空/非法）、同义表示、状态第二次进入；最值得提前做的是把三轴证伪清单写进 `修好定义` 并由 review 核签、给门禁与判分器补结构变异负控并共享生产解析器、把相反合同检索放进 `修复就绪`，同时修掉 check 顺序、归档终态门与全量并发超时期的假绿。
> 审查：agent — 对 `6bf9f00..0f598a0` 的 19 个 commit、43 张归档缺陷卡、来源分类与 4 次全量 check 返工日志复核；详见正文与其中复算命令。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261220-round1-remediation-retro.md](261220-round1-remediation-retro.md) | 主报告：43 项缺陷的结构缺口、按严重性排序的 7 个候选改进、不建议做的与复算命令 | 2026-12-20 |
