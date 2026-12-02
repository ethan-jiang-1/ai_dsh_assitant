---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-171：「TA 记得的」与「记忆与成果」在经 AmbientDock 确认或撤回记忆提案后不刷新正文，界面与磁盘 `USER.md` 长期脱节

> 严重级别：P2（界面展示滞后于权威落盘状态）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
用户在客厅停留于「TA 记得的」伴随页签（或在「记忆与成果」面板期间），通过输入框上方 AmbientDock 点击「确认」或「撤回」某条记忆提案后，磁盘 `<cabinetHome>/USER.md` 已立即更新，但页面正文卡片长期不刷新，仍展示旧内容，直至切换会话或重挂载组件。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-walk-v3.mjs`（Probe D2，隔离真实 `dsh web` + 无头 Chrome CDP + 磁盘 `USER.md` 对账）实测输出：

```json
{
  "diskHasNewBullet": true,
  "companionHadBefore": false,
  "companionHasAfter": false
}
```

- 在客厅「TA 记得的」页签打开状态下，点击 AmbientDock 记忆提案浮条的「确认」（`dsha-dock-mem-confirm`）；
- 磁盘 `USER.md` 已写入 `- **周报格式**：先给 3 行结论再给数据附件`，AmbientDock 浮条也切换为「已记住」；
- 等待轮询完成后，「TA 记得的」中的「我的画像与偏好」卡片（`dsha-view-user-profile`）依然不含该新条目（`companionHasAfter: false`）。

## 根因（读码确认）

- [session-views.ts:200-205](../../packages/dsh-smart-assistant/src/client/session-views.ts#L200-L205) 与 [memory-hub-panel.ts:33](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L33) 重新拉取 `USER.md`/`MEMORY.md` 文件内容的 `useEffect` 依赖数组均只写了 `[state.manifest.revision, state.conflicts.length]`；
- 确认/撤回记忆提案或后台 `remember_preference`/巩固写入并不会改变 `manifest.revision` 或 `conflicts.length`，因此两个视图完全不会触发文件重拉。

## 复现

1. 在 `<cabinetHome>/shared/memory-proposals.json` 存在一条 `targetFile: "USER.md"` 的待确认记忆提案。
2. 打开客厅（非空白会话）并切换至「TA 记得的」页签。
3. 在输入框上方 AmbientDock 点击「确认」等待 2 秒，观察磁盘 `USER.md` 已写入新条目但上方「我的画像与偏好」卡片未刷新。

## 修复方案（选定）

- **方案 A（推荐：在 `/api/cabinet.state` 透出单调递增的 `memoryRevision`）**：`host.recordMemoryChange(...)` 已维护 `host.getMemoryRevision()`，将其透出至 `/api/cabinet.state` 并加入 `session-views.ts:205` 与 `memory-hub-panel.ts:33` 的 `useEffect` 依赖数组（保留 `MemoryHubPanel` 中用户正在编辑的 `draftText` 不被覆盖）。优点：覆盖 Dock、模型工具、后台巩固及多标签页全部记忆变更，且无变更时零多余请求。
- **方案 B（纯前端派生提案签名）**：将 `(state.memoryProposals ?? []).map(p => \`${p.id}:${p.status}\`).join(',')` 加入两处 `useEffect` 依赖。优点：零后端改动；缺点：不覆盖无提案变更的直接文件/工具写入。

## 修好定义

1. 「记忆与成果」与「TA 记得的」在提案状态变化（确认/撤回/后台写入）后重新拉取 `USER.md`/`MEMORY.md`。
2. 依赖签名包含提案的「id:status」集合，不只 `manifest.revision` 与 `conflicts.length`。
3. 测试：客户端 spec 改文件内容 + 改提案状态后重新渲染，面板显示新内容。

## 验收证据

- 代码：`session-views.ts` 增加 `proposalSig` 并进依赖；`memory-hub-panel.ts` 的 effect 依赖加入提案状态串。
- 单测：`tests/client/companion-and-provenance.spec.ts` 的 BUG-171 用例（确认后重取到「按半年复核」）。
