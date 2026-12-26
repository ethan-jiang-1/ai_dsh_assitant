---
status: 已定性
opened: 2026-12-26
---

# 借鉴 `02-deep-modules-and-layout`：机械入口边界、热点巡检与 core interface 的取舍

> 状态：已定性 ｜ 立题：2026-12-26
> 问题：对照外部方法包 `02-deep-modules-and-layout`（深模块词表、机械目录/入口边界、Hotspot 巡检、Design It Twice、规则落位），本仓哪些已经内化、哪些值得借、哪些照搬会误伤，有把握的候选最小形态是什么？
> 消费者：[261226-deep-modules-and-layout-adoption.md](../../issues/261226-deep-modules-and-layout-adoption.md)
> 产出的卡：[261226-deep-modules-and-layout-adoption.md（推敲中）](../../issues/261226-deep-modules-and-layout-adoption.md)
> 结论：Gate 01 的 barrel 纪律已守住 host/client→core；**唯一真实缺口是 tests 仍深插 core（7 文件 / 11 条，符号全在 barrel 里），建议 P1 收紧**；`no-circular` 等照搬会误伤（value 图 0 环、2 条纯 type 环）而不借；12 个热点巡检 0 个深模块深化候选（无需动刀）；core interface 三套互斥设计均无足够增益，**强推荐维持两 barrel + 只做 P1**。M4 已把 P1 临时落地实测（全量 spec 1217 / typecheck / lint / verify 17/17 全绿、红绿对照通过，随后回退）——技术上高置信，仍等人类拍板是否立规。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261226-01-boundary-mechanics-and-test-seam.md](261226-01-boundary-mechanics-and-test-seam.md) | 五条机械入口规则对账、导入图/测试深插/环实测（E1–E4）、P1/P2 | 2026-12-26 |
| [261226-02-hotspot-scan-and-method-fit.md](261226-02-hotspot-scan-and-method-fit.md) | 热点只读巡检 0 候选；deepening / hotspot / rule-placement 的适用边界与不借项 | 2026-12-26 |
| [261226-03-design-it-twice-core-interface.md](261226-03-design-it-twice-core-interface.md) | 3 个 fresh-context 设计者的互斥方案、三尺对比、强推荐与停手线 | 2026-12-26 |
| [261226-04-p1-deep-risk-audit.md](261226-04-p1-deep-risk-audit.md) | P1 临时落地实验、全量验证证据与逐条风险审计（改动已回退、未入 HEAD） | 2026-12-26 |
