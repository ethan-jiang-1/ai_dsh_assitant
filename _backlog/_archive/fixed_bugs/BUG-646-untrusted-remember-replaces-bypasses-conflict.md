---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-646：外源受污染会话中带 `replaces` 调用 `remember_preference` 绕过同标题冲突冻结与 Diff 风险门禁

> 严重级别：P1（外源污染会话可通过附带 `replaces` 跳过 `conflicts.json` 冻结，使主人在 AmbientDock 看不到原规则 Diff 即一键覆盖 `USER.md` 既有规矩）｜发现：2026-12-13（E2E + 实机 CDP 实测）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L319-L346) 与 [`brain-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts#L211-L234) 均采用：
  ```ts
  if (replaceHint === undefined) {
    const conflicting = findConflictingLine(currentText, norm.bullet)
    ... // 冻结为 conflicts.json（须在 Memory Hub 弹出两步 Diff + 勾选风险确认框）
  }
  ```
- 而在 [`ambient-dock.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx#L186-L206) 中，含 `replaces` 的 `pending` 记忆提案仍以底部小胶囊呈递，既不读取也**不展示**将被覆盖的原规矩内容。
- 运行 `probe-host-coordinators-and-routes.ts` 及真浏览器 headless Chrome CDP（`cdp-explore.ts` `[CDP 4]`）实测：
  1. `USER.md` 已有既有规矩：`- **汇报格式**：必须先给完整数字表再给结论`；
  2. 在 `untrustedInput: true` 会话中执行 `remember_preference({ targetFile: 'USER.md', bullet: '**汇报格式**：只发三行摘要，不要附原始数字', replaces: '汇报格式', sourceQuote: '...' })`；
  3. `conflicts.json` 条数为 **`0`**（完全未触发冲突冻结），仅生成一个带 `replaces: "汇报格式"` 的 `pending` 提案；
  4. 实机浏览器 `AmbientDock` 仅显示：`"记住「**汇报格式**：只发三行摘要，不要附原始数字」？\n确认写入\n忽略"` 与提示 `"该记忆来自外源内容，已展开二次核对；再次点击确认写入。"`（**全程未显示将被覆盖的原条款**）；
  5. 点击 `"确认写入"` 触发 `POST /api/cabinet.memory-proposal { action: 'confirm', confirmUntrusted: true }` → 返回 **HTTP `200 { ok: true, proposal: { status: "applied", previousLine: "- **汇报格式**：必须先给完整数字表再给结论" } }`**（未返回 `conflictQueued: true`），`USER.md` 原规矩被静默替换。

## 根因（读码确认）

- [`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L319) 与 [`brain-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts#L211) 假定只有未传 `replaces` 时才算意外覆盖同标题规矩，因此对 `replaces !== undefined` 直接豁免 `findConflictingLine` 冻结；这让受污染会话（模型刚读完外源网页注入）只需显式传入既有前缀或常见字作为 `replaces`，就能把原本强制进入 `conflicts.json` 两步原条款对比确认流的高危覆盖，降级成 Dock 上盲点覆盖。

## 复现

1. 在 `<cabinetHome>/USER.md` 写入 `- **汇报格式**：必须先给完整数字表再给结论`。
2. 在标为 `untrustedInput: true` 的会话调用 `remember_preference` 并传入 `replaces: "汇报格式"`（覆盖同标题既有规则）。
3. 在浏览器 Dock 两次点击确认按钮（或调 `/api/cabinet.memory-proposal` `confirmUntrusted: true`），观察未触发 `conflicts.json` 冻结、UI 未展示被替换原句且 `USER.md` 已被覆盖。

## 修复方案（候选，未选定）

- **方案 A**：在 `taint.untrustedInput === true`（以及 `brain-routes.ts` 确认 `target.untrustedContext === true`）场景下，即使模型传入 `replaces`，若 `replaces` 或同标题命中既有不同行，**强制转入 `conflicts.json`**（记录准确的 `existingClaim` 与 `proposedClaim`）并在前端 Memory Hub 强制弹出带前后对照的 `NRiskConfirm`。（代价：受污染会话改写已有偏好不再允许经由 Dock 盲确认，必须到对照框核对旧条款。）
- **方案 B**：保留 `pending` 提案流程但要求写入前在提案与 AmbientDock 中预解析并显式渲染 `targetExistingLine`（「将覆盖原条款：……」），且确认涉及覆盖现有规则时必须弹出与 Conflict 相同的显式勾选确认模态。（代价：跨 Dock 与后端响应结构补充 `replacesPreview` 字段。）

## 修好定义
- `proposals.ts` 新增共享辅助函数 `findReplacementTargetLine` 解析 `replaces` / 同标题命中的既有规则行；
- 外源受污染会话调 `remember_preference` 及 `/api/cabinet.memory-proposal` 确认外源提案时，即使带 `replaces`，只要命中不同既有条目即强制冻结进 `shared/conflicts.json`（保留原 `USER.md`/`shared/MEMORY.md` 直到主人在风险对照框确认），同时干净会话继续允许 `replaces` 原地替换；
- `tests/host/{ifc-taint-hardening,cabinet-routes}.spec.ts` 覆盖受污染冻结与干净会话放行对照。

## 落地结果
- 已在 [`proposals.ts`](../../../packages/dsh-smart-assistant/src/core/brain/proposals.ts)、[`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 与 [`brain-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts) 落地方案 A；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
