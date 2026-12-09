---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-508：孤儿未读事项点击先 `markMatterSeen` 再判会话存在，失败时吞掉唯一未读信号

> 严重级别：P1（事项的 thread 已被清理但看板仍显示未读；点击后未读先被清掉，随后打开失败，用户永久失去“有新回复”的提示）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `board/action-board.tsx` 的点击路径：先 `void store.markMatterSeen(matter.matterId)`，随后检查 `targetSid`/会话是否存在，不存在时只 `toastWarn` 并 return。
- 代码注释明确预期“thread 被清理”的孤儿事项；但没有把 seen 放到成功打开之后。

## 根因（读码确认）

副作用顺序错误：先清未读再验证目标；失败路径不回滚 seen，也没有重新拉取看板。

## 复现

1. 构造一个 `matter` 仍在 `state.matters`、但 `session` 已不存在的未读事项。
2. 点击该看板项。
3. 看到“无法打开会话”提示，但未读角标已消失；刷新后也不会恢复。

## 修复方案（选定）

先解析/校验 `targetSid` 与会话存在，再 `markMatterSeen`；打开失败时保持未读并 `toastWarn`；若无法预先校验，则在成功回调后再 mark，失败路径不 mark。

## 修好定义

孤儿事项点击失败时未读标记不变；正常事项点击后仍清未读；有行为测试覆盖“先校验后 mark”的顺序。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
