---
status: 已定性
opened: 2026-12-30
---

# 全表面 UI/UX 交互扫描：低级错误清点与体验打磨基准

> 状态：已定性 ｜ 立题：2026-12-30
> 归档：2026-12-30
> 问题：隔离运行态下遍历 `dsh-smart-assistant` 全部 41 个客户端源码面及真实键鼠交互、弹窗、错误态、暗色、英文与响应式状态后，究竟存在哪些逃过 `pnpm walk:dirty` 的低级 UI/功能/CSS/i18n/A11y 错误，以及距离“桌面行政级完美体验”还差哪些 UX 打磨项？
> 历史消费者：[261230-ui-ux-polish-audit.md](../../settled_issues/261230-ui-ux-polish-audit.md)
> 产出的卡：[261230-ui-ux-polish-audit.md](../../settled_issues/261230-ui-ux-polish-audit.md)
> 结论：隔离 `runtime/e2e/runs/` 下完成 **两轮共 116 屏**交互式扫描（第 1 轮 65 屏 + 第 2 轮 `Suite A–D` 真实 CDP 键鼠补全 51 屏），共确认 **40 项**实证问题（**P1 13 项**、**P2 21 项**、**UX 打磨 6 项**；另单列上游/有意设计禁区与仅剩 2 项受限未实拍边界）。核心根因是现有 E2E 仅覆盖 `44/181`（24.3%）静态字面量 `dsha-*` testid、完全跳过 CSS Module 未定义键、`...` 席位菜单弹窗、`SOUL.md` 人设与安全审计表、专席 1v1 窄屏态、错误/损坏态、以及移动端/1024px 非主场景布局。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261230-surface-inventory-and-methodology.md](261230-surface-inventory-and-methodology.md) | 41 个客户端文件全表面清单、第 1+2 轮交互覆盖矩阵、E2E 盲区量化与隔离扫描方法 | 2026-12-30 |
| [261230-ui-ux-findings-ledger.md](261230-ui-ux-findings-ledger.md) | 全部 40 项实证缺陷与 UX 差距台账（截图/遥测/源码行号）、排除项与门禁棘轮方案 | 2026-12-30 |
| [assets/](assets/) | 18 张高信号脱敏隔离运行截图证据（第 1 轮 10 张 + 第 2 轮 8 张，单张 79–193 KB，均 `< 500 KB`） | 2026-12-30 |
