---
status: 排查中
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-682：verify_deliverable 对未执行脚本路径（recomputed === 0）仍签发 host-recomputed 绿标回执

> 严重级别：P0（0 字节假脚本即可伪造永久宿主复算绿标）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
