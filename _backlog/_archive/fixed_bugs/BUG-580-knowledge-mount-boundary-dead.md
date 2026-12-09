---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-580：知识 mount / authorizedDirs 的敏感根围栏是死代码，外席可通过 kb_search 索引 $HOME 凭据

> 严重级别：P1（安全：机密/凭据通过知识索引进入任意席位）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- store.ts:154-156 校验 authorizedDirs 与 :297-303 校验 knowledge mount 时没有传 boundaries；isForbiddenAuthorizedDir 只检查 clean===root。
- state-and-seat.ts:75-76 是唯一传 boundaries 的调用点。
- mount 声明为 internal 时 resolveSeatKnowledgeCollections 不拦；kb_search 直接 extractDocumentLines，不走 checkHardGuardSync。

## 根因（读码确认）

敏感根校验函数依赖可选 boundaries；磁盘声明路径没有传入。

## 复现

1. 在 pack/cabinet.yaml 声明 scope:mount path:~/ 的 internal 知识集合。
2. 从外联/离线席调用 kb_search 搜索 docker/gh 配置。
3. 命中并返回片段，无 confidential taint。

## 修复方案（选定）

两处调用传入 {userHome,dshHome,dataDir}；mount 根为敏感目录/其祖先时拒绝；补负控（~/.docker 必须 0 命中）。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
