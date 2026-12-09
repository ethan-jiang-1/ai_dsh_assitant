---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-516：原始档案保存遇 409 file_modified 后没有重新载入/合并路径，重复保存永远 409

> 严重级别：P1（另一个席位/reflection 追加一行后，编辑器保存永远失败；错误文案说 reload before saving，但界面没有 reload）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 cabinet-panel.tsx:837-851：saveFile 使用 savedSha；失败只 warnErr，不刷新 savedSha；applyFile 只在成功时调用。
- 读取 effect 依赖 [tab, fileKey, latestText]，刷新按钮只 store.refresh()，不会重读文件；切换文件会丢弃草稿。
- host brain-routes.ts:78-80 返回 409 文案 “changed on disk while editing; reload before saving.”。

## 根因（读码确认）

409 被当成普通错误 toast，没有“重新载入磁盘版本”或“覆盖/合并”分支；savedSha 永远停在旧值。

## 复现

1. 打开原始档案编辑某文件。
2. 在另一个进程追加一行，再点保存文件。
3. 看到 409；再次保存仍 409，无法继续。

## 修复方案（选定）

409 时提供「载入磁盘最新内容（放弃草稿/保留草稿对照）」并刷新 savedSha；或提供“以我的版本覆盖”的显式确认。

## 修好定义

409 后可重新载入并成功保存；草稿不会被无提示丢弃；错误 zh/en 可读。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
