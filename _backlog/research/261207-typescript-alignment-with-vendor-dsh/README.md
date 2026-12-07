---
status: 已定性
opened: 2026-12-07
---

# 对齐 `vendor/dsh` 的 TypeScript 工程纪律与重构路线调研：在双包纯核、Vitest 统一与严苛门禁基础之上，`dsh-smart-assistant` 距上游工程体系还有哪些真实 Gap，以及应如何分层立卡收口？

> 状态：已定性 ｜ 立题：2026-12-07
> 问题：借鉴跨仓 DSH 语言宪法与 `vendor/dsh`（`dsh-v0.2.2-rc.5`）工程实践，梳理做这件事的本质目的，实盘测出 `ai_dsh_assitant`（`dsh-smart-assistant`）全仓语言、工具链、结构门禁与编译/打包面的真实 Gap，并产出可一步步落地的精细化重构 Issue 卡
> 消费者：[261207-ts-01-oxlint-gates-and-product-cleanup（已结）](../../_archive/settled_issues/261207-ts-01-oxlint-gates-and-product-cleanup.md) · [261207-ts-02-client-dual-face-tsx-and-css-modules（已结）](../../_archive/settled_issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md) · [261207-ts-03-scripts-and-checks-ts-convergence](../../issues/261207-ts-03-scripts-and-checks-ts-convergence.md)
> 产出的卡：[261207-ts-01-oxlint-gates-and-product-cleanup（已结）](../../_archive/settled_issues/261207-ts-01-oxlint-gates-and-product-cleanup.md)（1/3 · Phase 0+1，高 ROI 基座/Oxlint/结构守卫/产品包清债）→ [261207-ts-02-client-dual-face-tsx-and-css-modules（已结）](../../_archive/settled_issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md)（2/3 · Phase 2，Client 双编译面 + TSX + `lightningcss` CSS Modules）→ [261207-ts-03-scripts-and-checks-ts-convergence](../../issues/261207-ts-03-scripts-and-checks-ts-convergence.md)（3/3 · Phase 3，80 脚本 + 17 测试收敛 `.ts` 与核销临时例外）
> 结论：本仓处于「起点 B（产品源码已 100% 严格 TS、产物不入库、测试已 100% Vitest 4）」，距 `vendor/dsh` Tier A 的 Gap 约为 `ai_dsh_bsimulation` 的 1/3（约 6.5–9 人日）。全仓按 **Tier A（全套 TS/TSX + `lightningcss` + `oxlint` 类型感知 + `jscpd` + 6 项结构/语义守卫，不设人工 `max-lines`）** 对齐 `vendor/dsh`，同时严守本仓 ADR 否决禁区（绝不引入 Tier B 行覆盖率 KPI、绝不新增脱离运行时缺陷类的纯文档元门禁、绝不触碰 `vendor/dsh/`）。拆为 3 张有序卡落地：仅落地 `ts-01`（~1.5–2 人日）即可拿下 ~80% 工程红利并当天止血零新增 `.mjs`；继续完成 `ts-02` + `ts-03` 则实现 100% Tier A 闭环。

## 阅读分流

1. **为什么做、对齐哪些原理，以及本仓历史 ADR 踩线核查**：读 [261207-dsh-ts-alignment-principles-and-adr-check.md](261207-dsh-ts-alignment-principles-and-adr-check.md)（本质目的、R1–R8 规矩与三类合法非 TS 例外、`vendor/dsh` 反膨胀五件套、Node 24 硬边界、以及对本仓 `notes/rejected/` / `notes/implemented/` / `_backlog/triggers.md` / `docs/policy.md` / `docs/testing.md` 的三步核查结论）。
2. **本仓一手实盘审计与 5 个适配槽位**：读 [261207-assistant-language-audit.md](261207-assistant-language-audit.md)（基线 `2e4dcc2` 全仓扩展名/行数盘点、镜像 `vendor/dsh/.oxlintrc.json` 的真实 `oxlint --type-aware` 1.85s 干跑拆账、`jscpd` 全量克隆清单、6 项上游门禁实盘缺口、现有门禁 6 处 `.mjs` 硬编码盲区、`devDependencies` 差集、5 个本地适配槽位与闭集例外登记表）。
3. **3 张重构卡的分工设计、决策边界与验收节奏**：读 [261207-assistant-ts-refactoring-roadmap.md](261207-assistant-ts-refactoring-roadmap.md)（为何拆为 `ts-01` → `ts-03` 三张卡而非 1 张或 4 张、与 `ai_dsh_bsimulation` 四卡对照、两种可选收口点、风险控制与提交规范）。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261207-dsh-ts-alignment-principles-and-adr-check.md](261207-dsh-ts-alignment-principles-and-adr-check.md) | 本质目的、上游 TS 工程机理（R1–R8 / 反膨胀五件套 / Node 24 边界）与本仓 ADR 三步核查 | 2026-12-07 |
| [261207-assistant-language-audit.md](261207-assistant-language-audit.md) | 基线 `2e4dcc2` 全仓实盘盘点：`oxlint --type-aware` / `jscpd` / `NodeNext` 实测数据、6 项门禁缺口与 5 槽位填表 | 2026-12-07 |
| [261207-assistant-ts-refactoring-roadmap.md](261207-assistant-ts-refactoring-roadmap.md) | `ts-01`→`ts-03` 三卡拆分依据、依赖拓扑、风险回滚阀与全链验证地板 | 2026-12-07 |
