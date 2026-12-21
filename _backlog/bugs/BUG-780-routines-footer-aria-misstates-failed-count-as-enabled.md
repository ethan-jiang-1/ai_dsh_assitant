---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-780：例行页脚徽章的 aria-label 把「上次失败的已启用例行数」念成「N 条已启用」

> 严重级别：P2（读屏用户听到「1 条已启用」这一正常状态，徽章实际在告警「1 条启用中的例行上次执行失败」；视觉徽章也无 title 说明）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向 + happy-dom：state.routines=[{enabled:true,lastStatus:'error'}] 渲染 footer，读 `dsha-footer-routines` 的 aria-label。

```
pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/memsearch.spec.tsx
```

## 现象与现场证据

```
ROUTINES_ARIA "例行事务，1 条已启用" badge= 1
```

- `action-board.tsx:952`：`const routinesCount = (state.routines ?? []).filter(r => r.enabled && r.lastStatus === 'error').length`（数的是「启用的例行里上次失败的条数」）。
- `action-board.tsx:984`：`tr('，${it.badge} 条已启用', ', ${it.badge} enabled', lang)`。
- 同段 footer 的 memory/team 标签分别是「项待处理 / 项待确认」，只有 routines 对不上；按钮 `title` 只有「例行事务」。
- 把 lastStatus 改成 'ok' 徽章即消失，说明数字不是「已启用」条数。

## 根因（读码确认）

- `routinesCount` 语义已改成「上次失败的已启用数」，`countLabel` 文案沿用旧的「已启用」措辞。

## 复现

1. state.routines 放一条 `{enabled:true, lastStatus:'error', ...}`，渲染 `createFooterUtilities`。
2. 读 `dsha-footer-routines` 的 aria-label → 「例行事务，1 条已启用」。
3. 把 lastStatus 改成 'ok' → 徽章消失。

## 修复方案（候选，未选定）

- 方案 A：文案改「，N 条例行上次失败」/「, N routine(s) failed」并给按钮加 title（代价：小）。
- 方案 B：徽章改数已启用条数（`r.enabled`），另设错误角标（代价：改变徽章含义，需产品确认）。
- 方案 C：去掉 routines 的 aria 后缀数字（代价：最小但读屏丢失告警）。
