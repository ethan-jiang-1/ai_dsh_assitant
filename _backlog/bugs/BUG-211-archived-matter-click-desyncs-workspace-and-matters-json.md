---
status: 排查中
severity: P1
opened: 2026-12-04
---

# BUG-211：点击「已归档」专项仅解档 DSH 会话未同步 `matters.json`（状态分裂且无法再归档），缺失会话时抛未捕获异常

> 严重级别：P1（归档往返数据状态分裂，且失效会话点击无兜底直接抛错）｜发现：2026-12-04（exploratory CDP 测试）｜状态：排查中

## 现象与现场证据

1. **归档→点击已归档状态分裂**：在真实会话隔离沙盒中，打开 `AI 公司收购` 并点击顶栏 `✓ 办完归档`：
   - 归档成功：`matters.json` 状态变为 `"archived"`，出现绿色 Toast `已办完归档「AI 公司收购」`，左栏出现 `已归档（1）`；
   - 随后展开 `已归档（1）` 并点击 `AI 公司收购`：会话被打开，但 `/api/cabinet.state` 中该专项仍为 `"status": "archived"`，左栏仍停留在 `已归档（1）`，顶栏标签仍显示 `已归档` 且 `✓ 办完归档` 按钮消失（`hasArchiveBtn: false`）；而 DSH `uiWorkspace` 层却已执行了 `unarchiveSession`，形成双状态源分裂。
2. **缺失底层会话时抛未捕获异常**：在 `dirty-seed` 隔离实例（`matters.json` 中 `sessionId` 在 DSH 会话存储不存在）点击专项行时，页面静默无响应，控制台抛出未捕获异常：`Error: sessions.retain: unknown session session-dirty-matter-q4`（连续触发 4 次）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 94–101 行：
  - 点击 `bucket === 'archived'` 条目时仅调用了 `ctx.uiWorkspace.unarchiveSession(entry.matter.sessionId)`，没有调用任何宿主 API 恢复 `matters.json` 的 `status`，也没有保持只读归档语义；
  - 调用 `openSessionAndClose(ctx, entry.matter.sessionId)`（[`chrome/cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 第 141 行）未做 `try/catch` 或前置校验，若底层 DSH 会话已被清理或迁移则直接抛出未捕获异常且无 Toast 提示。

## 复现

1. 打开任意活跃专项，点击顶栏 `✓ 办完归档`，确认返回「私人主理人」且左栏出现 `已归档（1）`。
2. 点击展开 `已归档（1）`，点击刚才归档的专项条目。
3. 观察顶栏标签仍为 `已归档`、无重新归档按钮、左栏仍留在 `已归档（1）`，同时 DSH 侧该会话已被 `unarchiveSession` 解档。

## 修复方案（候选，未选定）

- **方案 A（只读回看 + 显式「重新打开」按钮）**：点击「已归档」专项时直接打开会话回看（若 DSH 需要临时打开则不改变业务归档状态），在专项顶栏把归档态按钮替换为「重新打开」；仅当用户显式点击「重新打开」或在新轮发言时才同步将 `matters.json` 状态迁回活跃并解档 DSH 会话；同时为 `openSessionAndClose` 加异常捕获与温和 Toast。代价：需新增一个宿主 `reopenMatter` API 端点。
- **方案 B（点击即完整解档）**：点击「已归档」专项时同时调用宿主 `reopenMatter` API 更新 `matters.json` 与 `ctx.uiWorkspace.unarchiveSession`，并弹 Toast 提示已恢复至活跃列表。代价：用户仅仅想回看旧档案也会误把已归档事项重新激活。
