---
status: 已修
severity: P1
opened: 2026-11-29
---

# BUG-090：Ambient Dock 记忆提案胶囊用 UTF-16 `.slice(0, 32)` 截断把多字节 Emoji 劈成乱码 `\uFFFD` 且缺省略号

> 严重级别：P1（重要）｜发现：2026-11-29｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（85 tests / 17 gates）与实机无头 Chrome CDP 验证（`hasReplacementChar: false`、`hasLoneSurrogate: false`、`endsWithEmojiEllipsis: true`）｜去向：none（常规 Unicode 切片修复）
> 可关闭：是

## 症状

当主动记忆提案（`memoryProposals`）超过 32 个字符且第 31–32 UTF-16 码元跨越多字节 Emoji（如 `📊`）时，输入区下方 `[data-testid="dsha-dock-memory"]` 的提案文本末尾出现孤立高代理项 `\uD83D`，浏览器直接渲染成破损菱形问号 `\uFFFD`，且超长被截断时无 `…` 省略号（实机 CDP 证据：`runtime/tmp/v4-v3-elastic-ux/elastic-v3-report.json` `V2_Dock.v2State1500.hasLoneHighSurrogate: true`）。

## 根因（已确认）

[ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 此前两处直接调用 `topProp.bullet.slice(0, 32)`（分别用于 `pending` 与 `applied` 文案）。`String.prototype.slice` 按 UTF-16 code unit 切片，会把 2 个 code unit 的代理对从中间劈开，也不补充截断省略号 `…`。

## 复现

1. 向 `<cabinetHome>/shared/memory-proposals.json` 写入一条 `status: "pending"` 记录，其 `bullet` 前 31 个字符后紧接 `📊`（如 `"二〇二六年度第四季度关键指标汇报要求先结论再细节含毛利率同比与📊..."`）。
2. 打开主理人活跃会话（`variant === 'composer'`），观察输入区下方 `[data-testid="dsha-dock-memory"]` 末尾显示破损乱码符号 `\uFFFD`。

## 修复关联

- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)（新增按 Unicode 码点切片的 `clipText(text, max = 32)`，超长追加 `…`，并为文本 `span` 补齐完整 `title`）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 在 `ambient-dock.ts` 使用按 Unicode 码点切片的辅助函数（如 `Array.from(bullet)` 取前 32 码点，超长追加 `…`）替代 `.slice(0, 32)`。
2. 补齐客户端单测：验证第 31–32 边界存在 `📊` 时不会产出孤立代理项、正确展示 `…` 省略。
3. 实机 CDP 验证 `hasLoneHighSurrogate === false`、无 `\uFFFD` 且 `pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `clipText` 与挂载后的 `CabinetAmbientDock` 在第 32 码点为 `📊` 时无孤立代理项、正确以 `📊…` 结尾并在 `title` 保留全文；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-090-093-cdp/report.json`）：`bug090Pass: true`、`hasReplacementChar: false`、`hasLoneSurrogate: false`、`endsWithEmojiEllipsis: true`；
- 全量门禁 `pnpm check` 全绿（15 测试文件 / 85 用例通过，17/17 门禁通过，客户端 990 行 `< 1,000`）。
