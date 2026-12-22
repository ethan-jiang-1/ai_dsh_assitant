---
status: 排查中
severity: P0
opened: 2026-12-23
source: audit
---

# BUG-889：matter.specialistChildren[to] 未随降档/撤权/轮转失效，cabinet_ask 仍复用旧档位存活子代理（RES-REM）

> 严重级别：P0（RES-REM 撤权失效 / 跨档复用）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
应用 RE-31 Ch.07 权限撤除变异（`RES-REM`）审计 `src/host/dispatch-coordinator.ts:888-892` 并全仓 `git grep specialistChildren`。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:888-892`：`existingChildLive` 仅检查 `!this.activeDispatchBySession.has(existingChildId)` 且仍在 `this.ctx.agents.list()` 中，随后直接 `subagents.sendMessage(...)` 复用旧子代理。
- `handlePostSeat`、`rotateSeat` 与 `syncSeatPresetOrRotate` 均未清理 `matter.specialistChildren[to]`。
- 未核对存活子代理创建时的 `agentPreset`、`clearance`、`capabilities`（`disableNativeTools`/`fsMode`）签名与当前 `SeatSpec` 是否一致。

## 根因（读码确认）
- 专事与子代理的绑定缺少“能力/档位签名一致性”守卫与席位变更失效路径，导致降档或撤权后仍可借存量子代理绕过 `rotation_required` 并保留旧工具面与旧机密上下文。

## 复现
1. 在专事 M 中用 `cabinet_ask(to="researcher")` 启动 `cabinet-general`/`cabinet-sealed` 子代理 C（写入 `M.specialistChildren.researcher = C`）并读取机密资料。
2. 将 `researcher` 调整为 `cabinet-external` / `internal`（或收紧 `disableNativeTools`/`fsMode`）并完成根会话轮转。
3. 在专事 M 内再次调用 `cabinet_ask(to="researcher")`，观察仍复用旧档位存活子代理 C。

## 修复方案（候选，未选定）
- 方案 A：在 `specialistChildren` 记录或运行时校验 `preset/clearance/capSignature` 并在 `handlePostSeat`/`rotateSeat` 时清理不匹配绑定，发现不匹配即新起子代理（代价：降档后专事失去旧子代理对话续接，但符合安全撤权契约）。
- 方案 B：在 `dispatch-coordinator.ts` 复用前仅校验 `childAgent.session.header.agentPreset === seat.preset`（代价：仅修档位切换，不覆盖 `fsMode`/`disableNativeTools`/密级收紧）。
