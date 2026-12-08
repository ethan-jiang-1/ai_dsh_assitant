---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-515：对最后一条记忆点「别记」必然 400（USER.md cannot be empty），用户无法删除第一条偏好

> 严重级别：P1（第一条偏好写入后无法删除；重试永远失败，且报错是宿主英文原文）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 memory-hub-panel.tsx:444-447 的别记走 updateMemoryLine(key, lineIndex, '')；contract/cards.tsx:401-407 生成空文件；host brain-routes.ts:66-68 对 content.trim() === '' 返回 400 USER.md cannot be empty.
- 纯函数执行：updateMemoryLine("- 喜欢咖啡\n", 0, "") -> "\n"，trim()===''。
- parseMemoryItems 支持（当前无记录）空标记；commitments 已用该约定（cabinet-core/brain/commitments.ts:140），记忆路径没有。

## 根因（读码确认）

删除最后一条时写空字符串，宿主把空文件视为非法；客户端没有用既有空标记，也没有在删除前给出不可删除说明。

## 复现

1. 在新 profile 里快速记住一条偏好。
2. 点该条的「别记」。
3. 看到 USER.md cannot be empty；条目仍在，重试无效。

## 修复方案（选定）

删除后若内容为空，写 parseMemoryItems 认可的空标记（如「（当前无记录）」）；或禁用最后一条删除并说明原因；错误映射为中文。

## 修好定义

最后一条偏好可删除（文件仍合法）或按钮明确禁用；重试不再 400；zh/en 文案正确。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
