---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-780：例行页脚徽章的 aria-label 把「上次失败的已启用例行数」念成「N 条已启用」

> 严重级别：P2（读屏用户听到「1 条已启用」这一正常状态，徽章实际在告警「1 条启用中的例行上次执行失败」；视觉徽章也无 title 说明）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round4-r9-*.spec.ts + tests/core/round4-r9-i18n.spec.ts 13/13 绿（修前 11 红） ｜ 去向：none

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

## 修好定义

- 值域：`routinesCount = enabled && lastStatus === 'error'` 的条数；badge>0 时 aria 后缀「，N 条例行上次失败」（en `, N routine(s) failed`），badge=0 无后缀；title 与 aria 同源。`it()`：`BUG-780 the routines badge aria-label reports the failed-enabled count, not "enabled"`。
- 表示：中文读「上次失败」而非「已启用」；en 对应 `routine(s) failed`；title 不再只有「例行事务」而带上计数说明。
- 时序：随 state 重算；`lastStatus` 从 error 变 ok 后徽章消失（既有行为）。`it()`：同上（断言 badge 文本 `1` 与 aria/title）。
- 相反证据：`tests/client/slot-runtime-integration.spec.ts` 的 aria 含「例行事务」断言（built 产物面，本批未跑 build，未验证；其断言只查前缀「例行事务」）、`tests/client/action-board-and-native-ux.spec.ts` 的 footer 用例、`tests/client/chinese-locale-purity.spec.ts` 继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/client/board/action-board.tsx` — routines 的 countLabel 改为「，N 条例行上次失败」/`, N routine(s) failed`；footer 按钮 `title` 改为 `${aria}${countLabel}`（其余两个按钮同样受益）。
- 回归：`tests/client/round4-r9-memory-footer.spec.ts` 的 `BUG-780 ...`。修前红：`expected '例行事务，1 条已启用' to contain '上次失败'`；修后绿。
- 相邻：`action-board-and-native-ux`、`chinese-locale-purity` 等 12 文件 108 tests 绿。
