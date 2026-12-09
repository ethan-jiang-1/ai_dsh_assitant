---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-525：审计流水只显示时分秒、渲染原始英文枚举，并静默截断为最近 40 条

> 严重级别：P1（跨天审计无法区分日期；中文界面出现 fs/deny 等英文 token；旧记录无声消失）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 cabinet-panel.tsx:116-119 fmtTime 用 toLocaleTimeString（无日期），非 ISO 回退 iso.slice(11,19) 把 UTC 当时分秒；:899-906 直接渲染 `${e.kind}/${e.outcome}` 与 e.seatId。
- host state-and-seat.ts:325 readIfcAuditEntries(host.dataDir, 40)；没有“最近 40 条”提示或分页。

## 根因（读码确认）

审计表按开发调试视图实现：时间无日期、枚举不本地化、固定 40 条无说明。

## 复现

1. 我的幕僚 → 高级设置 → 审计流水。
2. 查看跨天记录：只有 14:03:05；类型列显示 fs/deny。
3. 超过 40 条后旧记录消失，无提示。

## 修复方案（选定）

时间用本地 YYYY-MM-DD HH:mm:ss；kind/outcome 映射 zh/en 标签；表头/底部标注“最近 40 条”并提供分页或导出（若产品需要）。

## 修好定义

审计行有完整本地日期；枚举中文化；截断窗口明确可见；中英文一致。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
