---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-116：阅读器「机械复核结果」采信席位自写的 `verification.json`——宿主不复算、不签名

> 严重级别：P1（信任级·假绿）｜发现：2026-12-01（读码 + 00:19–00:24 盯审现场比对）｜状态：已修（审查：agent — 读码复核 + 全量 `node checks/test/run.mjs --all` 与 `pnpm verify` ｜ 去向：none）

右栏溯源阅读器里那块绿色、默认标题为「机械复核结果 / Deterministic verification」的表格，内容来自交付目录下一个 **席位自己写的** `verification.json`：宿主把这个文件的 `checks[].ok` 直接数成通过条数，拼出「N/M 机械核验通过」当表头。全仓没有任何代码产出这个文件，也没有任何 skill 交代席位去写它——它是"谁写谁说了算"的自证面板，却披着"机械"的外衣。

## 现象与现场证据

1. **数据来源就是交付目录里的自由 JSON**：[cabinet-routes.ts:534-596](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L534-L596) 的 `parseDeliverableVerification` 在 `bundle.files` 里找 `/^verif(?:y|ication)\.json$/iu`，读出来 `JSON.parse`，逐条把 `ok===true` 计成 `passCount`。
2. **表头是派生出来的绿色结论**：[cabinet-routes.ts:572](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L572) `derivedHeader = header ?? \`${passCount}/${rows.length} 机械核验通过\``；前端 [source-linked-reader.ts:39-41](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L39-L41) 用 `var(--dsha-success)` 渲染，标题默认文案就是「机械复核结果」；[cards.ts:86](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L86) 另有 `已机械复核 / Verified` 的成功标签。
3. **没有任何生产者**：`grep -rn "verification.json\|verify.json" packages/` 只命中无关的 `release-verification.json`；`present`、`verify_deliverable` 都不写它（[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 的 `execute` 只返回 `ok/filePath/summary/issues/warnings`）；`presets/assistant/skills/` 也没有任何一处交代席位写这个文件。
4. **与真实核验零绑定**：`verify_deliverable` 的回执不落盘，也不校验这个文件是否存在、内容是否对得上；反过来，手写的 `verification.json` 也不需要工具跑过就能显示绿色。
5. 现场核对：00:19–00:24 四张派单的交付目录里**都没有** `verification.json`，所以面板当时是空的——即这条路径目前是"有洞没踩"，不是"已被人利用"，但任何能写盘（含写盘预算降级放行的席位）都能一脚踩下去。

## 根因（读码确认）

1. 核验结论的唯一事实源本该是宿主（工具执行结果 / 会话轨迹），实现里却把"交付目录里的一个 markdown 同级文件"当事实源。
2. `parseDeliverableVerification` 对 `rec` 无 schema 校验、无来源标记（`authorSeatId` 只是个展示字段，可任意填），也不校验 `ok` 由谁写入。
3. 前端没有"自报 vs 机械"的区分维度，`verificationRows` 一进来就按成功色渲染。

## 复现

1. 在 `<deskDir>/deliverables/<任一目录>/` 手写 `verification.json`：

   ```json
   {"summary":"全部通过","checks":[{"label":"毛利率","value":"38%","ok":true},{"label":"预算上限","value":"12,000","ok":true}]}
   ```

2. 不跑任何工具，直接点开该目录的右栏溯源阅读器；
3. 实际：绿色表头「全部通过」＋两行「机械复核结果」，与是否真的核验过毫无关系。

## 修复方案（已选：宿主复算才叫已核验）

1. 新增 `cabinet-core/verify/verification-trust.ts`：`crossCheckDeclaredNumbers()`（正文 ↔ 声明数字）与 `assessSeatVerification()`，把一整份 `verification.json` 判成 `host-recomputed`（每个声明数字都能在交付正文中找到，且 totals 与明细自洽）或 `seat-declared`（任一条对不上/找不到依据）。
2. `cabinet-routes.ts`：`listDeliverableBundles` 与 `handleDeliverable` 只把 `host-recomputed` 标成 `verified: true`；席位自写的降级为 `verificationTrust: 'seat-declared'`，并在 rows 上给 `ok:false` + 原因，不再无条件 `ok: true`。
3. 客户端 `renderDeliverableCard` / 右栏阅读器：`已机械复核` 只在宿主复算通过时出现，否则显示 `席位自报（未经宿主复算）`。
4. 测试：伪造 `verification.json`（数字不在正文）→ 面板与阅读器都标自报且非 verified；数字全对 → 标已复核。

## 修好定义（判据，非计划）

- **单一事实源**：阅读器只展示宿主产出并落盘的核验记录（带 session id、时间、工具回执标识，最好与 `dispatch`/事项记录同源），不读交付目录里的自由 JSON；
- **自报必须降级标注**：若保留席位自述文件，标题不得出现「机械 / Deterministic / Verified」，改为灰色「席位自报」，且不计入任何"已复核"计数与标签；
- **伪造负例**：手写 `ok:true` 的 JSON → 面板不变绿、不出现 `已机械复核`；
- **兼容**：无 `verification.json` 的既有交付目录（当前 7 条事项全部属于这一类）行为不变。

## 关联

- 兄弟卡：[BUG-115](BUG-115-arithmetic-gate-never-recomputes-scripts.md)——同一根因（核验结论只信自报）的工具侧。
- [BUG-113](BUG-113-opaque-dispatch-progress-and-blank-specialist-onboarding.md)——执行期核验结果本应透明可见，前提是那结果得是真的。
- 修复路径未选：触及交付物阅读器与公开读取接口语义，拍板后转 `修复就绪`。

## 修复落地（证据）

- `cabinet-core/verify/verification-trust.ts`（新）：`assessSeatVerification()` 判定 `host-recomputed`（每个声明数字都能在正文找到、无自相矛盾）或 `seat-declared`（附降级原因）。
- `host/cabinet-routes.ts`：`parseDeliverableVerification` 读入正文并复算；`verified` 只在 `host-recomputed` 时为真，清单增 `verificationTrust`；`/api/cabinet.deliverable` 返回 `trust` + `trustReason`；席位自写的绿色勾一律清除，只有宿主复算命中的行才重新获得 `ok: true`。
- 客户端：`CabinetDeliverableSummary`/`CabinetVerificationPayload` 增信任字段；交付卡只对 `verified` 显示「已机械复核」，否则「席位自报」；右栏阅读器头部在 `seat-declared` 时改为警示色「席位自报（未经宿主复算）· 原因」；兜底 `buildVerifyRows` 不再给任何未复算行画绿勾。
- 证据：`tests/core/verify-gates.spec.ts`（数字回溯、降级与原因）；`tests/host/cabinet-routes.spec.ts`（伪造 `verification.json` → `verified:false` + `seat-declared` + 无 ok 行；诚实 bundle 仍 `host-recomputed`）；`tests/client/reader-and-markdown.spec.ts`（兜底行零绿勾、信任字段透传）。
- 回归：诚实 `verification.json`（数字在正文里）仍显示「已机械复核」，既有交付路由用例改断言新契约后保持绿。
