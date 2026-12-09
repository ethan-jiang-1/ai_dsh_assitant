---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-522：清空「何时请托（路由提示）」后保存被静默忽略，旧路由提示仍生效

> 严重级别：P1（用户删掉路由提示并看到“席位已保存”，重新打开仍是旧文案，调度仍按旧提示）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 cabinet-panel.tsx:367/387：routing = draft.whenToConsult.trim() !== '' ? { whenToConsult } : undefined；但 payload 里 routing 只在该对象存在时展开，清空时根本不发 routing 字段。
- host state-and-seat.ts:651：'routing' in body ? parseRoutingContract(body.routing) : existingRouting；不发字段就保留旧值。

## 根因（读码确认）

清空状态被编码成“字段不存在”，宿主把不存在解释为“保持原值”；只有非空才发送。

## 复现

1. 编辑一个已有路由提示的席位（如财务）。
2. 删除「何时请托」文本，保存。
3. 重新打开：旧文本仍在；调度仍按旧提示。

## 修复方案（选定）

清空时显式发送 routing: null/{}（宿主已支持 parseRoutingContract 空值），或客户端发送空对象；补行为测试。

## 修好定义

清空并保存后 routing 被移除；重新打开为空；非空路径不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
