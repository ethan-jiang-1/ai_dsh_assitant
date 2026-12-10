---
status: 已修
severity: P2
opened: 2026-12-10
---

# BUG-615：`pnpm e2e` 的 J9 引文高亮旅程间歇性 30s 超时（首跑红、次跑全绿）

> 严重级别：P2（CI 阻塞门的确定性抖动，不改产品行为但会误红）｜发现：2026-12-10（261210 收口过程）｜状态：已修 ｜审查：agent — 探针改动跑 `pnpm check`（632/75 + 17/17）+ `pnpm e2e` 连跑 3/3 全绿 ｜去向：none（缺陷 why 住本卡；probe 属测试基础设施，无持久权衡需另立 Note）

## 现象与现场证据

同一 commit（`1dc5403`，单包合并 + 显性化资产全部落地）连跑两次 `pnpm e2e`：

1. **首跑 FAIL**：`webui-frozen-journeys: FAIL — Error: CDP timeout waiting for "J9 citation source highlighted" after 30000ms`。
   现场 DOM diag 摘要：Reader 已打开**正确的**种子交付包 `q4-budget-audit`（`dsha-source-linked-reader` + `dsha-reader-files` + `dsha-reader-tab-summary`/`-evidence` 均在），证据表已渲染（`偏差率复核 / 4.2%`），但 testids 中**没有** `dsha-reader-src-code`，也没有 `dsha-reader-src-label`。
2. **次跑全绿**：`frozen-cdp-journeys: ALL 12 JOURNEYS GREEN`（含 J9）。

判据：`source-linked-reader.tsx:254-262` 的原文片段面板由 `reader.sourceLines.length > 0` 门控；面板缺失 = 该轮 `sourceLines` 为空（引文源没解析出来），不是渲染竞态。

## 根因（假设，未证实）

**假设 A（最可能）**：种子与 `DeskInboxWatcher` 的 500ms 防抖搬家竞态。
`frozen-journeys-core.ts:371-379` 把 `q4-budget-ledger.csv` 写进 **`deskDir/inbox/`**，而种子 `report.md` 的引文坐标是 `inbox/q4-budget-ledger.csv:L2-L3`（相对 desk 根）。运行态 `DeskInboxWatcher` 会把 `inbox/` 新文件搬进交付包并重绑句柄（`data-model.md` §一）。若 J9 落在「已搬家、但引文仍指向旧相对坐标」或「搬迁中途」的窗口，就可能解析不到源文件 → `sourceLines` 空。

**假设 B**：J9 的 30s 等待本身过紧（首跑时机器更热/更冷）。但现场是「面板根本没挂载」而非「内容未渲染」，B 只能解释部分。

**假设 C（已排除）**：本次单包合并/显性化资产改动引入回归。反证：core 52 文件纯 `git mv` 零内容改动、`DSH_SNAPSHOT=replay` 金样逐字节零 diff、`reader-and-markdown.spec.ts` 与 `verify-deliverable-diagnostics.spec.ts` 全绿，且同 commit 次跑 12/12 绿。

### 根因（已确认，2026-12-10）

**近因已由现场反证固定：J9 点中的元素不是可交互事实。**

- 失败现场保留的 home（`runtime/tmp/cdp/frozen/home-2Yu0s2`）完好：`cabinet/desk/inbox/q4-budget-ledger.csv` 在，`report.md` 引文坐标正确 ⇒ 不是文件丢失或 inbox 搬家竞态（`DeskInboxWatcher` 只检测不搬文件，也不做落盘搬迁）。
- 用现场内容直跑 `parseDeliverableSections`：`report.md` 产出 **1 条带引文** 事实（`citation: inbox/q4-budget-ledger.csv:L2-L3`）；`README.md` 产出 **0 条**。
- 关键反证：`reader-tab.tsx` 的 `loadSource` 无论成功还是失败都会写入 `sourceLines`（失败写一行「未找到引用的原文文件」），而面板由 `sourceLines.length > 0` 门控。失败现场**既无 `dsha-reader-src-code` 也无错误行** ⇒ `loadSource` 从未被调用 ⇒ 点击命中的是**无引文事实**（`source-linked-reader.tsx:152` 带引文渲染 `<button>` 并 `onClick`；`:169` 无引文渲染不可点 `<div>`），而探针用的是裸 `[data-testid^="dsha-reader-fact-"]`，会命中 `<div>` 后空等 30s。
- 未能完全归因的一点（如实留存）：为何该轮首个匹配元素是非交互形态（候选：首屏渲染/内容切换时序）未单独取证；但修复以「只选交互形态」消灭该失败类，不做猜测性结论。

## 修复（2026-12-10 已落地）

`probes/cdp/webui-frozen-journeys.ts` J9：选择器从 `[data-testid^="dsha-reader-fact-"]` 收窄为 `button[data-testid^="dsha-reader-fact-"]`（只有带引文的事实可点击并触发 `cabinet.source` 读取），回退分支同步使用同一选择器；注释记录 BUG-615 原因。夹具若不再产出可点击事实，J9 会显式跳过而不再盲点。

验证：`pnpm e2e` 连跑 3 次 **12/12 全绿**（含 J9）；`pnpm check` 632/75 + 17/17 绿。

## 复现

1. `pnpm e2e`（隔离临时 home，种子如上）；
2. 观察 J9 是否在 30s 内等到 `dsha-reader-src-code` 内含 `cloud_infra,30000,31280,1280`；
3. 首跑/次跑结果不一致即命中。

## 修复方案（候选，未选定）

- **方案 A**：让种子把 CSV 直接写进交付包内（`deliverables/q4-budget-audit/inbox/`）并把引文坐标改成包内相对路径，绕开 inbox 搬家；代价：少了「inbox 收件」这条链路的覆盖。
- **方案 B**：J9 在点击引文前显式等待 inbox 搬迁完成（等 `deliverables/.../inbox/q4-budget-ledger.csv` 存在，或等 watcher 的迁移事件），再断言高亮；代价：多一个显式同步点。
- **方案 C**：`readDeliveredBundle` 对 `inbox/*` 引文增加「交付包内 inbox → desk inbox」双坐标回退；代价：改产品解析语义，需评估是否影响核验可信度。

## 修好定义

<!-- 翻 `修复就绪` 时必填 -->
