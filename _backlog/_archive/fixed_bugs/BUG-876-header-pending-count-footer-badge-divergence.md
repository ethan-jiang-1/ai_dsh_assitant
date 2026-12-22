---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-876：顶栏待确认数与页脚记忆徽章不是同一谓词：只算 optional memory、不算 growth，导致两个表面各自报数

> 严重级别：P2（growth-only：页脚徽章 1 而顶栏「幕僚 · 0 位待命」；optional-memory-only：顶栏「1 项待确认」而页脚无徽章）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round5-s7-client-attention.spec.ts 15/15 绿（修前 10 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 客户端跨表面计数对拍探针：分别只种一条 pending decision growth proposal / 一条 pending optional memory proposal，读 header 文案与 footer memory badge 的 aria/text。

```
./node_modules/.bin/vitest run --config runtime/tmp/scratch/round5/client/vitest.scratch.config.ts --reporter=verbose
```

## 现象与现场证据

```
GROWTH_ONLY {"headerText":"幕僚 · 0 位待命","headerAria":null,"memoryBadgeText":"1","memoryAria":"记忆，1 项待处理"}
OPTIONAL_ONLY {"headerText":"1 项待确认","memoryBadgeText":null}
```

- 源码：`sidebar-slots.tsx:628-635` 的 `pendingProposals = pendingOf(state.memoryProposals).length`（未过滤 `isDecisionProposal`），且 `nonMatterAlerts = pendingConflicts + pendingProposals + waitingCount`（完全不含 growthProposals）；`board/action-board.tsx:951-953` 的 footer `memCount = conflicts + memoryProposals.filter(isDecisionProposal) + growthProposals.filter(isDecisionProposal)`。
- 另：`probes/cdp/geometry-invariants.ts:529` 的 `expectedPending = pendingProposals + openConflicts + pendingGrowthProposals`（无 decision filter）也不一致。
- 合同：`probes/cdp/geometry-invariants.ts:529-535` 的跨面板角标对账断言；`docs/contracts/product.md:7`「左栏为唯一常驻总看板」。

## 根因（读码确认）

header 与 footer 各自写了「待处理」的过滤谓词：一个数全部 memory proposals（含 optional），另一个只数 decision 的 memory+growth；两边没有共享计数。

## 复现

1. state 里只放一条 pending growth proposal（`attention:'decision'`），开 lobby。
2. footer memory 按钮有 badge 1（`记忆，1 项待处理`）；header 说「幕僚 · 0 位待命」。
3. 只放一条 `attention:'optional'` 的 memory proposal：header「1 项待确认」，footer 无 badge。

## 修复方案（候选，未选定）

- 方案 A：在 `contract/api.ts` 导出唯一 `pendingDecisionCount(state)`（decision-only memory+growth+conflicts），header/footer/targetPanelId 共用。代价：header 不再为 optional DREAM 建议打标。
- 方案 B：对齐 walk:dirty 期望：footer 去掉 `isDecisionProposal`，header 计入 growth。代价：footer badge 更吵。
- 方案 C：保留两个概念但两处都显式展示（header 只 decision，optional 只进 Memory）。代价：改 header 文案与 probe 期望。

## 修好定义

- 值域：仅 growth decision proposal → header「待确认」与 footer memory badge 都计 1；仅 optional memory → 两者都不计。`it('BUG-876 值域: 仅 growth decision 时 header 与 footer 都计 1')`
- 表示：header 的 nonMatterAlerts 采用与 footer 相同的 decision-only memory+growth+conflicts 口径。`it('BUG-876 表示: 仅 optional memory 时 header 不写待确认、footer 无徽章')`
- 时序：同一 state 下 header 的「N 项待确认」数字等于 footer 徽章数字。`it('BUG-876 时序: 同 state 下 header 待确认数等于 footer 徽章数')`
- 相反证据：`probes/cdp/geometry-invariants.ts:529` 的角标对账；walker 的 pending 计数同改 decision-only（`probes/cdp/webui-ux-walk.ts`）。
