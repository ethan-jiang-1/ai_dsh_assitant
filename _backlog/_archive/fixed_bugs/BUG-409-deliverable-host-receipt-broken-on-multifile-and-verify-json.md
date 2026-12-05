---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-409：多文件交付包及含 `verification.json` 的交付包会丢失宿主机械复核凭证，误降级为「席位自报」且默认打开附录而非 `README.md`

> 严重级别：P1（破坏核心 P3 信任机制：已通过 `verify_deliverable` 宿主复算的正式交付物在右栏被误降级为「席位自报」或无核验标记，且多文件交付包打开错文件、无切换入口）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 当幕僚产出包含 `README.md`（总览与关键数字）与任意其他 `.md` 附录（如 `01-appendix.md`）的多文件交付包并调用 `verify_deliverable({ file_path: "deliverables/<dir>" })` 通过宿主复算后，宿主将 `HostVerificationReceipt` 的 `contentSha256` 绑定在 `README.md` 正文上且仅按目录 `relDir` 索引。
- 用户在「记忆与成果 → 交付文档」或「我的幕僚 → 交付物」点开该交付包时，阅读器却优先加载了非 `README.md` 的第一个 `.md` 文件（且界面无文件切换器）；后端随即拿附录正文去比对 `hostReceipt` 的 SHA-256 导致不匹配，绿色「宿主机械复核」凭证直接消失。
- 更严重的是，即便单文件 `README.md` 交付包同时带有 `verification.json` / `verify.json`，只要 `verifyFile !== undefined`，`parseDeliverableVerification` 就会完全跳过已经匹配成功的 `hostReceipt`，继续按 `verification.json` 走降级分支，把真实过检的交付包误标为「席位自报（未经宿主复算）」。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 第 95–96、244–257 行与 [`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 第 119、346–357 行：目录路径默认解析并哈希 `README.md`，凭证表仅按 `relDir` 建键。
- [`packages/cabinet-core/src/verify/reader.ts`](../../../packages/cabinet-core/src/verify/reader.ts) 第 131–133 行：`readDeliverableBundle` 显式反过来跳过 `README.md`，优先选任意非 `README.md` 的 `.md` 作为 `primaryFile`。
- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 892–904 行：`hostReceipt` 仅在 `if (verifyFile === undefined)` 分支里使用；一旦目录下存在 `verify.json` / `verification.json`，第 904 行之后的逻辑再也不引用已验签通过的 `hostReceipt`。

## 复现
1. 在 `<deskDir>/deliverables/q3-budget/` 放入 `README.md`（含合计数字）与 `01-appendix.md`，由专席调用 `verify_deliverable({ file_path: "deliverables/q3-budget", figures: [...], totals: [...] })` 落盘宿主复核凭证。
2. 打开「记忆与成果 → 交付文档」点击该交付包在右栏阅读器打开。
3. 观察右栏展示的是 `01-appendix.md` 而非 `README.md`，且绿色「宿主机械复核」徽章丢失（若同时存在 `verification.json`，即便单文件也会被误降级为「席位自报」）。

## 修复方案（候选，未选定）
- 方案 A（凭证记录文件名并优先采信验签通过的 `hostReceipt`）：在 `HostVerificationReceipt` 中记录核验对应的 `fileName`，`parseDeliverableVerification` 同时对照 `primaryContent` 与 `readmeContent` 校验 `hostReceipt`，只要 SHA-256 命中即优先采信宿主复算结果（仅从 `verification.json` 合并非信任类展示元信息如 `authorLabel`）。代价：保留当前对 `report.md` 优先打开的既有包行为，需在阅读器支持切换到被核验文件。
- 方案 B（统一交付包主文件约定 + 补阅读器包内文件切换栏）：统一主文件选择规则与 `verify_deliverable` 对齐，并在 `SourceLinkedReader` 顶栏提供交付包内 `.md` 文件切换器，同时始终优先采信有效的 `hostReceipt`。代价：需核对依赖 `report.md` 优先的既有单测是否同步调整。

## 修好定义

- HostVerificationReceipt 增加 fileName 并在 reader.ts/cabinet-routes.ts 中优先采信有效宿主复核凭证（不被破损 verification.json 覆写）且默认首选 README.md 与多文件切换 tab。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 4 · Wave 4）
- 关联验证套件：[verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
