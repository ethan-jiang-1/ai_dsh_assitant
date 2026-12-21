---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-803：占位符只要带冒号就算「可回填」：`TODO: revisit this later` 通过占位符门禁（仅 warning）

> 严重级别：P2（`checkDecisionMemo` 把带冒号、≥6 字符的 TODO 当作可回填（backfills，非阻塞）；verify_deliverable(check_memo_structure:true) 只报 warning，没有拦下）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

合同定向：`memo-gate.ts:65-66` 的 `BACKFILL_EVIDENCE_RE = /[：:]/u`，`:125-134` 的 classifyPlaceholder 有冒号 + 6 字符即 return backfill。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe6.ts
```

## 现象与现场证据

```
TODO: revisit this later -> placeholders [] backfills [{"line":3,"text":"- TODO: revisit this later","match":"TODO","detail":": revisit this later"}]
placeholders 0 backfills 1
```

- `classifyPlaceholder`：`if (!BACKFILL_EVIDENCE_RE.test(remainder) && !BACKFILL_ACTORS_RE.test(remainder)) return undefined` —— 两者是 OR；冒号单独即放行，`BACKFILL_ACTORS_RE` 非必需。
- 合同（memo-gate.ts:8-9）说「a backfill that says what is missing and who fills it is allowed」。
- 相反证据：`verify-gates.spec.ts:81` 的 backfill 例子带「缺/需财务补/影响」；没有「只有冒号」的反例。

## 根因（读码确认）

- 把「任意冒号」当可操作证据；who 的 actors 正则存在却不是必需。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe6.ts` → placeholders 0 / backfills 1。
2. 同一行写成裸 `TODO` → placeholders 1。
3. verify_deliverable(check_memo_structure:true) 只出 warning → ok。

## 修复方案（候选，未选定）

- 方案 A：要求同时命中 actors 与 evidence 两个正则，并提高长度阈值（代价：合法简短中文回填需调措辞）。
- 方案 B：改成结构化三段（what/who/impact）至少两段（代价：规则更严，需更新提示）。

## 修好定义

- 值域：`TODO: revisit this later` 必须进 `placeholders`（不再算 backfill）；裸 `TODO` 仍为 placeholder；带「缺…需财务补…」的 `待补：…` 仍为 backfill；空 remainder / 少于 6 字仍不是 backfill。见 `it('BUG-803: a colon alone no longer makes a TODO actionable while a what+who backfill still passes')`。
- 表示：半角/全角冒号、中文/英文 actors（缺/需/由/影响/owner/needs…）同判；必须同时命中 what（evidence）与 who（actors）两类证据，冒号单独不再放行。
- 时序：不适用 — 纯函数、无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-117 的 explained backfill（`待补：缺 2025 年工资薪金总额，需财务补`、`待补：缺 …，需财务补，影响 A 档测算`）与 `tests/core/executive-corpus-invariants.spec.ts` 的 `backfills === []` / 无 placeholder 断言必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/memo-gate.ts` 的 `classifyPlaceholder` 把 evidence / actors 的 OR 放行改为 AND：必须同时命中 `BACKFILL_EVIDENCE_RE` 与 `BACKFILL_ACTORS_RE` 才算 backfill，冒号单独不再放行。
- 回归：`tests/core/round4-r4-verify-memo.spec.ts` 的 `it('BUG-803: a colon alone no longer makes a TODO actionable while a what+who backfill still passes')`。修前：`TODO: revisit this later` 落 backfills（placeholders 0）红 → 修后 placeholders 1 / backfills 0 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
