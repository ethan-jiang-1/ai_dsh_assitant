---
status: 已修
severity: P2
opened: 2026-12-09
---

# BUG-611：算术门报「声明 X，但算式求得 X」——数字相同却判不过，且「声明值必须出现在正文」与容差互相卡死

> 严重级别：P2（门禁判得严、说得不清；模型为摸清规则烧掉多轮写盘与 scratch 文件）｜发现：2026-12-09（财务官子会话 `833e91e2-…` step 14–21）｜状态：已修 ｜ 审查：agent — pnpm check（625/625 tests、17/17 gates）；跨面语义自审：改动只触报错/提示文案与工具 description，判定逻辑未动 ｜ 去向：none

## 现象与现场证据

- step 18 回执：`ruler tool 声明 166.666667，但算式 "100000/3/200" 求得 166.666667`（`expression-mismatch`）。两个数字字面相同。同一次的 `dep20` 声明 `63333.333333` 却通过。
- 模型因此写了 3 个 `scratch.md` 反复探测，最后靠反推得出「相对容差约 1e-9」；这些 scratch 文件留在了交付目录里（没有删除工具）。
- step 16：`round(374213.5/200,2)` 被拒为 `not-computable`（算式只支持 `+ - * / %` 与括号）。
- step 20 回执：`declared figure "floor" = 160 does not appear in the document body`——声明值必须逐字出现在正文。

## 根因（读码确认）

- [`arithmetic-gate.ts#L134-L136`](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts)：`nearEnough` = `|a-b| <= max(|expected|*1e-9, 1e-9)`。166.66666666666669 与 166.666667 相差 3.3e-7，相对 2e-9，判不过。
- [`arithmetic-gate.ts#L178-L184`](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts)：报错里的「求得」值用 `Number(evaluated.toFixed(6))` 截到 6 位显示，判定却用全精度——**显示精度 ≠ 判定精度**，回执自相矛盾。
- [`verify-tool.ts#L400`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 的「正文必须含声明值」与 1e-9 容差叠加：循环小数（如 ×/3）要过门，正文就得印出 10 位以上小数，而 `round()` 不可用，无法让「正文印两位小数 + 声明两位小数」同时成立。
- 工具 description 没有写容差，也没有提示这个冲突。

## 复现

1. 写 `s.md`，正文含 `166.666667`。
2. 调 `verify_deliverable`：`figures:[{label:"r",script:"100000/3/200",value:166.666667}]`。
3. 回执出现「声明 166.666667，但算式求得 166.666667」。

## 修复方案（已选）
- **选定：方案 A（只修诊断）**——`expression-mismatch` 回执给出全精度求得值、绝对差与所用容差，并附一句可操作提示（循环小数请声明 ≥10 位有效数字并让正文印出该数字，或改用能整除的算式）；工具 description 写明「相对容差 1e-9 + 声明值须逐字出现在正文」。
- **未选（留作后续，需人拍板）：方案 B（按声明位数比较）、方案 C（算式加 `round`）**——改的是判定语义与表达式求值面，不属本卡的诊断缺陷；本卡明确不做，已在下方「残余」登记。

## 修好定义
1. `100000/3/200` 声明 `166.666667` 的回执**不再出现两个字面相同的数字**：含全精度求得值 `166.66666666666669`、差值与容差（真 `execTool` 调用的 spec 断言）。
2. 判定逻辑不变：`nearEnough` 与既有 BUG-115 spec 保持绿；`63333.333333` 对 `200000*0.95/3` 仍通过。
3. 工具 description 写明容差与「声明值必须出现在正文」的叠加后果。

## 残余（不属本卡）
- 「正文印两位小数、声明两位小数」仍无法同时成立（方案 B/C 才能解）。若要做，应另开问题卡走 `等人拍板`。

<details><summary>原候选方案（保留）</summary>

- 方案 A：只修诊断——回执同时给出全精度求得值、差值与容差；description 写明容差。代价：小，不改判定。
- 方案 B：A + 判定按「声明值的小数位数」比较（声明 2 位就按 2 位四舍五入比）。代价：改判定语义，需要对抗用例防「声明少位数放水」。
- 方案 C：B + 算式白名单加 `round(x, n)`。代价：扩大表达式求值面，要过安全评审（`evaluateArithmeticExpression` 的沙箱边界）。

</details>

## 修复落地

- 改动：[`arithmetic-gate.ts`](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts) 的 `expression-mismatch` 回执改为全精度求得值（`String(evaluated)`）+ 绝对差 + 容差（抽出 `toleranceFor`，判定仍是同一 `nearEnough`）+ 一句「循环小数请声明约 10 位有效数字」；`verify-tool.ts` description 写明相对容差 1e-9 与「声明值须逐字出现在正文」。
- 红→绿：`verify-deliverable-diagnostics.spec.ts` 先红（原回执「声明 166.666667…求得 166.666667」），改后绿，回执含 `166.66666666666669`、`容差`、`1e-9`；同一用例里 `200000*0.95/3` 声明 `63333.333333` 仍通过（判定未变）。既有 BUG-115 spec 保持绿。
- 金样同 BUG-610（同一行 description）。
- 修好定义 1–3 全部满足。残余（方案 B/C）见上节，不属本卡。
