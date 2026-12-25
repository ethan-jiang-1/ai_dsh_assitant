---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M8]
---

# BUG-1070：`mistake:classes` 对水位线后 `classes: []` 的空声明不报问题（账本审计假绿）

> 严重级别：P2（`auditRegistry` 只在 `cardClasses(...) === undefined` 时报缺 `classes:`；`classes: []` 返回 `[]`（present but empty），既不报问题也不计数。`backlog:close-bug` 会拦，但账本审计的承诺是「每张 >1013 的卡都声明了类别」）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
临时目录放一份真 `_backlog/ledgers/mistake-classes.md` + `_backlog/bugs/BUG-1014-empty.md`（`classes: []`），调 `auditRegistry(tmp, {recount:false})` → `problems: []`、`counts: {}`。

## 现象与现场证据
```
$ node --import tsx/esm -e "import('./tools/maintenance/mistake-classes.ts').then(m=>{ const r=m.auditRegistry('runtime/tmp/scratch/round8/r8-gate-meta/ws-classes',{recount:false}); console.log('problems', JSON.stringify(r.problems)); console.log('counts', JSON.stringify(Object.fromEntries(r.counts))); })"
problems []
counts {}
```
（fixture：`_backlog/bugs/BUG-1014-empty.md` frontmatter `classes: []`；`_backlog/ledgers/mistake-classes.md` 是真实账本的拷贝。对照：`classes` 字段整个缺失时 `auditRegistry` 会报；`closeBugMarkdown` 对 `classes: []` 会抛。）

## 根因（读码确认）
`tools/maintenance/mistake-classes.ts:122-134` 的 `if (declared === undefined) { if (id > REGISTRY_WATERMARK) problems.push(...); continue }`；`[]` 不是 undefined，进不了这个分支，`for (const id of declared)` 空转。`tools/maintenance/bug-card.ts:26-33` 的 `cardClasses` 明确把「present but empty」和「absent」分开，但 audit 没有消费这个区别。

## 复现
跑上面的命令。或在真实仓库新建 `_backlog/bugs/BUG-1014-empty.md` 写 `classes: []` 后 `node tools/maintenance/mistake-classes.ts` → 仍输出 `registry consistent`、exit 0。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`auditRegistry` 里对 `id > REGISTRY_WATERMARK` 且 `declared.length === 0` 也 `problems.push(...)`（与缺失同文案）。代价：2 行 + 1 个负例。
- 方案 B：在 `auditRegistry` 里对所有卡把 `classes: []` 视为 `undefined` 处理。代价：同 A，但要保证不改变旧卡的「无 classes」豁免。
- 方案 C：把 `cardClasses` 的 `[]` 返回值改成 `undefined`（一个空列表就是没声明）。代价：会改变 `closeBugMarkdown` 的判定（仍是 throw，语义相同），但会动共享 parser 的合同。

## 修好定义
- 值域：水位线后 `classes: []` 报 problem；`classes` 缺失仍报原 problem；有效 `classes: [M1]` 通过。`tests/checks/mistake-classes-audit.test.ts` 的两条用例覆盖。
- 表示：`cardClasses` 返回 `[]` 与 `undefined` 区分；`auditRegistry` 对 `declared.length === 0` 按空声明报错。
- 时序：不适用（账本审计）。
- 相反证据：`closeBugMarkdown` 早已对 `classes: []` 抛错，audit 没同步；新测试锁住。
- 升维：账本审计与 close-bug 共用 parser，但 audit 漏了空数组分支；补上即同层。
- L1重构：`auditRegistry` 统一处理 `undefined` 与 `[]` 两种未声明，报同一类 problem。
