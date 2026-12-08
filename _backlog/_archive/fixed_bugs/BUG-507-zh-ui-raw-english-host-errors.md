---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-507：zh-CN 界面直接显示宿主英文错误（409/400），`fmtErr` 只映射了两类网络/会话错误

> 严重级别：P1（中文管理者在夜失败、重复席位、空承诺等路径会看到整句英文；错误可读性与产品语言契约同时被破坏）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `contract/i18n.ts` 的 `fmtErr` 只处理 `unknown session` 与 `failed to fetch/networkError/load failed/fetch failed/err_internet_disconnected`，其余原样返回。
- 宿主 `brain-routes.ts` 返回 `USER.md changed on disk while editing; reload before saving.`、`Commitment text cannot be empty.`；`state-and-seat.ts` 返回 `Invalid or duplicate seat id: …`。
- 这些错误会进入 `setNotice`/`toastWarn`，在中文 UI 中原样显示。

## 根因（读码确认）

错误本地化只覆盖网络层；宿主的业务错误码/英文文案没有映射表，客户端直接透传。

## 复现

1. 中文界面打开「我的幕僚 → 高级设置 → 原始档案编辑」，在另一个进程改同一文件后保存。
2. 或提交重复席位 ID / 空承诺。
3. 观察 banner/toast 是整句英文。

## 修复方案（选定）

扩展 `fmtErr`：按宿主错误片段映射为 zh/en（`changed on disk`、`Invalid or duplicate seat id: <id>`、`Commitment text cannot be empty` 等），保留未知错误的原文作为兜底并加“服务返回：”前缀；最好让宿主同时返回 `errorCode` 供客户端映射。

## 修好定义

三类已知宿主错误在 zh-CN 下显示中文；en 下显示英文；未知错误仍保留原文可诊断；补 `fmtErr` 单测。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
