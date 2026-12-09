---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-581：授权目录保存词法路径不 realpath，一个指向 $HOME 的符号链接把席位围栏放大到整个主目录

> 严重级别：P1（安全：路径围栏可被 symlink 绕过）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- store.ts:154 与 state-and-seat.ts:75-88 只 resolve()/expand ~，不 realpath；isForbiddenAuthorizedDir 也只 resolve()。
- ifc/guard.ts:245-249/311/401 对同一项做 canonical 并信任它为边界。
- deskDir 校验已 canonicalize（store.ts:562）。

## 根因（读码确认）

边界所有权在 guard 用 realpath，保存时用词法路径，二者不一致。

## 复现

1. 在 desk 下创建 export -> ~ 的符号链接。
2. 把它授权给外席 read。
3. 外席可读 ~/Documents、~/Library 等。

## 修复方案（选定）

保存前 realpath 并重新跑 forbidden 检查；根是 symlink 时拒绝或存 canonical；负控。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
