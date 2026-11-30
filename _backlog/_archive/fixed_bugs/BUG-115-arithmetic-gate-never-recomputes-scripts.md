---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-115：算术闸只比对自报数字——`verify_deliverable` 从不执行 `script`，`missing-script` 在生产里不可达

> 严重级别：P1（信任级·假绿）｜发现：2026-12-01（00:19–00:24 四张派单盯审 + 读码）｜状态：已修（审查：agent — 读码复核 + 全量 `node checks/test/run.mjs --all` 与 `pnpm verify` ｜ 去向：none）

核验工具的名字、文件头注释和回执措辞都在承诺「数字背后有一次可复算的计算」，实现里那次计算并不存在：`figures` / `totals` 的金额、合计、`script` 全部由被核验席位自己填，宿主只做「`script` 非空 + 自报合计 = 自报明细之和」两项内部自洽检查；交付文档正文里的金额从不解析。于是席位把回执转述成「79 条金额全部可重算」，而这 79 条一条都没被重算过。

## 现象与现场证据

1. **回执被读成「已复算」**：`runtime/harness-home/cabinet/shared/matters.json` 中 `mtr-d1e5e5b8-a`（户外 Party 采购方案）摘要原文：「`verify_deliverable` 校验通过：79 条金额全部可重算，8 个小计与总计对得上，0 个问题。」这句来自 00:23:34 席位 `412fce84` 的那一次工具调用回执，而那次调用只做了自洽比对。
2. **`script` 是自由文本，形态自相矛盾**（同批调用实录）：
   - `"3.5kg x 168"`——散文，**根本不是 JS**；
   - `"360+120+90+200+180+75+72+168+360+360+150"`——裸算式；
   - `"return round(200000 + 200000*0.03 + ...)"`——完整 JS 语句。
   三种形态混着用，说明「script 是什么」这个契约本身没定义，也就无从执行。
3. **回执措辞把自报写成核验**：`verify_deliverable` 成功时渲染 `VERIFIED OK (...): figures=N, citations=M verified, 0 issues.`（`verify-tool.ts:270-271`），`N` 就是调用方自己传进来的条目数。

## 根因（读码确认）

1. [arithmetic-gate.ts:51-59](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L51-L59)：`checkScript` 只做 `trim()` 非空判定（空 → `no-script`）；`scriptExists` 是**可选**回调（[:33](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L33)），只有传入时才走 `missing-script`。
2. [verify-tool.ts:217](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L217)：唯一生产调用点 `checkArithmetic(figList, totList)` **不传 options**，因此 `missing-script` 分支在产品里不可达；[tests/core/verify-gates.spec.ts:60-72](../../../tests/core/verify-gates.spec.ts#L60-L72) 同样不传 options，该分支零覆盖。
3. `figures` / `totals` 在 [verify-tool.ts:108-140](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L108-L140) 是普通的工具入参——即被核验方自报；文档正文（`markdown`）只用于链接、备忘结构、引用三项检查，**金额从不解析、从不与入参比对**，所以「少报一条错数」等于「免检」。
4. 文件头注释承诺的是 `a number without a shipped script or verifiable computation behind it is not evidence`（[arithmetic-gate.ts:1-4](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L1-L4)），与实现不符——注释描述的是一个没接上的设计。

## 复现

1. 写一份带「A 档 25 人总额 7500」的交付文档；
2. 调 `verify_deliverable`，`figures=[{label:'A档25人总额', value:7500, script:'随便是段字'}]`，`totals` 用同值；
3. 实际：`VERIFIED OK … figures=1 … 0 issues`；
4. 把 `value` 改成 `99999`、`totals` 同步改成 `99999` → 仍 `VERIFIED OK`（自洽即可）；
5. 把文档正文里的 7500 改成 1 万、`figures` 不动 → 仍 `VERIFIED OK`（正文不参与校验）；
6. 把 `figures` 整个省掉 → 算术闸直接跳过，仍然 `VERIFIED OK`。

## 修复方案（已选：真复算，不执行任意 JS）

1. `script` 收窄为两种可复算形态，由 `cabinet-core/verify/arithmetic-gate.ts` 判定并**真的求值**：
   - **受限算式**（只允许数字与 `+ - * / ( ) . %`）：用无 `eval` 的纯解析求值器算出结果，与 `value` 比对，不符即 `expression-mismatch`；
   - **随包脚本文件名/相对路径**：必须真实存在（生产由 `verify-tool` 注入 `scriptExists`，使 `missing-script` 可达）；
   - 散文（`3.5kg x 168`）一律 `not-computable` 红，并在文案里点名「这里必须是可求值算式或随包脚本文件名」。
2. **正文与声明对一层**：新增 `crossCheckDeclaredNumbers(markdown, declared)`，声明里的每个数字必须能在文档正文中找到（含千分位变体），找不到即 `declared number not found in document body`。
3. **回执措辞诚实**：真的求过值才写 `recomputed`；未声明图表时明确写「未复算任何数字」，不再出现泛用的 `verified` 结论词。
4. 工具描述同步（模型可见英文），`tests/core/verify-gates.spec.ts` 补负例：散文 script 红、算式不符红、缺脚本文件红、正文缺该数字红、省略 figures 时回执不得说 verified。

## 修好定义（判据，非计划）

- **script 二选一落地**：要么真的执行（受限算式求值 / 指向随包脚本文件且文件存在 + 可执行），要么把参数正名为 `note`，并从工具描述与回执里删掉一切 "verified / computation behind it" 的措辞——不接受「叫 script 但从不跑」。
- **`missing-script` 生产可达**：`script` 形如文件路径时必须校验存在性，且该路径可被审计（落到 `dispatch.steps` 或核验记录）。
- **正文与声明至少对一层**：文档内出现的金额与 `figures` 做一致性校验（或工具明确自述「只校验你自报的数字，不代表文档已核验」），否则不许回 `VERIFIED OK` 这种结论词。
- **回归负例**：一条与文档矛盾的数字必须能造出红；省略 `figures` 时回执不得出现 `verified` 字样。

## 关联

- 兄弟卡：[BUG-116](BUG-116-reader-trusts-seat-written-verification-json.md)——同一根因的另一面（阅读器采信席位自写的核验文件）。
- 同族前科：[BUG-100](BUG-100-verify-deliverable-ignores-broken-relative-links.md)（核验门漏检）、[BUG-109](BUG-109-matter-status-delivery-contract.md)（状态同样只信自报）。
- 修复路径已拍板（用户 2026-12-01 选择保守路线），见 `## 修复方案（已选）`。

## 修复落地（证据）

- `cabinet-core/verify/arithmetic-gate.ts`：`script` 收窄为两种可复算形态并真的校验——受限算式由新增 `evaluateArithmeticExpression()`（纯递归下降解析器，**无 `eval`/`Function`**）求值后与 `value` 比对（不符 `expression-mismatch`）；随包脚本路径由 `scriptExists` 校验存在性，`missing-script` 在生产可达；散文（`3.5kg x 168`）判 `not-computable` 并给出「请写算式或文件名」的可执行文案；`ArithmeticVerdict` 增 `recomputed` 计数。
- `cabinet-core/verify/verification-trust.ts`（新）：`crossCheckDeclaredNumbers()` 把每个声明数字回溯到交付正文（支持 `7500` / `7,500` / `万` 变体，拒绝 `17,500` 内的 `7500`）。
- `host/verify-tool.ts`：注入 `scriptExists`（相对交付目录解析）；声明数字不在正文即记 issue；回执改为 `figures=N (M recomputed from expressions)`，未声明图表时明确 `numbers were NOT recomputed`。
- 证据：`tests/core/verify-gates.spec.ts`（算式通过/不符/散文/缺文件/不可解析五态 + `recomputed`）；`tests/host/cabinet-host-and-roster.spec.ts`（工具级：`recomputed` 回执、`not-computable`、`expression-mismatch`、`missing-script`、正文缺数字红、省略 figures 时回执含 `NOT recomputed`）。
- 回归：`script` 为路径且未注入存在性回调的既有用例行为不变；`figures` 为空时仍不进入算术闸。
