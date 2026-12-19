---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-682：verify_deliverable 对未执行脚本路径（recomputed === 0）仍签发 host-recomputed 绿标回执

> 严重级别：P0（0 字节假脚本即可伪造永久宿主复算绿标）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S4 回归 4+1 绿 · verify/document 相关 5 suite 41/41 + routes 22/22 绿 · typecheck 5/5 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本调用 `checkArithmetic` 传入仅含未执行脚本路径 `calc.py` 的 figure，实跑返回 `recomputed: 0, problems: []`，并对照 `verify-tool.ts` 的签发条件确认可拿 `host-recomputed` 绿标。

## 现象与现场证据
- 读码检查 [verify-tool.ts](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L132-L160) 与 [verify-tool.ts](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L836-L848)，以及 [deliverable-routes.ts](../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts#L58-L112)。
- 实跑 PoC（`P12_arith_script`）：`checkArithmetic([{ label: "Total", value: 999999, script: "calc.py" }], [], { scriptExists: () => true })` 返回 `{ kind: "ok", value: { figures: 1, recomputed: 0, problems: [] } }`；而 `verify-tool.ts:836-848` 仅检查 `issues.length === 0 && (figList.length > 0 || totList.length > 0)`，未要求 `recomputedFigures > 0`，直接调用 `recordHostVerificationReceipt(...)` 落盘。

## 根因（读码确认）
- 宿主回执签发条件与「真正由宿主确定性复算过（`recomputedFigures > 0` 且覆盖全部声明项）」脱节。

## 复现
1. 在交付物目录创建空文件 `calc.py` 与含数字 `999999` 的 `README.md`。
2. 调用 `verify_deliverable({ file_path, figures: [{ label: "Total", value: 999999, script: "calc.py" }] })`。
3. 观察返回 `ok: true` 并签发宿主回执，前端渲染 `host-recomputed` 绿标。

## 修复方案（候选，未选定）
- 方案 A：仅当 `recomputedFigures > 0 && recomputedFigures === totalDeclaredItems` 时才签发 `host-recomputed` 回执，含未执行外包脚本路径时降级为 `seat-declared` 并注明「外包脚本未经宿主复算」（代价：依赖 `.py` 外包脚本的交付物不再自动获得绿标）。
- 方案 B：在回执中逐行记录 `recomputed: boolean`，只有全行 `recomputed === true` 才标 `host-recomputed`，混合结果标 `partial`/`seat-declared`（代价：需扩展回执与前端类型）。

## 修好定义

1. verify_deliverable 只有在全部 figure+total 均由宿主表达式求值（recomputed === declared）且 issues 为空时才签 host receipt；混入 script-file / 未求值条目则只 warnings 提示、不写 receipt（路由/UI 展示 seat-declared）。
2. 全表达式通过仍签 host-recomputed 回执（1/1 header）；回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/verify/verifier.ts` 的 `DeliverableVerificationOutcome` 增 `arithmetic?: { declared, recomputed }`；`src/host/verify-tool.ts` `runBuiltinVerification` 返回它，`verify_deliverable` 仅当 `builtinArithmetic.declared === declaredTotal && recomputed === declaredTotal` 才 `recordHostVerificationReceipt`，否则 `warnings.push("host arithmetic receipt withheld: ...")`。
- 回归：`tests/host/round1-s4-verify-receipt.spec.ts` BUG-682：script-path 100 通过但无 receipt，表达式 60+40 得到 1/1 receipt；verify/document/host-fs/routes 相关 suite 额外 41+22 tests 全绿。
