---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-765：水位仍会在「无效 JSON / 降级」巩固后推进：垃圾 JSON 只换一次 LLM 调用，后续 archive 不再重试（BUG-731 残留）

> 严重级别：P2（BUG-731 把 `lastReflectedCount` 挪到 persist 之后，但 `applied.validJson === false` 的解析失败也算 persist 成功 → 水位照样推进，坏输出被当成功）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

合同定向探索：让 consolidation 的模型输出垃圾 JSON，记录 prepareCall 次数；再 unarchive+archive 触发一次显式巩固，看是否重试。探针：`runtime/tmp/scratch/round3/neighbor-audit/probe6-invalid-json-watermark.ts`。

## 现象与现场证据

- 实跑 probe6：
  ```
  prepareCall count after garbage-JSON archive consolidation: 1
  prepareCall count after unarchive+archive (would retry if watermark not advanced): 1
  ```
- 读码 `host/brain-hooks.ts:916`：`await persistWork; lastReflectedCount.set(sid, seq)`，没有看 `applied.validJson` / `applied.degraded`。
- `core/brain/consolidate.ts:134-159` 的解析失败早退会返回 `validJson:false` 的 applied（并写 pendingDrafts 等），但调用方照样认为成功。

## 根因（读码确认）

- BUG-731 的修好定义说「至少拿到有效 JSON 后再推进水位」；现在的实现只把「persist 完成」当成功，模型输出不是合法 JSON 时水位也推进 → 该轮坏结果不会被下一轮自动重试。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round3/neighbor-audit/probe6-invalid-json-watermark.ts`
2. 看两次计数都是 1（第二次 unarchive+archive 未触发新调用）。

## 修复方案（候选，未选定）

- 方案 A：`if (applied.validJson) lastReflectedCount.set(sid, seq)`（降级时不推进）（代价：小）。
- 方案 B：推进但记录 `degradedSeq` 并允许一次自动重试（代价：要多一个状态）。
- 方案 C：把「解析失败」当作失败走 catch 路径，不进水位（代价：要统一错误语义）。

## 修好定义

- 值域：模型输出无效 JSON → `applied.validJson === false` → 不推进 `lastReflectedCount`；合法 JSON → 照旧推进；无 transcript/LLM 缺省等早退不受影响。`tests/host/round3-r5-archive-neighbors.spec.ts` 的 `it('BUG-765 an invalid-JSON consolidation does not advance the watermark, so a later archive retries')`。
- 表示：水位只在 `applied.validJson === true` 后 set。
- 时序：garbage JSON 首次 1 次 LLM 调用 → unarchive+archive → 第 2 次调用（重试）；有效 JSON 不重复。
- 相反证据：`tests/host/round2-r1-archive-ownership.spec.ts` 的 BUG-731 测试（失败不推进 + idle retry）7/7 仍绿。

## 修复落地（2026-12-21）

- 变更：`host/brain-hooks.ts` 的 `lastReflectedCount.set(sid, seq)` 加 `if (applied.validJson)` 条件。
- 回归：`tests/host/round3-r5-archive-neighbors.spec.ts` 的 BUG-765 it（修前红 → 修后绿）。
