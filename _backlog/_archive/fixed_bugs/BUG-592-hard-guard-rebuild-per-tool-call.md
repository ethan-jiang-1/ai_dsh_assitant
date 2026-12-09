---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-592：硬守卫每次工具调用重建两次 pack.yaml/知识集合，并递归 lstat 每个集合最多 400 文件

> 严重级别：P1（知识库越大，助手每个工具调用越慢；10 次工具=20 次 YAML 解析+数千 lstat）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- ifc-hooks.ts:70-73 evaluateHardGuard → buildHardGuardContext；:195-199 pre-execute 与 :431 tools.guard 各一次。
- service.ts:753-767 buildHardGuardContext → resolveSeatKnowledge(false)。
- catalog.ts:180-226 countKnowledgeDocuments 递归 readdir+lstat（每集合 400 文件）。

## 根因（读码确认）

guard context 没有按 manifest revision/pack mtime 缓存；前后置各建一次。

## 复现

1. 让一个席位有 3 个各 300 文档的知识集合。
2. 执行 10 次工具调用；观测 pack.yaml 解析/递归 walk 次数。

## 修复方案（选定）

每轮/每 revision 构建一次不可变 guard context，前后置共享；知识 docCount 缓存 + mtime 失效。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
