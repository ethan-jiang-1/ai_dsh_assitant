---
status: 已修
severity: P0
opened: 2026-11-28
---

# BUG-079：工作台搬家重挂载丢失 6 步反馈，且有活对话时无加载态并导致左栏分裂出双「高管幕僚台」

> 严重级别：P0（阻断）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 经用户授权修复，通过机械门禁 `pnpm check`（69 tests / 17 gates，客户端 987 行 `< 1,000`）与无头 Chrome CDP 实机端到端验证（`consoleProblems = 0`、`exceptions = 0`）｜去向：none（既定契约与交互对齐）
> 可关闭：是

## 症状

1. **空会话搬家后 6 步反馈与成功提示消失**：实机 CDP 实验（`runtime/tmp/v2-proto-e2e/shots/21-desk-relocate-6steps.png`、`report.json`）显示，空会话搬家实际已将 `manifest.revision` 从 `7` 推进至 `12` 并切换 `deskDir`，但页面渲染 `hasSteps6: false`、`notice: null`，用户看不到 6 步原子轮转进度与成功横幅。
2. **有活对话时搬家无加载态且左栏分裂出双「高管幕僚台」**：当 `chief` / `secretary` / `research` 已有真实对话后点击「切换并搬家」，界面无任何忙碌提示或禁用态；5s 后实拍（`runtime/tmp/v2-proto-e2e/shots2/21b-desk-relocate-5s.png`、`report-llm.json`）左栏分裂出两个同名 `高管幕僚台` 工作区，若中途退出服务 `cabinet.yaml` 会停在半搬家状态（4 席仅到 `revision: 4`），后续从交付物跳转到右栏溯源阅读也会落空到空白 `选择工作区`（`25b-dark-reader-live.png`）。

## 根因（已确认）

1. **宿主 `clearArchivedCurrent()` 触发面板重挂载 + `refresh()` 覆写搬家反馈**：搬家归档旧会话时，`vendor/dsh` `ui-workspace` 的 `clearArchivedCurrent()` 会对已选中旧会话调用 `clearMain()` → `ctx.layout.selectPanel(null)`，导致 `CabinetMainPanel` 卸载重挂载（清空本地 `useState` 的 `notice` 与 `relocateSteps`），并再次触发首屏 `useEffect` 调用 `store.refresh()` 覆写 `relocatedAt`。
2. **后端逐席串行 LLM 整理 + 逐席提交工作区**：原 `relocateDeskDir` 逐席调用 `rotateSeat(seat.id, newDeskDir)`，在已创建新工作区后仍串行触发真实 LLM 记忆整理并逐席提交 `cabinet.yaml`，末尾才调 `pruneStaleCabinetWorkspaces`，制造出数秒至数十秒的双「高管幕僚台」分裂与半搬家窗口；期间前端未呈现忙碌/禁用态。

## 复现

1. 在干净工作台目录输入框填入新路径，点击「切换并搬家」（`dsha-desk-relocate`）：空会话下完成后 `dsha-relocate-steps` 与 `dsha-cab-notice` 均不显示。
2. 先与 2–3 个幕僚完成真实对话后再执行「切换并搬家」：按钮无忙碌反馈，数秒内左栏同时出现两个 `高管幕僚台` 工作区。

## 修复关联

- [rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts)（新增批量原子协议 `executeDeskRelocation`：先并行完成全席会前记忆整理，再一次性建新工作区、建/迁会话与日程、单次乐观锁原子提交 `cabinet.yaml`、集中归档旧会话）
- [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts)（`consolidateSessionNow` 支持有界 `timeoutMs`）
- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)（`relocateDeskDir` 改用单飞 `executeDeskRelocation`、搬家前忙碌校验、8s 并行整理上限、立即清扫旧「高管幕僚台」工作区与同步工具）
- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts)（`CabinetStateSnapshot.relocate` 持久保存 `relocating` / `done` 反馈并在 `store.refresh()` 间保留，提供 `clearRelocateFeedback()`）
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（搬家在途禁用表单并展示 `搬家中…` / `dsha-relocate-busy`，订阅 `layout.panelInfo` 防止 `clearArchivedCurrent()` 踢出面板，从 store 渲染 6 步完成胶囊与语义成功/警告横幅）
- [roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts)
- [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. `CabinetClientStore` 在 `store.refresh()` 与面板重挂载期间保留搬家反馈状态（直至用户关闭提示或切换子 Tab），确保「切换并搬家」在真实 DSH Web 中稳定显示 6 步完成胶囊（`dsha-relocate-steps`）与语义化成功/警告横幅（`dsha-cab-notice`）。
2. 「切换并搬家」请求在途期间展示明确忙碌/进度状态并禁用重复提交，直至 `api/cabinet.desk` 返回。
3. `relocateDeskDir` 消除/收敛多席分裂窗口（先行并行有界完成会前记忆整理、再原子切换工作台工作区与清扫旧 `高管幕僚台`），确保搬家完成后左栏仅存唯一一个 `高管幕僚台` 工作区且全部启用席位均已绑定新目录。
4. 通过 Vitest 单测/宿主测试与真机 CDP 端到端验证（`consoleProblems = 0`、`exceptions = 0`）。

## 验收证据

- 纯核单测：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) 验证 `executeDeskRelocation` 先并行整理再建工作区并单次原子提交 `cabinet.yaml`；
- 宿主集成：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) 验证并行整理、忙碌拦截、单次 revision 递增与旧 `高管幕僚台` 工作区彻底清扫；
- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证搬家忙碌态、`activePanelId -> null` 面板留存守卫、卸载重挂载 + `store.refresh()` 后 6 步胶囊与绿色横幅保持及关闭清空；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-079-081-cdp/report.json`）：先打开席位会话绑定 `mainReference` 后回幕僚台执行搬家，`panelVisible: true`、`stepCount: 6`、`noticeClass: "dsha-cab-notice ok"`、`storages/workspace.json` 仅存唯一 `高管幕僚台`（4 旧会话全归档、4 新会话全置顶）、`cabinet.yaml` 单次原子提交、`consoleProblems = 0`、`exceptions = 0`。
