---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-836：routine 的 turn/end 只把 error/aborted 当失败：blocked / max-tokens / interrupted / forked 被写成 lastStatus=ok「已完成」

> 严重级别：P2（turn/end 只把 error/aborted 判失败（routine-coordinator.ts:88）；blocked/max-tokens/interrupted/forked 全 → lastStatus=ok「已完成」；dispatch 侧 578 行 `!== 'completed'` 即 error）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：`turn/end reason.kind` 的 completed / blocked / max-tokens / interrupted / forked / error / aborted / undefined。`it('BUG-836 routine turn/end treats every non-completed reason as an error')` 逐一断言：仅 completed（及 undefined）→ ok，其余 → error。
- **表示**：成功白名单 `completed`，与 `dispatch-coordinator.ts` 的 `endReason !== undefined && endReason !== 'completed'` 同口径；summary 带 `（执行异常：<reason>）`。同测试断言 summary。
- **时序**：turn/end 结算即写 lastStatus，无二次修正路径；同测试逐 reason 重跑并断言每次都被正确覆盖。
- **相反证据**：`tests/host/cabinet-host-and-roster.spec.ts` 的 `BUG-382` 并发 manual routine 用例（completed 必须仍为 ok）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — `onTurnEnd` 改成功白名单：仅 `completed`（或旧日志的 `undefined`）为 `ok`，其余 `endReason` 一律 `error`，与 `dispatch-coordinator.ts` 的 `endReason !== undefined && endReason !== 'completed'` 同口径；summary 写 `（执行异常：<reason>）`。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-836 routine turn/end treats every non-completed reason as an error`。修前红：`endReason=blocked: expected 'ok' to be 'error'`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
