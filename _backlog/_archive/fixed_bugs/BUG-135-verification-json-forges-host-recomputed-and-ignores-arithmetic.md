---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-135：`/api/cabinet.deliverable` 解析 `verification.json` 不复算算式与合计、且保留未核验 `checks` 的 `ok: true`，可伪造「已机械复核」绿标

> 严重级别：P1（核验可信度防线击穿）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑路由确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) 与 [data-model.md](../../docs/contracts/data-model.md) 明确规定交付目录中的 `verification.json` 只是席位自写材料，宿主必须复算后才可给 `host-recomputed`（「已机械复核」）。实测表明席位可在不运行任何工具的情况下直接写出明显错误的合计（如 `100 + 200 = 99999`）或虚构的 `checks[].ok = true`，路由仍照单全收返回 `trust: "host-recomputed"` 与绿勾。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-01-arithmetic-and-trust.ts` 调用真实 `registerCabinetRoutes` 的 `GET /api/cabinet.deliverable?dir=deliverables/2026-12-02-budget`：

1. **Case A（错误合计获评 `host-recomputed` + `ok: true`）**：
   - 正文包含 `成本A 100，成本B 200，总计 99999`；
   - `verification.json` 写入 `figures: [{label:"成本A", value:100, script:"100"}, {label:"成本B", value:200, script:"200"}]`、`totals: [{label:"总计", over:["成本A","成本B"], value:99999, script:"100+200"}]`；
   - 路由实际返回 `verification.trust: "host-recomputed"`，且 `{ "label": "总计", "value": "99,999", "ok": true }`。
2. **Case B（搭便车伪造任意 `checks[].ok = true`）**：
   - `verification.json` 写入 `checks: [{ label: "虚构毛利率已审计", value: "38%", ok: true }, { label: "虚构合规检查", value: "PASS", ok: true }]`，再附 1 条正文里随便出现的数字 `figures: [{ label: "年份", value: 2026 }]`；
   - 路由实际返回 `verification.trust: "host-recomputed"`，且两条完全未经宿主核验的 `checks` 行均保留 `"ok": true`。

## 根因（读码确认）

1. [cabinet-routes.ts:622-632](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L622-L632)：`parseDeliverableVerification` 把 `arith.figures` 与 `arith.totals` 全部压平为 `{ label, value, kind: 'figure' }`，只调用了 `assessSeatVerification({ documentText, declared })` 做正文存在性回溯，**既未调用 `checkArithmetic` 复算 `script` 与 `totals` 合计，也未向 `assessSeatVerification` 传入 `declaredTotalProblems`**（而 [verification-trust.ts:101-115](../../packages/cabinet-core/src/verify/verification-trust.ts#L101-L115) 已经预留该参数）。
2. [cabinet-routes.ts:634-637](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L634-L637)：当 `assessment.trust === 'host-recomputed'` 时，`rows.map(row => (verifiedLabels.has(row.label) ? { ...row, ok: true } : row))` 在 `else` 分支直接透传原 `row`，把席位在 [cabinet-routes.ts:599](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L599) 自写的 `checks[].ok: true` 原样保留下来。

## 复现

1. 在 `<deskDir>/deliverables/2026-12-02-budget/README.md` 写入 `成本A 100，成本B 200，总计 99999，年份 2026`。
2. 在同目录写入含 `totals: [{ label: "总计", over: ["成本A", "成本B"], value: 99999, script: "100+200" }]` 或含虚构 `checks[].ok: true` + `figures: [{ label: "年份", value: 2026 }]` 的 `verification.json`。
3. 请求 `GET /api/cabinet.deliverable?dir=deliverables/2026-12-02-budget`，观察响应中 `verification.trust` 均为 `"host-recomputed"` 且错算合计与虚构 `checks` 均显示 `ok: true`。

## 修复方案（选定）

- **方案 A（推荐）**：在 `parseDeliverableVerification` 中对 `figures`/`totals` 真实运行 `checkArithmetic`（带交付目录边界的 `scriptExists`）并将全部问题传入 `assessSeatVerification({ ..., declaredTotalProblems })`；同时所有行先剥离席位自写 `ok`，仅对宿主实算且正文命中的 `figures`/`totals` 行授予 `ok: true`，对于 `checks[]` 等宿主无法复算的声明行一律不标绿（若存在未核验 `checks[]` 则整体或分栏标明自报）。代价：若历史夹具里的 `verification.json` 未附 `script`，需同步按新契约归类为 `seat-declared`。
- **方案 B（未选，理由见下）**：将 `verification.json` 彻底视为纯自报展示，宿主在真实执行 `verify_deliverable` 时把核验结果落盘至宿主受控目录（如 `<cabinetHome>/shared/`），阅读器仅从宿主受控存储读取「已机械复核」结论。代价：数据模型变更面更大，需同步更新 `data-model.md` 与 `verify_deliverable`。

## 修好定义

1. `/api/cabinet.deliverable` 在交付目录内对 `verification.json` 的 `figures`/`totals` 真跑 `checkArithmetic`（脚本存在性同 BUG-134 收紧）。
2. 算术不通过或无法复算时，整条记录降级为 `席位自报` 并给出原因；未通过宿主复算的行不再保留席位自写的 `ok: true`。
3. 测试：数字出现在正文但算式算错（`1300` vs `1000+200`）的伪造记录 → `trust: seat-declared`、原因含「算术复核未通过」、无任何绿勾。

## 验收证据

- 代码：`/api/cabinet.deliverable` 在 bundle 目录内跑 `checkArithmetic`，把 `figures`/`totals` 的算错/缺脚本转为 `declaredTotalProblems` 传入 `assessSeatVerification`；`host-recomputed` 分支下未通过正文回溯的行不再保留席位的 `ok: true`。
- 单测：`tests/host/cabinet-routes.spec.ts` 新增「正文有 1,300 万但算式 `1000+200`」用例 → `trust: seat-declared`、原因含「算术复核未通过」、零绿勾；原 BUG-116 直通用例改为「无法复算的 check 行不授绿」。
