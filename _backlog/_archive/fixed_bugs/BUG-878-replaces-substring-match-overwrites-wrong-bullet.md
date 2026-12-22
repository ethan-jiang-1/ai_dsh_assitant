---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-878：`applyMemoryBullet` 的 `replaces` 用 `includes` 子串匹配先命中别的 bullet：accept_conflict 覆盖错行、冻结的 existingClaim 还在

> 严重级别：P2（矛盾冻结记录说 `existingClaim = - 预算口径：100 万`，accept 后改的是更早的 `- 2024 年预算口径：100 万`，原冲突行仍在）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s8-memory-boundaries.spec.ts 23/23 绿（修前 13 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 边界探针：构造两行都含 `预算口径：100 万` 的文本，`replaces` 传冻结的 existingClaim（第二行的精确内容），看 `applyMemoryBullet` 覆盖哪一行。

```
node_modules/.bin/tsx runtime/tmp/scratch/round5/leftovers/probe-core-boundaries.ts
```

## 现象与现场证据

```
C2-replaces-wrong-line {"ok":true,"nextText":"- 预算口径：200 万\n- 预算口径：100 万\n- 其他\n","replacedLine":"- 2024 年预算口径：100 万"}
```

输入 `- 2024 年预算口径：100 万\n- 预算口径：100 万\n- 其他\n`，`replaces: '预算口径：100 万'`，新 bullet `- 预算口径：200 万`。

- 源码：`packages/dsh-smart-assistant/src/core/brain/proposals.ts:116-121` 的 `existingLines.findIndex(l => /^\s*[-*•]\s+/u.test(l) && l.toLowerCase().includes(replacesNeedle))` 是子串 `includes`，先命中包含文本的更长行；`existingClaim` 来自 `core/brain/conflicts.ts:207-210` 的冻结记录；`proposals.ts:88-91` docstring 说「matches an existing bullet line」。
- 合同：`docs/contracts/security.md:19`「同名标题或命中 `replaces` 目标的既有口径与新口径不一致时不静默覆盖：…强制冻结进 shared/conflicts.json 交主人在面板对照原条款与 Diff 风险框二选一」；`docs/contracts/data-model.md:11`。

## 根因（读码确认）

`replaces` 是子串匹配，没先做精确行匹配、也没有「多个候选即拒绝」；`findIndex` 取第一个子串命中。

## 复现

1. `currentText = '- 2024 年预算口径：100 万\n- 预算口径：100 万\n- 其他\n'`；冻结冲突 existingClaim 为第二行文本。
2. `applyConflictClaim({currentText, existingClaim:'预算口径：100 万', proposedClaim:'- 预算口径：200 万', fileLabel:'shared/MEMORY.md'})`。
3. 期望覆盖第二行；实际第一行被替换，第二行（冻结的那条）仍留在磁盘。

## 修复方案（候选，未选定）

- 方案 A：先做归一化后的精确匹配（bullet 前缀 + 空白 + 小写），无精确命中且子串候选唯一才回退。代价：旧 fuzzy 调用行为变化。
- 方案 B：多个候选即报错/交主人，不 `findIndex`。代价：部分 accept-conflict 流程需重新裁决。
- 方案 C：入队时把目标行索引/规范化内容存进 conflict 记录并传给 `applyMemoryBullet`。代价：conflicts.json schema/迁移。

## 修好定义

- 值域：两行都含 `预算口径：100 万`，replaces 传第二行精确内容时覆盖第二行（replacedLine = 第二行），第一行保持。`it('BUG-878 值域: replaces 精确命中的行被覆盖')`
- 表示：精确匹配优先；仅当无精确命中且子串候选唯一才回退，多候选不抢先命中。`it('BUG-878 表示: 子串歧义不抢先命中')`
- 时序：accept 冲突后冻结的 existingClaim 行消失、其他行不动。`it('BUG-878 时序: accept 冲突只动 frozen 行')`
- 相反证据：`core/brain/conflicts.ts:187-210` 的 existingClaim 传参；docstring「matches an existing bullet line」。
