---
status: 已定性
opened: 2026-12-16
---

# E2E 测试数据隔离：写入面、污染证据与方案取舍

> 状态：已定性 ｜ 立题：2026-12-16
> 问题：E2E／浏览器／探针测试的数据为什么会留在用户的持久 dev home（sessions、matters、deliverables、memory proposals、desk 文件），哪些路径已经隔离、缺口在哪；应选「成功即删、失败保留」还是「专用测试 home／前缀」？
> 历史消费者：[261216 E2E/探针测试数据隔离](../../settled_issues/261216-e2e-test-data-isolation.md) ｜ [runtime/ 四分区与 pnpm sweep 治理](../../../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md) ｜ [E2E 测试世界 Note](../../../../notes/implemented/testing/2026-12-16-e2e-test-world-isolation.md)
> 产出的卡：[261216 E2E/探针测试数据隔离](../../settled_issues/261216-e2e-test-data-isolation.md)
> 结论：主污染源是对持久 dev home 的实时探针，自动化 E2E 套件早已隔离；采用「专用测试世界 B 为主 + 成功即删/失败保留 A 为辅」——`runtime/e2e/` 独占所有测试数据，`pnpm e2e:ui` / `e2e:dsh` 为 Agent 与人的测试入口，自动化 run 住 `runtime/e2e/runs/`，`pnpm e2e:clean` 一条命令清区；A 单独不够，同 home 前缀/另 profile 均被否决。
> 归档：2026-12-16

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261216-e2e-test-data-isolation.md](261216-e2e-test-data-isolation.md) | 全部测试／探针写入面盘点、`runtime/harness-home` 实际污染证据、现有隔离机制、缺口与 A/B 方案取舍 | 2026-12-16 |
