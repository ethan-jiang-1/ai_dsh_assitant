---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1119：席位正忙时仍可停用，已排队/在途派单继续执行；停用缺 isSeatBusy 门

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：对比 `host/routes/state-and-seat.ts:733-745`（toggle-disabled 无 busy 校验）、`:853-858`（update 的 preset/security 改有 `seat_busy` 门）、`seat-lifecycle.ts:466-475`（rotate 有 `isSeatBusy` 门），以及 `dispatch-coordinator.ts:901-905`（只在派单起始检查 disabled）。

## 最早可拦截层
- 层：host 协调器/路由失败矩阵：让 `roster.isSeatBusy(seatId)` 或 active dispatch 为真 → POST `{action:'toggle-disabled'}`，断言业务应拒绝或至少取消/收尾在途工作；现会 200 success。

## 现象与现场证据
- `state-and-seat.ts:733-745` 的 `toggle-disabled` 分支直接 `updated = {...existing, disabled: !existing.disabled}`，没有 `isSeatBusy` 检查；更新安全边界（:853-858）与 `rotateSeat`（`seat-lifecycle.ts:472`）都有。
- `dispatch-coordinator.ts:903` 只在派发起始 `targetSeat.disabled === true` 时拒绝；已经送给子会话的 followup/正在运行的 agent 没有停用后的强制终止或重检（`dispatch-coordinator` 里无其他 disabled 检查）。
- 确认框文案说「停用会把它从调度中移除；已有会话与档案保留」——实际在途/已排队的派单仍继续。
- 后果：用户以“停用”来止血（例如成本失控或错误结果）时，该席还在跑并可能继续发消息/工具调用。

## 根因（读码确认 / 假设）
toggle-disabled 分支少了 isSeatBusy 门（同文件 update 已有）也没有取消 in-flight/queued 派单的路径；disabled 仅在派单起始点被读取。

## 复现
1. 让某专席有在途/排队的派单（isSeatBusy true）。
2. 我的幕僚 → 该席「更多操作」→ 停用 → 确认：HTTP 200、「状态已更新」，manifest.disabled=true。
3. 该席已送出的任务仍继续执行（后续无 disabled 重检）。
4. 期望：忙时禁止停用并 409（像 update/rotate），或停用时中止/排队暂停。

## 修复方案（候选，未选定）
- 方案 A：toggle-disabled 向 disabled 时先 `roster.isSeatBusy(seatId)`，busy 则 409，文案指“等待完成后可停用”。
- 方案 B：停用同时中断该席活动 dispatch 并把 queued 置为 interrupted；需要和取消逻辑复用。
- 至少：不动手上活的话，确认文案不能声称“从调度中移除”。
