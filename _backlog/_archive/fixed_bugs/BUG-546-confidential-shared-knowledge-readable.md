---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-546：外联/内部席可 read/grep/glob 到 shared/knowledge 下的机密集合

> 严重级别：P1（安全：分类围栏只拦 kb_search，运行期文件读取允许）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- guard.ts:377-392 先允许 sharedRoot 下非 shared/confidential 的读取，matchedKnowledge.classification!==confidential 的检查被前面的分支短路。
- catalog.ts:341-347 对外席隐藏机密集合，导致 matchedKnowledge.matched=false，无法触发拒绝。
- 触发：shared/knowledge/board 声明 confidential，外席 glob/read 可读。

## 根因（读码确认）

共享目录白名单与按集合 classification 的围栏顺序错误；机密集合不在 shared/confidential 约定路径。

## 复现

1. 声明 shared/knowledge/board classification: confidential。
2. 从外联席调用 glob(path=shared/knowledge) 与 read(board 文件)。
3. 内容被返回。

## 修复方案（选定）

对 canonical 目标解析未过滤的集合分类；外席/内部席对 confidential 集合 read/grep/glob 一律拒绝；扩展递归根检查。

## 修好定义

外席无法读取机密 shared 集合；kb_search 同样拒绝；负控覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
