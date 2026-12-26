---
status: 已结
opened: 2026-12-26
---

# 收口：Wave 1（M3）Eval 净室、`explain-the-number`、`asset-discipline` 收口与四门探针补齐

> 立卡：2026-12-26 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — S1–S4 逐片实跑 `pnpm eval`、`pnpm probe:gates`、`protection-floor.test.ts` 与全仓 `pnpm verify` ｜ 去向：none ｜ 可关闭：是 ｜ 结案：2026-12-26

## 外部结果三要素

- **触发**：[M3 深度研究](../../research/261226-shape-data-and-evals/261226-03-eval-hygiene-and-test-ruler.md) 已完成全部 37 条 Eval 用例逐行审校、统计噪底公式推导、Gate 2 棘轮重命名陷阱核查与 `probe-gates.ts` 克隆安全验证，所有实施前提已清零盲区。
- **用户/维护者得到**：① 零考场词泄漏、零提示答案的干净 Eval 题库；② `checks/eval/` 具备 Agresti-Caffo 95% CI 噪底判 `INCONCLUSIVE`、全量 `limiters` 归因、`--pilot` 试跑天花板/地板检测、长度偏置校验与 `--export-blind-pairs` 人类盲审包导出；③ 10 个漏网轮次/切片命名测试文件与 47 处行首 `describe('BUG-NNN')` 清零，顺带净减 4 处 `unknown-casts.baseline.json`；④ `pnpm probe:gates` 补齐 Gate 5 / 6 / 7b / 12 四道门端到端故意破坏探针（33/33 CATCH，零碰真 `vendor/dsh`）。
- **完成条件**：4 个垂直切片全部通过验收标准，`BUG-1095` 与 `BUG-1096` 同变更归档，全仓 `pnpm check` 与 `pnpm probe:gates` 全绿。

## 已知与未决

- **历史 ADR 与否决边界核对**：严守 [`2026-11-29` 否决 Note](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)（零外部 Eval 框架、`judge.enabled=true` 继续硬拒、不进 PR 阻断门、全层禁 retry、不设行覆盖 KPI）；严守 [`docs/policy.md`](../../../docs/policy.md) §二.5（不扩 Gate 13–16 文档词法门禁）；严守 `vendor/dsh` 绝对只读。
- **关键已排雷约束**（详证见 [M3 调研](../../research/261226-shape-data-and-evals/261226-03-eval-hygiene-and-test-ruler.md) §五）：
  1. `l2-budget-report-verify-present` 在 `sdk` 模式下已禁用 `present`（`harness-adapter.ts:393`），重写题面不得要求调用 `present`；保持 `casesCount === 37` 并同步刷新 `pins.dataset_sha`。
  2. `tests/checks/eval-harness.test.ts:350` 需从无统计显著性的 `3/6 -> 6/6` 升级为 `3/12 -> 12/12`，同时新增噪声内 `INCONCLUSIVE` 单测。
  3. 重命名 `v6-growth-slots.spec.ts` 与 `v6-slice2-growth-coordinator.spec.ts` 前必须先消除其 4 处 `as unknown` 并从 `unknown-casts.baseline.json` 删除（绝不在基线内搬移路径）；且须同步更新 3 份 `notes/implemented/*.md` 路径与 2 处 helper import，并扩展 `lanes.ts` `walkTestCodeFiles` 覆盖 `helpers/`。
  4. `probe-gates.ts` 循环复位必须清理 `dir/vendor/dsh` 嵌套 `.git`；Gate 6 探针须先建 `dir/vendor/dsh/{packages,vendor,apps}` 避开 `gen-paths.ts` `ENOENT`；Gate 7 仅测 7b（客户端安全/ESM 边界），7a `tsdown` 仍由 `v2-gates.test.ts` 与 `pnpm verify` 兜底。

## 验收标准

1. **S1（BUG-1095 Eval 净室）**：`config-audit.ts` 仅保留单一 `EVAL_VISIBLE_EXAM_WORD_RE`（覆盖全套中英考场词，0 误伤 `comparison`/`评估`）；`harness-adapter.ts:879` 去除 `评测`；8 条 P1 泄题/教步用例改写为有机提问且 `dataset_sha` 刷新；`pnpm eval -- --audit-only`、`--mode replay --metamorphic`、`--mode noop` 全绿。
2. **S2（`explain-the-number` 与盲审对）**：`stats.ts` 导出 `agrestiCoullCi` / `agrestiCaffoDiffCi`、`evaluateMigrationGate` 支持 `INCONCLUSIVE` 与 `limiters`；`judge-calibration.ts` 新增 `evaluateLengthBias`；`run.ts` 支持 `--pilot`（拒绝与 `--baseline` 联用）与 `--export-blind-pairs`；`tests/checks/eval-harness.test.ts` 与 `metamorphic-and-judge.test.ts` 全绿。
3. **S3（BUG-1096 `asset-discipline` + `-4` unknown casts）**：10 个轮次/切片测试文件完成领域重命名、47 处行首 `describe('BUG-NNN')` 清理、`unknown-casts.baseline.json` 净减 4 处、`lanes.ts` 收紧正则并覆盖 `helpers/` 与 `describe`/`suite`、`asset-discipline.baseline.json` 维持空；`pnpm typecheck && pnpm test:checks && pnpm test:spec && pnpm verify` 全绿。
4. **S4（Gate 5/6/7b/12 探针）**：`tools/maintenance/probe-gates.ts` + `gate-probes.baseline.json` 新增 4 条探针；`pnpm test:checks tests/checks/protection-floor.test.ts` 与 `pnpm probe:gates --verbose` 33/33 CATCH；`git -C vendor/dsh status --porcelain` 保持全空。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | BUG-1095 Eval 考场词统一与 8 处有机提问改写 | 已完成 | `BUG-1095` 已修归档；37/37 + 6/6 metamorphic replay 通过，`dataset_sha` 已刷新 |
| S2 | `explain-the-number`（`INCONCLUSIVE` / `limiters` / 长度偏置 / `--pilot` / `--export-blind-pairs`） | 已完成 | `stats.ts`、`judge-calibration.ts`、`blind-pairs.ts`、`run.ts` 落地；37/37 单测 + typecheck/lint/dup 全绿 |
| S3 | BUG-1096 `asset-discipline` 10 文件重命名 + 47 处 `describe` + `-4` unknown casts | 已完成 | `BUG-1096` 已修归档；10 文件重命名、47 处 `describe` AST 清理、`-4` unknown casts、基线维持 0 |
| S4 | `probe-gates.ts` Gate 5 / 6 / 7b / 12 四条故意破坏探针与保护地板同步 | 已完成 | `pnpm probe:gates --verbose` 33/33 CATCH、`protection-floor.test.ts` 9/9、`vendor/dsh` 0 改动 |
