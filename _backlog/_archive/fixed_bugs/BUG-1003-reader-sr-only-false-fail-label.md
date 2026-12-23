---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-1003：`source-linked-reader.tsx` 向无障碍树把所有 `seat-declared` 与中性行朗读为「失败 / Fail」

> 严重级别：P1（RE-51 Ch.03 双投影失实：视觉为中性/警告（未复算），无障碍树却断言为「失败」）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Reader）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
核验可信度投影审计（`packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:231-238`）。

## 现象与现场证据
- 236 行：`{rowOk ? t('通过', 'Pass') : t('失败', 'Fail')}`，其中 `const rowOk = isHostVerified && row.ok === true`。
- 所有 `seat-declared` 行（未经宿主复算而非失败）及中性数字/合计行（`row.ok === undefined`）全部被输出为 `「失败」 / 「Fail」`。

## 根因（读码确认）
用二元 `Pass`/`Fail` 三目运算投影三态核验模型（已复核通过 / 未复算或中性 / 明确失败）。

## 复现
1. 打开任一 `verificationTrust: 'seat-declared'` 或含 `ok: undefined` 行的交付物。
2. 检查无障碍树/读屏输出，每行均报 `Fail` / `失败`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：按三态输出 `rowOk ? Pass : row.ok === false ? Fail : (isHostVerified ? Info/Unchecked : Seat-declared / 未复算)`。（代价：极小改动，与视觉严格一致。）
- 方案 B：当 `!isHostVerified` 且 `row.ok === undefined` 时省略 sr-only 结论词（表头已标明可信度）。（代价：最简洁。）

## 修好定义
- 值域：`source-linked-reader.tsx` 对 `verificationTrust: "host-recomputed"` 精确映射 `ok: undefined → 未判定`、`ok: true → 通过`、`ok: false → 失败`，不再把 `seat-declared` 与中性行朗读为「失败」（`tests/client/ui-risk-and-concurrency-invariants.spec.ts` BUG-1003）。
- 表示：无障碍 `sr-only` 标签与视觉语义一一对应。
- 时序：不适用（纯渲染映射）。
- 相反证据：真正 `ok: false` 仍朗读为失败。
