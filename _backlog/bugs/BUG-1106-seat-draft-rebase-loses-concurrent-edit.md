---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M8]
---

# BUG-1106：席位编辑草稿的 rev 重绑只换 revision 不重载字段，保存覆盖另一标签页的修改

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `cabinet-panel.tsx:311-332` 的 `rebindSeatDraftRevision` / revision effect 与 `:545` 的 `expectedRevision` 发送；对照 `docs/contracts/data-model.md` 的 `cabinet.yaml` revision 乐观并发锁。

- 2026-12-27 单可见页 + API 第二写者复核：A 编辑「财务与数据官」职责为 A-stale-draft（未保存）→ 以当前 revision 经 `/api/cabinet.seat` update 把职责改为 B-via-second-tab（200）→ 等 6s 轮询后 A 出现「已载入最新基线」提示、字段仍是 A 旧值 → A 点保存 → state 变 A-stale-draft，B 修改丢失。

## 最早可拦截层
- 层：client happy-dom（或两窗真浏览器）：A 打开某席的编辑草稿（改一个字段，不保存）→ 模拟 store manifest.revision+1（他窗改了 roleSummary）→ A 仍显示旧字段 → 点保存。断言 A 不得把 B 的修改覆盖（要么 reload 新字段/冲突，要么拒绝保存）。

## 现象与现场证据
- `cabinet-panel.tsx:315-326`：`rebindSeatDraftRevision(nextRevision)` 只 `setDraft({ ...cur, baseRevision: nextRevision })`，**没有重读/刷新该席任何字段**，却弹提示「已载入最新基线…请核对草稿后再次保存」。
- `:328-332` 的 revision effect 每次 `manifest.revision` 变化都调用它；`:569-572` 的 409 重试路径同样。
- 保存时 `:545` 发送 `expectedRevision: draft.baseRevision`（已被改成最新）→ host 只比 `expectedRevision === manifest.revision`（通过），整字段覆盖 → 另一标签页的修改丢失。

## 根因（读码确认 / 假设）
`rebindSeatDraftRevision` 只改 `baseRevision`，不重载席位字段；之后保存带着新 revision 通过乐观锁，旧草稿值覆盖另一标签页刚改的字段。

## 复现
1. 标签页 A：我的幕僚 → 某席「更多操作 → 编辑席位」，改「职责简介」但不保存。
2. 标签页 B：同一席改「职责简介」并保存（revision N→N+1）。
3. 标签页 A 的 6s 轮询 / store.refresh 收到新 revision → 提示「已载入最新基线」；A 的草稿字段仍是旧值。
4. A 点保存：`expectedRevision = N+1` → host 接受、B 的职责简介被 A 的旧值覆盖。期望：乐观锁应拒 stale 或先重载字段。

## 修复方案（候选，未选定）
- 方案 A：revision 变化时不自动重绑；保存带旧 revision 让 host 409，然后引导用户「载入最新并重新编辑」。代价：取消 BUG-1033 的自动重试体验。
- 方案 B：保存前先把 disk 最新 seat 字段载入为基线并**真的重载字段**（保留用户改动？需 diff3 合并，复杂）或弹确认。
- 方案 C：只对「自己 save 的 409」重绑，别对其他标签页的 revision 变化做自动接受。
