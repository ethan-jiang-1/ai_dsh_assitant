---
status: 已修
severity: P0
opened: 2026-12-07
---

# BUG-459：离线机密席（`cabinet-sealed`）等全部助手回复仍暴露原生赞/踩与「提交反馈（含当前对话日志）」外传遥测弹窗

> 严重级别：P0（隐私与物理断网隔离破口：离线机密席「财务与数据官」的每条回复均展示赞/踩按钮，点击后弹出「提交反馈 · 提交内容会包括当前对话的日志」，经 DSH 0.2.2 默认 `FEEDBACK_ONLY` OTel 遥测将完整对话日志前缀上传至外部收集器，破坏 `cabinet-sealed` 离线保密承诺；用户已明确授权本轮直接修复）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 第二轮探索测试与截图实证）｜状态：已修 ｜ 审查：agent — 根因证据、覆盖台账双向对齐、真实 Chrome 离线财务席复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在隔离脏态实例中进入 `cabinet-sealed`（离线机密核算档）「财务与数据官」1v1 直连会话并完成回复后，实机 DOM 与截图均记录：
  1. 回复操作行显示 `复制`、`好的回答`、`有问题的回答`（均 `visible: true`）；
  2. 点击「有问题的回答」立即弹出原生反馈模态窗：`提交反馈` — `填写详情以帮助我们改进体验，提交内容会包括当前对话的日志` — `[提交]`。
- 实查 `vendor/dsh/packages/bundle/base/README.zh.md:50`：`session-telemetry-otel` 默认为 `FEEDBACK_ONLY`，任何消息评分或文本反馈都会释放截至该事件的完整规范会话日志前缀（包含上下文）上传至外部 OTel 端点。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 第 400–401 行仅禁用了 `command-feedback`（移除 `/feedback` 命令），漏掉了 `vendor/dsh/packages/bundle/web-app/cordis.patch.yml` 第 61–62、443–444 行的 `message-feedback` 与 `ui-message-feedback`。
- `ui-message-feedback` 将赞/踩按钮注入 `conversation.chat.assistant-actions`，且不感知幕僚台的三档保密隔离（在 `cabinet-sealed` 席位照常渲染）。

## 复现

1. 打开「我的幕僚」→ 点击「财务与数据官」（离线机密档）的「1v1 直连」并完成一轮对话。
2. 观察助手回复下方工具条：存在原生「好的回答」/「有问题的回答」按钮。
3. 点击「有问题的回答」→ 弹出包含「提交内容会包括当前对话的日志」的原生反馈上传弹窗。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 中禁用 `ui-message-feedback` 与 `message-feedback`（移除客户端赞/踩按钮与反馈弹窗，并关闭宿主反馈接收端点，防止通过消息评分触发外部日志上传），同步在 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 裸覆盖台账登记（满足 Gate 8 双向一致性）。

## 修好定义

1. 在主理人、专事与 `cabinet-sealed` 离线专席的全部助手回复下方，不再渲染原生「好的回答 / 有问题的回答」按钮，点击不再弹出外部日志反馈弹窗。
2. `packages/dsh-smart-assistant/cordis.patch.yml` 与 `docs/contracts/product.md` 覆盖台账双向一致，Gate 8 与 `pnpm verify` 全绿。
3. 真实 Chrome 实机复测离线财务席确认仅保留「复制」（主理人/专事保留「复制」+「记住这条」），无赞/踩按钮。

## 验收证据

- [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 禁用 `message-feedback` 与 `ui-message-feedback`，[`docs/contracts/product.md`](../../../docs/contracts/product.md) 同 diff 同步登记覆盖台账，Gate 8 双向校验通过。
- 实机 Chrome CDP 离线机密席「财务与数据官」复测与截图目检：回复行仅见「复制」，赞/踩与外部日志反馈弹窗 0 露出。
- `pnpm check`（517/517 单测、17/17 门禁零警告）与 `pnpm check:ui`（`webui-frozen-journeys.mjs` + 5 视口 `walk:dirty`）全绿。
