---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-232：「记忆与成果」到期待复审「改口径」提交纯空白内容时假报「已改口径 · 撤销」

> 严重级别：P2（用户输入纯空格回车确认「改口径」后，后端忽略修改未写盘，但前端关闭编辑器并弹出成功 Toast 误导用户以为已改好）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore3.mjs`）：
   - 进入「记忆与成果 → 到期待复审」，对 `cmt-dirty-overdue` 点击「改口径」打开行内编辑器；
   - 输入纯空格 `'   '` 后按 `Enter` 提交；
   - 界面关闭行内编辑器并弹出绿色 Toast：`["已改口径 · 撤销"]`；
   - 但页面上的承诺文案仍保持原值 `周五前确认 Q4 预算上限`（`shared/commitments.md` 磁盘未变化）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1242-L1245) 处理 `action === 'edit'` 时：
  ```ts
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (text === '') return entry
  ```
  空串时直接返回原记录且仍返回 `200 { ok: true }`；
- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L155) 未在提交前校验 `draft.text.trim() === ''`（也未禁止空提交），收到 200 后即关闭编辑器并弹出「已改口径」与「撤销」Toast。

## 复现

1. 在「记忆与成果」存在逾期承诺时，点击「改口径」。
2. 清空文本框或仅输入空格，按 `Enter` 提交。
3. 观察提示与卡片内容：弹出绿色「已改口径 · 撤销」提示且编辑框关闭，但承诺正文纹丝不动。

## 修复方案（候选，未选定）

- **方案 A**：前后端协同校验——后端 `handleCommitments` 在 `action === 'edit'` 且 `text === ''` 时返回 `400`，前端 `onSave` 遇到 `restating.text.trim() === ''` 时提示输入内容或取消编辑而不发请求（代价：仅 ~4 LOC，避免无意义写文件与假成功提示）。
- **方案 B**：若用户清空内容提交则视作取消编辑（`setRestating(undefined)` 且不触发请求与 Toast）（代价：需确保不会让人误以为已清空承诺内容）。

## 修好定义

- 后端 `/api/cabinet.commitments` `action === 'edit'` 在 `text.trim() === ''` 时返回 `400`；前端 `memory-hub-panel.ts` 提交前校验非空，空白时给出提示并保持编辑器打开、不弹假成功 Toast。
- 回归测试覆盖前端空白提交拦截与后端 400 拒绝。

## 验收证据

- [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts)、[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：前端拒空白改口径并弹提示，后端对空白 `edit` 返 400。
