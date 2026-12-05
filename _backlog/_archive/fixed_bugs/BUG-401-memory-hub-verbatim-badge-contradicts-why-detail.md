---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-401：「记忆与成果」对无逐字原话的记忆误贴绿色「你的原话」标签，与「为什么记这个」展开文案直接自相矛盾

> 严重级别：P1（误导管理者将 AI 综合判断错当成自己的逐字原话，直接违背 `product.md` 记忆来源「原话 / 引申」可核查契约）｜发现：2026-12-05（实时 Chrome CDP 复现 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在实机 dev 实例（`http://127.0.0.1:65476`）打开「记忆与成果 → 我的画像与偏好」，第 5 条记忆（「研发团队定位：研发是公司核心生力军…」）的来源徽章显示为绿色高置信标签 **`你的原话`**（英文模式显示 **`Your verbatim words`**）。
- 点击该条右侧 **`为什么记这个`**（`Why this?`）后，下方紧接着展开的溯源详情却写着：**`没有逐字原话：这条是主理人的综合判断。`**（英文模式：**`No verbatim quote: this line is assistant synthesis.`**）——上下两行完全自相矛盾。
- 现场取证：`runtime/tmp/scratch/ux-audit/p3-09-memory-why.png`（中文）与 `runtime/tmp/scratch/ux-audit/p3-10-english-memory-hub.png`（英文），及 `runtime/tmp/scratch/ux-audit/report-phase3.json` 第 140 行。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 16–19 行与第 105–124 行：
  - 第 17 行将 `origin === 'user-explicit'` 一律映射为 `['你的原话', 'Your verbatim words']`，第 113 行只要 `proposal.origin === 'user-explicit'` 就贴绿色 `success` 标签，完全没有检查 `proposal.sourceQuote` 是否存在。
  - 而第 123 行展开「为什么记这个」时却以 `proposal.sourceQuote !== undefined` 判断是否展示逐字原话，否则渲染 `'没有逐字原话：这条是主理人的综合判断。'`。
- 当一条由 `remember_preference` 或用户显式确认写入的记录缺失 `sourceQuote` 时，徽章层宣称「你的原话」、详情层宣称「没有逐字原话：主理人综合判断」，破坏了 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 中「长期记忆的来源（原话 / 引申）可查」的信任语义。

## 复现
1. 启动 `pnpm start` 打开 Web UI，进入左下角「记忆」（`记忆与成果`）。
2. 在「我的画像与偏好」中找到一条 `origin: 'user-explicit'` 但无 `sourceQuote` 的记忆条目（如实机中的「研发团队定位」，观察其绿色徽章为「你的原话」）。
3. 点击该条目的「为什么记这个」按钮。
4. 观察展开行显示「没有逐字原话：这条是主理人的综合判断。」，与上方绿色「你的原话」标签直接冲突。

## 修复方案（候选，未选定）
- 方案 A（徽章与详情统一按 `origin` + `sourceQuote` 分三态呈现）：当 `origin === 'user-explicit'` 且有非空 `sourceQuote` 时标「你的原话」（绿色）；当 `origin === 'user-explicit'` 但无 `sourceQuote` 时标「你确认记入（无逐字原话）」（中性/琥珀色），且详情行改为「由你确认记入（未附逐字原话引文）」；其余标「主理人引申 / 后台归纳」。代价：纯前端文案与状态对齐，零数据迁移。
- 方案 B（宿主写 `remember_preference` / `pin-memory` 时补齐或区分 `origin` 字段）：在宿主生成 `MemoryProposalRecord` 时，无逐字引文不打 `user-explicit` 逐字标记而用 `user-confirmed-summary`，前端按枚举渲染。代价：需同时兼容历史 `memory-proposals.json` 中已落盘的旧记录，仍需方案 A 的前端兜底逻辑。

## 修好定义

- MemoryHubPanel 对 user-explicit 按 sourceQuote 非空区分「你的原话」(success) 与「你确认记入（无逐字原话）」(neutral)，与「为什么记这个」展开文案完全一致。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 3 · Wave 3）
- 关联验证套件：[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
