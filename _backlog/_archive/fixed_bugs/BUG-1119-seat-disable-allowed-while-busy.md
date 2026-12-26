---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1119：席位正忙时仍可停用，已排队/在途派单继续执行；停用缺 isSeatBusy 门

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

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

## 修好定义
- 值域：非忙席位 `toggle-disabled`（禁用 / 启用）仍 200；忙席位（running / pending user interaction / non-empty inbox）禁用 → 409 `seat_busy`，`manifest.disabled` 不变；主入口禁用仍 `primary_immutable`；未知 seat 404。
- 表示：忙判定复用 `roster.isSeatBusy`（与 update 的 preset / security 门、rotate 同一 owner）；`disabled:true` 只表示不再接新派单。
- 时序：席位有在途 / 排队任务 → 停用被 409 拒绝且任务继续 → 任务结束后重试成功；启用已停用席位不受忙门阻塞。
- 相反证据：`tests/host/cabinet-routes.spec.ts` 的 toggle-disabled 日程同步测试使用空闲席位，保留；`tests/host/seat-routes.spec.ts` 的 update 409 门保持；新增 `toggle-disabled refuses a busy seat with 409 seat_busy and allows retry after it is idle (BUG-1119)`。
- 升维：停用不是「中止任务」的替代；与 update / rotate 共用 `isSeatBusy` 单一边界，不再在 toggle 分支漏检；UI 文案同步说明忙时需先完成任务。
- L1重构：把 toggle-disabled 纳入与 update / rotate 相同的 `isSeatBusy` 门（同一 helper / 同一 409 契约），不再在停用入口维护第二套安全边界。

## 修复关联
- 改动：`src/host/routes/state-and-seat.ts` 抽出 `seatBusyConflict` 统一 409 契约，`update` 与 `toggle-disabled` 共用；仅禁用方向过门，启用不受阻；`cabinet-panel.tsx` 停用确认文案改为「进行中的任务需先完成」。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/seat-routes.spec.ts` → 新增用例失败（忙席停用返回 200 而非 409）。
- 绿：同命令 → 6 passed，含 `toggle-disabled refuses a busy seat with 409 seat_busy and allows retry after it is idle (BUG-1119)`（覆盖 running、pending approval interaction、non-empty inbox 三个 busy 分支及空闲后重试、忙时启用）。
- 兄弟面：全仓仅 `toggle-disabled` 写 `disabled`；`update` 的 preset / security 忙门复用同一 helper；`rotateSeat` 仍使用同一 `roster.isSeatBusy` 谓词。
