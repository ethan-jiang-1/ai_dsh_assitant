---
status: 已定性
opened: 2026-12-23
---

# 逃逸率取证与错误类别归并：七轮 343 张缺陷卡里，机械防线抓到了几张

> 状态：已定性 ｜ 立题：2026-12-23 ｜ 定性：2026-12-23
> 问题：2026-12-20 至 2026-12-23 的七轮对抗审计产出 343 张缺陷卡（BUG-671–BUG-1013）。既有 17 道门禁、约 1450 条测试、12 条冻结浏览器旅程与 5 视口脏态走查，到底机械地拦住了其中几张？同一批问题为什么跨轮复发？防线资产投入的方向对不对？
> 历史消费者：[261223-mistake-class-registry-and-fix-discipline.md](../../settled_issues/261223-mistake-class-registry-and-fix-discipline.md)
> 产出的卡：[261223-mistake-class-registry-and-fix-discipline.md](../../settled_issues/261223-mistake-class-registry-and-fix-discipline.md)
> 结论：七轮 343 张缺陷卡（BUG-671–BUG-1013）里，机械防线没有抓到任何一张产品缺陷（`source: gate` 16 张全是门禁自身的假绿与绕过，`source: e2e` 1 张由 Agent 自建探针触发，`source: runtime` 0 张）；12 个错误类别里 9 类七轮全勤；修复面富集 1.4–1.6 倍；12-05 的四条转向只执行了一条；12-21 决定后新增的 `it()` 里 95% 仍以 BUG- 开头。据此产出 261223 错误类别注册表与类级棘轮收口卡，落地注册表、三条类级棘轮、修好定义第五轴与提交前证据 trailer。
> 归档：2026-12-23

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261223-escape-rate-forensics.md](261223-escape-rate-forensics.md) | 七轮 343 张卡的来源分布、错误类别归并、跨轮复现、修复面回归与防线资产投入的量化取证，含全部复算命令 | 2026-12-23 |
