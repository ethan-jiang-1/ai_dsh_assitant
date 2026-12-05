---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-423：「进展与成果」伴随视图破坏会话与密级隔离（向专事/1v1 专席/临时会话泄漏全局机密交付与收件箱）且承诺待办永不随刷新更新

> 严重级别：P1（直接违背页面自述「仅展示本事项…互不干扰」与隔离契约：打开任意 1v1 专席、临时会话或分话题的「进展与成果」会全盘露出全局机密财务交付、全部委派与主理人待办；且承诺修改后点「刷新」永远陈旧）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- **跨会话与跨密级信息泄漏**：
  1. 在**事项 B** 中切到「进展与成果」，页面明明写着「仅展示本事项的幕僚进展与成果，与其他事项互不干扰」，下方却把全局「桌台收件箱待拆解」和全部幕僚日程/承诺倾倒进来。
  2. 在 **1v1 专席对话**（例如仅具备 `internal` 密级的「调研与情报官」）或**临时会话**（工作台之外，`TA 记得的` 明确声称「不读取也不写入你的长期记忆」）切到「进展与成果」，视图把**所有事项的委派记录、全部正式交付文档（含机密级财务报告）、全局收件箱与全部主理人承诺日程**原封不动展示出来。
  3. 在 **`primary-topic` 分话题**切到「进展与成果」，同样倾倒所有无关事项的 `allDispatches` 与 `state.deliverables`。
- **承诺列表永久陈旧 + 客厅交付物传错标题**：
  - 在「记忆与成果」延期/改口径/作废一条承诺后，回到对话页「进展与成果」点击「刷新」按钮（`session-views.ts:127`），承诺列表完全不更新，必须切去别的会话再切回来才会重新拉取 `shared/commitments.md`。
  - 第 120 行从客厅事项板点交付卡时，把事项标题 `m.title` 传给了阅读器覆盖真正的交付文档标题 `item.title`。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 84–90 行仅判断了 `currentMatter !== undefined`，把主理人客厅、分话题、1v1 专席与临时会话全部一刀切当作「全局客厅」渲染 `allDispatches`、`state.deliverables`、`state.inboxArrivals`、`flattenSchedules(state)` 与 `commitments`。
- 同文件第 82 行：`store.readFile('shared/commitments.md')` 仅挂在 `[sessionId]` 依赖的 `useEffect` 里，第 127 行的「刷新」按钮只调了 `store.refresh(true)`，从未重读 `commitments.md`。
- 同文件第 120 行：`onOpen: () => openDeliverable(dir, m.title)` 丢弃了 `deliverableOrFallback(state, dir).title` 与 `authorLabel`。

## 复现
1. 准备 1 条收件箱文件、1 份机密级财务交付文档与 1 条承诺待办。
2. 通过「我的幕僚 → 调研与情报官 → 1v1 直连」（或任意事项 / 分话题 / 临时对话），切到会话顶部 `进展与成果` 标签页。
3. 观察：专席与临时对话内直接展出了全局所有委派、机密交付文档、收件箱与全部承诺待办；事项内同样混入了全局收件箱与全局承诺。
4. 在「记忆与成果」修改一条承诺后回到 `进展与成果` 点 `刷新`，承诺文案保持旧值不刷新。

## 修复方案（候选，未选定）
- 方案 A（按五类会话角色精准分域 + 刷新同步重读承诺）：在 `CabinetProgressView` 中明确区分 `lobby` / `matter` / `primary-topic` / `specialist-1v1` / `ephemeral`：临时会话展示与 `TA 记得的` 对齐的静默隔离卡；1v1 专席仅滤出 `d.toSeatId === seat.id`、`item.authorSeatId === seat.id` 与该席位日程；事项与分话题严格按 `matterId`/`fromSessionId` 过滤并隐藏全局收件箱与全局承诺；`刷新` 同步重拉 `commitments.md`；第 120 行改传 `item.title` 与 `item.authorLabel`。代价：纯前端改动，与 `ambient-dock.ts` / `CabinetMemoryView` 心智模型彻底一致。
- 方案 B（将解析后的承诺清单并入 `/api/cabinet.state` + 方案 A 角色过滤）：消除单独读 `shared/commitments.md` 造成的刷新脱节，并统一按角色过滤。代价：`cabinet.state` 响应略增 ~1–2 KB，一劳永逸消除多处承诺陈旧问题。

## 修好定义

- CabinetProgressView 对大厅主线 / 分话题 / 专事 / 1v1 专席 / 临时自由对话严格隔离 dispatches/deliverables/inbox/commitments，会话切换及手动刷新重读承诺文件，并在专事卡片正确传递真实交付标题。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 3 · Wave 3）
- 关联验证套件：[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
