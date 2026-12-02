---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-152：「承诺待办与定时提醒」直接渲染 `commitments.md` 原始 HTML 注释元数据、反引号 ID 及已作废/已完成条目

> 严重级别：P1（高频面板直接泄露内部协议注释且混显已作废条目）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
`cabinet-core` 将承诺账本按结构化行格式写入 `shared/commitments.md`（含 `[ ]`/`[-]`/`[x]` 状态、反引号 `cmt-...` ID 与 `<!-- session=... | turn=... | quote=... | dedupe=... -->` HTML 注释元数据）。实测表明「记忆与成果」与客厅「进展与成果」中的承诺列表均直接把这些原始协议注释逐字渲染给用户，并把已作废（`[-]`）和已完成（`[x]`）条目一并混显为活跃待办。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-walk.mjs`（Probe F1，隔离真实 `dsh web` + 无头 Chrome CDP）实测「记忆与成果 → 承诺待办与定时提醒」DOM 输出：

- `leaksHtmlComment: true, leaksCancelledRow: true, leaksDoneRow: true`
- 页面逐字渲染内容示例：
  - `[ ] \`cmt-overdue1\` 周五前把 Q4 预算拆解表发给财务总监 <!-- session=... | turn=2 | quote=周五前一定把预算表发给财务总监 | due=2026-11-20T00:00:00.000Z | owner=chief | created=2026-11-18T00:00:00.000Z | updated=2026-11-18T00:00:00.000Z | dedupe=1111111111111111 -->`
  - `[-] \`cmt-cancel01\` 已作废的旧供应商比价任务 <!-- ... -->`
  - `[x] \`cmt-done0001\` 已完成的 Q3 董事会简报 <!-- ... -->`
- 现场截图：`runtime/tmp/explore/e4-webui-cdp/shots/06-memory-hub-panel.png`。

## 根因（读码确认）

- [commitments.ts:126](../../packages/cabinet-core/src/brain/commitments.ts#L126) 按结构化 Markdown + HTML 注释格式写入 `shared/commitments.md`；
- 但 [memory-hub-panel.ts:142, 201](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L142-L201) 与 [session-views.ts:183](../../packages/dsh-smart-assistant/src/client/session-views.ts#L183) 均直接用通用 `parseMemoryItems()` / `renderReadableBullets()`（[cards.ts:196-222](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L196-L222)）逐行展示，仅剥离行首 `- `，未复用 [cards.ts:79](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L79) 的 `COMMITMENT_LINE_RE` 解析结构化字段，也未过滤 `cancelled` / `done` 条目。

## 复现

1. 通过 `recordCommitment` 或 `POST /api/cabinet.commitments` 向 `<cabinetHome>/shared/commitments.md` 写入至少一条承诺（含已作废 `[-]` 或已完成 `[x]` 记录）。
2. 打开 WebUI → 「记忆与成果」→ 滚动至「承诺待办与定时提醒」（或客厅 → 「进展与成果」→ 「承诺待办与日程提醒」）。
3. 观察界面直接暴露 `[ ] \`cmt-...\`` 与完整 `<!-- session=... | dedupe=... -->` 注释，并混显 `[-]` 已作废记录。

## 修复方案（选定）

- **方案 A（推荐：由 `/api/cabinet.state` 直接返回 `cabinet-core` 解析后的结构化 `commitments[]`）（选定）**：服务端用单一事实源 `loadCommitments(host.dataDir)` 解析并返回结构化列表，客户端直接按状态过滤（隐藏 `cancelled`、分组或徽标区分 `done`）并渲染干净文案与到期时间标签，彻底消除客户端影子正则解析器。代价：略微增加 `/api/cabinet.state` 响应体积，需保持对用户手写纯 bullet 行的兼容。
- **方案 B（纯客户端解析）（未选，理由见下）**：在 `chrome/cards.ts` 复用 `COMMITMENT_LINE_RE` 提取 `parseCommitmentRows(markdown)`，在 `memory-hub-panel.ts` 与 `session-views.ts` 中过滤 `cancelled` 并剥离注释/ID 仅展示正文与到期标签。代价：保留客户端与 `cabinet-core` 两份正则同步维护成本。

## 修好定义

1. 「记忆与成果 → 承诺待办与定时提醒」与客厅「进展与成果 → 承诺待办与日程提醒」都不再出现 `<!-- … -->` 元信息、反引号 `cmt-…` ID。
2. 已作废（`[-]`）条目不再显示；已完成（`[x]`）条目标注「已完成」而非混作待办。
3. 模板逐行解析收口到 `chrome/cards.ts` 的 `parseCommitmentRows`（浏览器安全镜像），两处面板共用同一渲染语义。
4. 测试：客户端 spec 用含 open/作废/完成三行的账本，断言无注释、无 ID、无作废行，且完成行带「已完成」。

## 验收证据

- 代码：`chrome/cards.ts` 新增 `parseCommitmentRows`（浏览器安全镜像，`overdueCommitments` 复用它）；`memory-hub-panel.ts` 与 `session-views.ts` 改由结构化行渲染，「记忆与成果」隐藏 `cancelled`、`done` 标注「已完成」并显示到期日；无注释、无反引号 ID。
- 单测：`tests/client/companion-and-provenance.spec.ts` 用 open/作废/完成三行账本断言：正文保留、无 `<!--`、无 `cmt-1`、作废行不出现、完成行在列。
