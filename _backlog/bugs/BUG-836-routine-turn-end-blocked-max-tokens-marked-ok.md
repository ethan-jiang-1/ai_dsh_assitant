---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-836：routine 的 turn/end 只把 error/aborted 当失败：blocked / max-tokens / interrupted / forked 被写成 lastStatus=ok「已完成」

> 严重级别：P2（turn/end 只把 error/aborted 判失败（routine-coordinator.ts:88）；blocked/max-tokens/interrupted/forked 全 → lastStatus=ok「已完成」；dispatch 侧 578 行 `!== 'completed'` 即 error）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

值域：给 routine 手动试跑后，用不同 endReason 触发 turn/end。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-routine-turn-end-reasons.ts
```

## 现象与现场证据

```
endReason=blocked      -> lastStatus=ok summary="...（已完成）"
endReason=max-tokens   -> lastStatus=ok ...
endReason=interrupted  -> lastStatus=ok ...
endReason=forked       -> lastStatus=ok ...
endReason=error        -> lastStatus=error
endReason=aborted      -> lastStatus=error
```

- `host/routine-coordinator.ts:88` 只判 error/aborted；对照 `dispatch-coordinator.ts:578` 用 `!== 'completed'` 判 error。
- 相反证据：无 blocked/max-tokens 的 routine 状态断言。

## 根因（读码确认）

- endReason 值域按错误清单（error/aborted）而非成功白名单（completed）判定。

## 复现

1. `probe-routine-turn-end-reasons.ts` 对同一 routine 依次用 blocked / max-tokens / interrupted / forked / error / aborted。
2. 前四个 lastStatus=ok，后两个 error。

## 修复方案（候选，未选定）

- 方案 A：改为 `endReason !== undefined && endReason !== 'completed'` 即 error（与 dispatch 对齐）（代价：小）。
- 方案 B：维护成功白名单并补一条对账测试（代价：小）。
