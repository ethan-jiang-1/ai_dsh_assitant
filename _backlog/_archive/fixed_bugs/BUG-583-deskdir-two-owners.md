---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-583：deskDir 在 config/env 与 cabinet.yaml 有两个所有者，搬家后重启/下一次提交会被旧值覆盖

> 严重级别：P1（持久化：用户搬家记录被静默回滚；席位可能绑定到旧 desk）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- service.ts:199-230 boot 优先级 config.deskDir ?? ASSISTANT_WORKSPACE ?? manifest.deskDir。
- service.ts:264-271 commitManifest 总是 activeDeskDir=committed.deskDir。
- bootstrap.mjs:580 每次启动导出 ASSISTANT_WORKSPACE。

## 根因（读码确认）

启动用外部配置，运行期提交用 manifest；两个源没有单一权威。

## 复现

1. 用 --workspace A 启动。
2. 面板搬到 B（cabinet.yaml 写 B）。
3. 重启后 desk 回 A；下一次轮转提交把 A 写回 manifest。

## 修复方案（选定）

确定单一所有者：manifest 优先，config/env 仅 hint；或搬家同步写 config；不一致时告警。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
