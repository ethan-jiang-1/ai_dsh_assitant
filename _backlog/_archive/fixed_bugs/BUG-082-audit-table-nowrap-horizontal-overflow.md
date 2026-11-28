---
status: 已修
severity: P0
opened: 2026-11-28
---

# BUG-082：审计流水表格复用 `.dsha-reader-table` 末列 `white-space: nowrap` 导致「详情」列严重水平溢出卡片并在右缘裁断

> 严重级别：P0（阻断）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 经用户授权修复，通过机械门禁 `pnpm check`（73 tests / 17 gates）与无头 Chrome CDP `1500×960` / `1200×760` 双视口实测（`tblScrollW <= cardClientW`、`consoleProblems = 0`）｜去向：none（既定样式作用域修复）
> 可关闭：是

## 症状

在「幕僚与档案 → 审计流水」存在含长摘要的 Lite-IFC 记录时（无论 `1500×960` 桌面端还是 `1200×760` 笔记本视口），表格「详情」列整行拒绝折行，直接刺穿 `.dsha-cab-card` 右边框并在屏幕右侧被截断（实机 CDP 证据：`runtime/tmp/v2-ux-hunt/shots/h01-audit-overflow-1500.png`、`h02-audit-overflow-1200.png`、`h15b-dark-audit.png` 与 `hunt-report.json`）：
- `1500×960` 视口：`cardClientW = 1038px`，`tblScrollW = 1934px`（横向溢出 **+896px**）；
- `1200×760` 视口：`cardClientW = 878px`，`tblScrollW = 1934px`（横向溢出 **+1056px**）。

## 根因（已确认）

[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 的审计流水表格复用了 `.dsha-reader-table`，而 [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L11) 为右栏 2 列核验表在 `.dsha-reader-table td:last-child` 设置了 `padding-right:10px;white-space:nowrap;`。审计流水表共有 5 列且最后一列为长文本「详情」，导致 `详情` 列被强制单行拉宽近 2000px。

## 复现

1. 在 `chief` 触发一次 `cabinet_ask`（含 40 字以上 `brief`）并在审批卡点「拒绝」或「允许一次」。
2. 进入「幕僚与档案 → 审计流水」查看表格，「详情」列文字明显冲出白色卡片右边框并被裁切。

## 修复关联

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)（将 `white-space: nowrap` 限定到 `.dsha-reader .dsha-reader-table td:last-child`，新增 `.dsha-audit-wrap` 与 `.dsha-audit-tbl`，前 4 列紧凑单行、末列「详情」`white-space: normal; word-break: break-word; overflow-wrap: anywhere`）
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（审计流水表使用 `.dsha-audit-wrap` + `.dsha-audit-tbl`）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 将 `.dsha-reader-table` 末列 `white-space: nowrap` 限定在右栏核验表作用域（`.dsha-reader .dsha-reader-table td:last-child`），并为审计流水表格增加正常自动换行（`white-space: normal; word-break: break-word`）与容器兜底防溢出样式。
2. 在 `1500×960` 与 `1200×760` 视口下实机 CDP 验证审计表 `tblScrollW <= cardClientW`，长「详情」文本在卡片内部完整折行、右侧无任何裁切，同时右栏核验表 `✓` 仍完整不裁切。
3. 通过 `pnpm check` 与客户端单测断言。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `.dsha-reader .dsha-reader-table td:last-child` 作用域、`.dsha-audit-tbl td:last-child` 换行规则及审计页签 DOM 结构；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-082-085-cdp/report.json`）：
  - `1500×960`：`cardClientW = 1038`，`tblScrollW = 1010`（`overflowPx = -28`），`lastCellWhiteSpace = "normal"`；
  - `1200×760`：`cardClientW = 878`，`tblScrollW = 850`（`overflowPx = -28`），`lastCellWhiteSpace = "normal"`。
