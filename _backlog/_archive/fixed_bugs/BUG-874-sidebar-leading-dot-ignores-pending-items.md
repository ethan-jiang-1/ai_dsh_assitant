---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-874：侧栏 leading 圆点不认 `pendingItems` / `pendingQuestion`：看板说「等你拍板」，圆点仍是中性

> 严重级别：P2（看板用 `matterView.awaiting`（含 pendingItems/pendingQuestion）判 waiting，侧栏 leading 只用 status/waiting_approval+dispatch alert → 两个表面不一致）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round5-s7-client-attention.spec.ts 15/15 绿（修前 10 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 客户端 attention 对拍探针：构造 `status:'pending_confirm'` + `pendingItems` + `pendingQuestion:true` 的 matter，比较 board bucket 与 sidebar leading 的 class。

```
./node_modules/.bin/vitest run --config runtime/tmp/scratch/round5/client/vitest.scratch.config.ts --reporter=verbose
```

## 现象与现场证据

```
PENDING_ITEMS {"boardBucket":"waiting","boardSubText":"1 项待定","mvAwaiting":true,"lobbyAwaitingTotals":{"matters":1,"items":1},"leadingClass":"matterDot","leadingTitle":"专项跟进 · 待拍板事项 · 待你回答"}
```

- 源码：`sidebar-slots.tsx:47` 的 `waiting = matter.status === 'waiting_approval' || attn.hasAlert` 漏了 `matterView(...).awaiting`（`client/contract/cards.tsx:76` = `status==='waiting_approval' || pendingQuestion===true || pendingItems.length>0`）；board 的 `classifyMatterForBoard`（`board/action-board.tsx:68`）用的是 `mv.awaiting`。
- 合同：`docs/contracts/product.md:7`「只有存在待决项或原生提问时才进左栏『等你拍板』」；`tests/client/matter-attention-parity.spec.ts` 的跨表面 parity 矩阵。

## 根因（读码确认）

侧栏 leading 的 waiting 谓词与看板不是同一份：漏 pendingItems/pendingQuestion 两个条件，而 tooltip 自己已经在说「待你回答」。

## 复现

1. 造 `status:'pending_confirm'`、`pendingItems:[…]`、`pendingQuestion:true` 的 matter。
2. 左栏看板 bucket = 「等你拍板」（waiting）。
3. 该会话的 sidebar leading 圆点只有 `matterDot`，无 `warn` 类。

## 修复方案（候选，未选定）

- 方案 A：sidebar 的 waiting 改用 `matterView(matter, lang).awaiting`（加 dispatch alert）。代价：小、同源。
- 方案 B：抽 `isMatterAwaitingPrincipal(state, matter)` 到 `contract/api.ts`，board、sidebar、header 三处共用（SSOT）。代价：三处改动。

## 修好定义

- 值域：含 pendingItems 的 matter → sidebar leading dot 有 warn class，与 board bucket waiting 同判。`it('BUG-874 值域: pendingItems matter 的 leading dot 为 warn')`
- 表示：`waiting_approval` 控制项仍为 warn；`matterView(...).awaiting || attn.hasAlert` 同源谓词。`it('BUG-874 表示: waiting_approval 状态仍为 warn（控制项）')`
- 时序：挂载后新增 pendingItems → leading dot 变 warn（signal key 含 pendingItems 计数）。`it('BUG-874 时序: 运行后新增 pendingItems → leading dot 变 warn')`
- 相反证据：`tests/client/matter-attention-parity.spec.ts` 的 board/sidebar parity 矩阵。
