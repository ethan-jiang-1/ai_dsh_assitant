---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-166：`checkCitations` 静默放行指向目录的引用，且 `citationsFromRecord` 仅认英文 `## Evidence` 致中文交付引用门空转

> 严重级别：P2（引用核验门禁假阳性空转与漏检目录伪引用）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：修复落地｜审查：agent — tests/core/bug-166-citations-evidence.spec.ts 修前 4 红 / 修后 5 绿，typecheck 通过｜去向：none
> 可关闭：是

BUG-117 已将决策备忘门升级为中文优先双语标题，但引用核验门 `citations.ts` 仍只认英文 `## Evidence`（不含编号与冒号），导致中文交付物中的 `## 依据` / `## 证据` 章节在 `verify_deliverable` 下 100% 跳过引用校验并报告 `citations=0 verified, 0 issues`；同时 `checkCitations` 忽略了 `SafeBoundaryFs` 对目录返回的 `unreadable` 结果，直接放行指向目录的伪引用。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`（第 5 节）实测输出：

1. `checkCitations(bundleDir, [{ target: 'subdir', claim: 'citing a directory' }, ...])` 对存在的目录 `'subdir'` **未报任何错误**（`problems` 中不含 `subdir`）。
2. `citationsFromRecord('## 依据\n- `01-overview.md` — 概览\n')` 返回 **`[]`**（英文 `## Evidence` 返回 `[{ target: '01-overview.md', claim: 'overview' }]`）。

## 根因（读码确认）

1. [citations.ts:121-136](../../packages/cabinet-core/src/verify/citations.ts#L121-L136)：`fs.readText(branded.value)` 遇到目录时返回 `{ kind: 'unreadable', reason: 'subdir is not a regular file' }`（[fs.ts:63](../../packages/cabinet-core/src/safety/fs.ts#L63)），但 `checkCitations` 仅判断 `absent` 与 `escaped`，漏掉 `unreadable` / `corrupt` 导致静默放行。
2. [citations.ts:144](../../packages/cabinet-core/src/verify/citations.ts#L144)：`lines.findIndex(line => /^#{1,3}\s+Evidence\s*$/iu.test(line))` 仅匹配英文 `Evidence`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`。
2. 观察第 5 节：`subdir` 目录引用未出现在 `problems` 中，`citationsFromRecord ZH` 返回 `[]`。

## 修复方案（选定：方案 A，已落地）

- **目录侧**：`checkCitations` 对 `read.kind !== 'ok'`（`unreadable` 目录/设备/无读权限，以及 `corrupt`）一律记入 problem，新增独立状态 `unreadable-local-file`，与「真的不存在」的 `missing-local-file` 区分开；`escaped`（符号链接）仍是 `outside-workspace`。
- **标题侧**：标题先归一化（去 `#`、去 `1.` / `一、` 编号、去收尾冒号、去 `*`/`_`/反引号/空白包裹），再按 `&` / `、` / `/` / `和` / `与` / `及` 拆复合标题（`事实与依据`、`证据与附录`）后逐段匹配：中文别名 `依据` / `证据` / `引用` / `参考` 前缀匹配，英文 `Evidence` 精确匹配（`## Evidence-based approach` 仍按正文处理）——口径与 `memo-gate.ts` 的中文优先双语标题一致。
- **顺手补一个门禁缺口**：改为读取**所有**证据小节（每个小节仍在下一个 1–3 级标题处截止），否则多写一个 `## 证据` 就能把不受检的引用藏进第二个小节。

方案 B（只修目录放行）未选：中文交付的引用门会继续空转，等于本卡只修一半。

## 修好定义

1. 指向工作区内**已存在目录**的引用必须被拒，状态是语义明确的 `unreadable-local-file`；`subdir` 与 `empty/`（空目录带尾斜杠）两种写法都不再放行。
2. 目录与不存在路径可区分：目录 → `unreadable-local-file`，不存在 → `missing-local-file`；目录里的真实文件（`sources/q3.csv`）照旧通过。
3. 中文证据标题与英文同等生效：`## 证据`、`## 依据`、`## 引用`、`## 参考来源`、`## 事实与依据` 都能取出条目，并兼容编号/冒号（`### 2. 证据：`）与加粗（`## **证据**`）。
4. 反向不过度匹配：`## 事实`、`## 结论`、`## 未决问题`、`## 风险提示`、`## 建议` 等普通小节不被当成证据列表，无标题的裸列表也不算。
5. 同一文档的多个证据小节都被读取，各自在下一个 1–3 级标题处截止；英文 `## Evidence` 的既有行为不变。
6. 新增 `tests/core/bug-166-citations-evidence.spec.ts`，含对抗例：中文交付 README 在 `## 事实与依据` / `## 引用` 下引用目录 → 修前 `citationsFromRecord` 返回 `[]`（门禁空转），修后必须产出两条 `unreadable-local-file`；这组断言在修前实现上实测为红。

## 验收证据

- 代码：`packages/cabinet-core/src/verify/citations.ts` —— `CitationProblem.reason` 新增 `unreadable-local-file`；`checkCitations` 对 `read.kind !== 'ok'` 一律记问题（不再落空）；`citationsFromRecord` 新增 `headingTitle` / `isEvidenceHeading` 与多证据小节扫描。消费方 `verify-tool.ts` 只是把 `p.reason` 拼进 issue 文本，故无需改动，报错形如 `citation "subdir" invalid (unreadable-local-file)`。
- 修前（`git show HEAD:` 取回旧实现 + 新 spec 同跑）：`node checks/test/run.mjs --lane spec tests/core/bug-165-calc-csv-rfc4180.spec.ts tests/core/bug-166-citations-evidence.spec.ts` → `Tests 11 failed | 3 passed (14)`；本卡 4 条用例全红（目录放行、中文对抗例、中文标题矩阵、多小节读取）。
- 修后：同命令 → `14 passed (14)`；本卡 `✓ tests/core/bug-166-citations-evidence.spec.ts (5 tests)`。
- 邻居回归：`node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts tests/core/verify-gates.spec.ts tests/core/brain-and-verify.spec.ts tests/core/verify-reader.spec.ts tests/core/bug-109-114-contracts.spec.ts` → 全绿（本切片实测 `44 passed (44)`；随后并发落地的 BUG-168 用例使其增至 `47 passed (47)`，同轮复跑仍全绿；含 `## Evidence` 旧用例、`:L1-L2` / `#section=` 定位器与符号链接逃逸用例）。
- `pnpm --filter cabinet-core run typecheck` → 通过；`pnpm typecheck` → 通过。
- 残余风险：前缀匹配（`参考` → `参考资料`、`引用` → `引用规范`）可能把「引用规范」这类体裁小节当成证据列表，从而把其中的说明性 bullet 判成不存在的文件——这是「宁可误报也不空转」的刻意取舍，真踩到只需改标题或把说明移出该节；`unreadable-local-file` 也覆盖无读权限的文件（`readText` 对两者同为 `unreadable`），未再细分。
