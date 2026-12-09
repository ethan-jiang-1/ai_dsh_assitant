---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-498：错误横幅不是 live region，保存失败不播报；字段也没有 `aria-invalid`/`aria-describedby`

> 严重级别：P1（保存席位/文件/记忆失败时，视觉用户可能看不到顶部横幅，读屏用户则完全听不到；表单字段没有任何错误关联，用户会反复提交）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/evidence2/evidence2.json`）：断网后 `[data-testid="dsha-cab-notice"]` 显示“网络连接失败…”，但 `role` 与 `aria-live` 均为空；`dsha-file-editor` 同时被禁用。
- 源码 `cabinet-panel.tsx` 的 `banner` 渲染只有 `data-testid`/`data-dsha-err`/className；没有 `role="alert"` 或 `aria-live`。`submitDraft` 的错误走 `setNotice`，成功才走原生 toast（`role="alert"`）。
- 席位表单失败时没有给 `dsha-seat-display-name` 等字段加 `aria-invalid`/`aria-describedby`。

## 根因（读码确认）

错误反馈统一走视觉 banner，未接入原生 Toast 的 live 语义；字段校验只返回文案，没有把错误状态写回控件。

## 复现

1. 在「我的幕僚」断网或提交重复席位 ID 触发错误。
2. 观察 `[data-testid="dsha-cab-notice"]` 出现，但读屏没有播报；焦点仍在按钮。
3. 检查对应 input：`aria-invalid` 与 `aria-describedby` 均为空。

## 修复方案（选定）

错误横幅按 tone 加 `role="alert"` + `aria-live="assertive"`（成功/警告用 `status`/`polite`）；保存失败时给首个出错字段加 `aria-invalid` 与指向 banner 文本的 `aria-describedby`；如可行，聚焦该字段。

## 修好定义

错误 banner 在出现时被读屏播报；至少席位显示名与原始档案编辑器有 `aria-invalid`/`aria-describedby` 关联；成功路径仍使用原生 toast。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
