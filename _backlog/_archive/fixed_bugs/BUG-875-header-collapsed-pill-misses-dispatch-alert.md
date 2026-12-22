---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-875：主页顶栏折叠后的「等你拍板」胶囊只数 `matterView.awaiting`：interrupted 派单的 matter 不进计数（BUG-778 邻格）

> 严重级别：P2（看板说 waiting、`awaitingTotals` 却是 0，lobby header 的 `dsha-header-collapsed-alert` 胶囊不出现）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round5-s7-client-attention.spec.ts 15/15 绿（修前 10 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 客户端 attention 对拍探针：造一个没有 pendingItems、只有一条 `interrupted` dispatch 的 matter，比较 board bucket、`lobbyAwaitingTotals` 与 collapsed pill。

```
./node_modules/.bin/vitest run --config runtime/tmp/scratch/round5/client/vitest.scratch.config.ts --reporter=verbose
```

## 现象与现场证据

```
DISPATCH_ALERT {"boardBucket":"waiting","boardSubText":"待你确认","awaitingTotals":{"matters":0,"items":0},"collapsedPillText":null}
```

- 源码：`sidebar-slots.tsx:633-635` `awaitingTotals = lobbyAwaitingTotals(state.matters)` / `topWaitingMatter = …find(m => matterView(m, lang).awaiting)`；`contract/cards.tsx:172-182` 的 `lobbyAwaitingTotals` 也只算 `matterView(...).awaiting`；board 的 `classifyMatterForBoard`（`action-board.tsx:68-78`）在 BUG-778 后额外把 alert dispatch 当 waiting。
- 合同：`docs/contracts/product.md:7`「左栏为唯一常驻总看板，主页顶栏仅在左栏折叠时补显待拍板胶囊」；`tests/client/matter-attention-parity.spec.ts` 的 dispatch 状态 parity 矩阵。

## 根因（读码确认）

BUG-778 只把 alert dispatch 加进 board bucket；header 的计数/候选 matter 用的还是旧的 `matterView.awaiting` 谓词。

## 复现

1. 造无 pendingItems、有一条 `activeDispatches` `status:'interrupted'` 的 matter。
2. 左栏看板显示它在「等你拍板」（subText 待你确认）。
3. 在 lobby 顶栏：`awaitingTotals` 为 0，无 awaiting 胶囊。

## 修复方案（候选，未选定）

- 方案 A：给 `lobbyAwaitingTotals` / `topWaitingMatter` 喂的 waiting 谓词 OR 上 `getMatterDispatchAttention(state, m).hasAlert`。代价：小。
- 方案 B：导出共享 `matterWaitingBucket(state, matter, lang)`（或复用 `classifyMatterForBoard` 的共享版本），board 与 pill 同源。代价：跨模块抽函数。

## 修好定义

- 值域：interrupted dispatch 的 matter（无 pendingItems）→ 折叠胶囊 `dsha-header-collapsed-alert` 出现且计数含它。`it('BUG-875 值域: interrupted dispatch matter 出现在折叠胶囊计数')`
- 表示：无 alert 控制项不出现胶囊；dispatch alert 与 matterView.awaiting 合并成同一 awaiting 集合。`it('BUG-875 表示: 无 alert 的控制项不出现折叠胶囊')`
- 时序：挂载后 dispatch 变 interrupted → 胶囊出现。`it('BUG-875 时序: 挂载后 dispatch 变 interrupted → 胶囊出现')`
- 相反证据：`docs/contracts/product.md:7`「左栏为唯一常驻总看板…顶栏仅在左栏折叠时补显待拍板胶囊」；BUG-778 board bucket 先例。
