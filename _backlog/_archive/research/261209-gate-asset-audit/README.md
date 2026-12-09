---
status: 已定性
opened: 2026-12-09
---

# 质量门禁与回归测试资产复核：FAQ 32 能借的只剩两条半，我们的问题是分配不是速度

> 状态：已定性 ｜ 立题：2026-12-09 ｜ 归档：2026-12-09
> 问题：上游 FAQ 32 把「门禁能证明什么、Agent 为什么会绕过、怎么把抑制变成公开账本」讲透了。本仓 17 道机械门、23 条负控探针、600+ 条用例到底处在什么位置——哪些主张我们已经有了（甚至更强）、哪些是真缺口、这套资产的运行与注意力成本分配对不对？
> 历史消费者：[261209-gate-weakening-visibility](../../settled_issues/261209-gate-weakening-visibility.md)（G1/G2/G3 三项承接卡，2026-12-09 已结）
> 产出的卡：[261209-gate-weakening-visibility](../../settled_issues/261209-gate-weakening-visibility.md)
> 结论：10 条可执行主张里，本仓 **5 条已有**（E2/P2/E4 三条明确比 DSH 更硬：用例级跳过即失败、采样层负控、归一化不动点金样）、3 条半个、2 条真空——借鉴空间已经很小。比 DSH 干净靠的不是自律而是拒了覆盖率 KPI（上游 1,732 处抑制里 1,070 处 `v8 ignore` 正是那道 KPI 的税）。真缺口只有两个：**G1 最强资产无地板**（删探针、整门退役全绿零信号）、**G2 入口配置无指纹**（`.oxlintrc.json` 可被暗改 `off`/收窄 `ignorePatterns`），外加一处卫生问题 **G3**（15 条 `no-deprecated` 抑制共用同一句模板理由，而上游明令「新增调用禁止」却没有机械守）。效率问题不在速度：`verify` 17 道 6.7s、`lint` 3.8s、`dup` 0.35s 便宜到不该动；`gate-sampling.test.ts` 虽是套内最长单文件（21–35s）且同一份证据 CI 跑两次，但 A/B 对照（抽掉它反而 30.6s）证明套件墙钟由负载支配、**拆链收益落在噪声内**，故测量后否决并留下重启条件。真正失衡的是注意力——门 13–16 + 自研 CommonMark 解析器占门实现体 27%、负控测试篇幅 48%，守的却是可判定性最低的①词法层（与 `docs/policy.md` §二.5 的冻结方向一致，本页为其补上数据依据）。三项缺口已于 2026-12-09 由承接卡落地（探针/门集合地板、弃用抑制棘轮、Lint 配置指纹），取舍与证据见卡。证据评审：agent — 2026-12-09 本机实测 `verify`/`test`/`probe:gates`/`typecheck`/`lint`/`dup` 耗时与 `git grep` 计数、读 `checks/verify/*`、`checks/gates/*`、`tools/maintenance/probe-gates.ts`、`.oxlintrc*.json`、`docs/policy.md`、`docs/testing.md` 与上游 FAQ 32 全五篇；Chrome 面（`cdp:journeys`/`walk:dirty`）未复测。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261209-gate-asset-audit.md](261209-gate-asset-audit.md) | 主体：FAQ 32 十条主张逐条对照本仓、抑制账本实测、负控三层盘点、成本三张账、四个缺口（G1 探针/门集合无地板 · G2 `.oxlintrc.json` 无指纹 · G3 `no-deprecated` 模板理由 · G4 四道门采样层无负控）与最便宜修法、明确不借清单、建议顺序与复算命令 | 2026-12-09 |
