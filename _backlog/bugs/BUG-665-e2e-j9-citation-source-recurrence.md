---
status: 排查中
severity: P2
opened: 2026-12-14
---

# BUG-665：`pnpm e2e` J9 引文源高亮在 BUG-615 选择器修复后仍间歇超时

> 严重级别：P2（仅 CDP 冻结旅程抖动，非产品安全/数据损坏）｜发现：2026-12-14（S6 后置 `pnpm e2e` 与 `pnpm check:ui` 复跑）｜状态：排查中

## 现象与现场证据

- 2026-12-14 晚间把 `pnpm e2e` 与 `pnpm check:ui` 串在同一后台命令里连续复跑时，`probes/cdp/webui-frozen-journeys.ts` 在 J9 抛：
  `webui-frozen-journeys: FAIL — Error: CDP timeout waiting for "J9 citation source highlighted" after 30000ms`。
- 随后单独复跑 `pnpm e2e`：12/12 JOURNEYS GREEN（J9 通过）。因此不是稳定重现。
- 失败现场 DOM 摘要：Reader 已打开正确的 `q4-budget-audit` 交付物，存在 `dsha-source-linked-reader`、`dsha-reader-files`、`dsha-reader-tab-summary`、`dsha-reader-tab-evidence`，可见 `README.md` / `report.md` 文件切换；summary 呈现 `核验结论与事实` 与 `偏差率复核` 等核验信息。探测链认为已执行到 J9 的 `button[data-testid^="dsha-reader-fact-"]` 点击，但 `dsha-reader-src-code` 未出现（或在 30 秒窗口内未满足内容断言）。DOM diag 的 `text`/`testids` 本身有 1200 字符/30 项截断，不能单独据此判定源面板完全不存在。
- 本轮失败后保留的 probeHome 中，`cabinet/desk/inbox/q4-budget-ledger.csv` 仍在，`cabinet/desk/deliverables/q4-budget-audit/report.md` 的引文仍是 `inbox/q4-budget-ledger.csv:L2-L3`；未能据此确认“引文文件已被 DeskInboxWatcher 搬走”的旧假设。
- [BUG-615](../_archive/fixed_bugs/BUG-615-e2e-j9-citation-highlight-flake.md) 已把 J9 选择器从裸 `[data-testid^="dsha-reader-fact-"]` 收窄为 `button[data-testid^="dsha-reader-fact-"]`，理由是旧失败命中了无引文的不可点 `<div>`。本轮仍使用该按钮选择器，所以旧根因不足以解释本轮复发。
- 同一次 `pnpm e2e` 中 J2 先用同一个 Reader 打开同一交付包并成功验证了 `cloud_infra,30000,31280,1280` 原文高亮；J9 是**同一 Reader 标签再次打开同一交付物**后的第二次引文点击。
- 读码观察（[`probes/cdp/webui-frozen-journeys.ts`](../../probes/cdp/webui-frozen-journeys.ts)、[`reader-tab.tsx`](../../packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx)）：
  - `openDeliverableInReader` 以 `preferNewPane: false` 复用已存在的 Reader 标签；再次打开同一交付物会推进 `tab.navigation.revision`。
  - `reader-tab.tsx` 的 `useEffect` 以 `[targetDir, tab.navigation.revision, latest]` 为依赖，修订号变化会重新 `loadDeliverable`；成功回调会清空 `sourceLines` / `activeFactId`，effect cleanup 还会递增 `sourceReqRef`，使更早的 `readSource` 响应被丢弃。
  - J9 在 Reader 外壳出现后立即查找并点击引文事实；若复用的 Reader 标签仍有上一次装载的内容，测试可能在新一轮 `loadDeliverable` 完成之前点击，随后装载成功清空源面板，形成竞态。

## 根因（读码确认 / 假设）

- **已确认**：J9 当前使用 `button[data-testid^="dsha-reader-fact-"]`，旧的“命中无引文 div”根因不适用于本轮；失败现场仍在正确的交付包与 Reader 上。
- **主假设（未确认）**：J9 复用已有 Reader 标签 → `navigation.revision` 变化触发 `loadDeliverable` → 测试在装载完成前点击引文事实 → 装载成功清空 `sourceLines` / `activeFactId` 或使在途 `sourceReqRef` 响应失效，导致源面板/目标内容在 30 秒内未出现。
- **待确认**：失败时 Reader 的 active file、active pane（summary/evidence）、`dsha-reader-src-code` 是否存在及文本、`/api/cabinet.source` 请求与响应、装载完成/点击的时序。当前 DOM diag 的截断信息不足以定论。

## 复现

1. 运行完整 `node probes/cdp/webui-frozen-journeys.ts`（或 `pnpm e2e`），让 J2 先打开 `q4-budget-audit` 的 Reader，再让 J9 返回 Lobby 并从 Memory Hub 重新打开同一交付物。
2. 在复用的 Reader 标签完成新一轮 `loadDeliverable` 之前点击带引文的事实按钮（按钮选择器 `button[data-testid^="dsha-reader-fact-"]`）。
3. 观察是否出现 `dsha-reader-src-code` 或源面板被清空。当前不是稳定 1/1 复现；高负载/串跑时更易出现。

## 修复方案（候选，未选定）

- **方案 A（测试同步，最小改动）**：为 Reader 暴露可等待的装载代次/loading 状态（例如 `data-dsha-reader-load-seq`/`data-dsha-reader-loading`），J9 在点击引文前等待本轮 `loadDeliverable` 真正完成。代价：给生产 UI 增加测试观测属性；只保证测试不再卡在竞态，用户点击仍可能在真实重载时被清掉。
- **方案 B（产品行为）**：Reader 在重新载入同一目标且内容未变时保留已选事实与源片段；或在重载完成后按当前 active fact 重新请求源，而不是无条件清空。代价：涉及“内容是否变化”的判定与同一目标刷新语义，改动更大但能消除真实用户的选择丢失窗口。
- **方案 C（先取证再定论）**：仅在失败时采集 active file、active pane、`dsha-reader-src-code` 文本、相关请求与装载/点击顺序，不要先改断言或用 `delay`/重试刷绿。代价：不立即修复，但能为 A/B 提供根因证据。

下一步优先做 C 取证；不建议以增加固定 `delay`、无条件重试或放宽内容断言的方式处理。
