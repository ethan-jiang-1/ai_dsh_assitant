---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-647：`deliverable-routes.ts` 模块级 `bundleCache` 忽略外部宿主核验回执，导致已核验交付物长期显示为未核验

> 严重级别：P1（前端看板与记忆成果页长期误报「未核验」，与交付物阅读器展示自相矛盾，须重启进程或改动文件才刷新）｜发现：2026-12-13（E2E + 实机 CDP 实测）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`deliverable-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts#L63-L110) 维护模块级缓存 `bundleCache = new Map<string, { mtimeMs: number; fileSig: string; item: ListedDeliverable }>()`，命中条件仅为：
  `cached.mtimeMs === st.mtimeMs && cached.fileSig === sigOf(cached.item.files)`（即仅盯 `<deskDir>/deliverables/<dir>` 目录及内部文件 mtime）。
- 然而宿主真实核验回执（[`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L239-L277)）持久化在工作台**外部**的 `<cabinetHome>/shared/verification-receipts.json`，`cabinet_verify` 写回执**不会改变交付包目录或文件 mtime**。
- 运行 `probe-host-coordinators-and-routes.ts` 及真机服务器 CDP（`cdp-explore.ts` `[CDP 3]`）实测：
  1. 先请求一次 `/api/cabinet.state`（页面轮询或打开侧栏即触发）：`stateItem.verified === false`；
  2. 写入匹配的加密宿主回执 `verification-receipts.json` 后再次轮询 `GET /api/cabinet.state`（即使页面刷新重拉）：
     - `afterCheck.stateItem` 依然返回 **`{ verified: false }`（缺失 `verificationTrust: "host-recomputed"` 与 `authorSeatId`）**；
     - 同同一时刻调用 `GET /api/cabinet.deliverable?dir=deliverables/2026-12-13-live-cache-v2` 返回 **`{ verificationTrust: "host-recomputed", header: "1/1 host verified" }`**。

## 根因（读码确认）

- [`deliverable-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts#L80-L87) 的 `bundleCache` 缓存键只校验了目录 `mtimeMs` 与包内文件 `mtimeMs` 签名，未纳入 `dataDir`（多实例/测试隔离风险）以及 `verification-receipts.json` 的 `mtimeMs`/size（或直接每次基于最新 `verification-receipts.json` 重算信任状态），且在 `recordHostVerificationReceipt` 后没有任何主动失效信号。

## 复现

1. 在运行中的服务里创建 `<deskDir>/deliverables/test-bundle/README.md`，请求一次 `GET /api/cabinet.state` 让 `bundleCache` 记下 `verified: false`。
2. 模拟完成核验执行 `recordHostVerificationReceipt` 写入 `<cabinetHome>/shared/verification-receipts.json`。
3. 再次请求 `GET /api/cabinet.state` 并对照 `GET /api/cabinet.deliverable?dir=deliverables/test-bundle`，观察前者一直卡在 `verified: false` 而后者显示 `host-recomputed`。

## 修复方案（候选，未选定）

- **方案 A**：将 `verification-receipts.json` 的 `mtimeMs`（或内容摘要）及 `dataDir` 一并纳入 `bundleCache` 的缓存签名键（同时把目录内文件 `statSync` 检查也覆盖新增文件的发现，且将缓存从模块全局变量迁回 per-host 实例或在 `recordHostVerificationReceipt` 写盘时递增单调 epoch）。（代价：每次列表扫描多一次对单个 receipts JSON 文件的 `statSync`，开销微秒级。）
- **方案 B**：仅缓存交付包原始文本提取字段（`title` / `files` / `factCount` / `readmeContent`），每次在 `listDeliverableBundles` 内实时合并 `parseDeliverableVerification`（或对已读 receipt map 按 `mtimeMs` 缓存解析）。（代价：结构最清晰，既利用文件缓存又不滞后呈现验证状态。）

## 修好定义
- `host-fs-gateway.ts` 维护单调 `verificationReceiptsEpoch` 并导出 `getVerificationReceiptsSignature(dataDir)`（结合 epoch、`mtimeMs` 与字节数）；
- `deliverable-routes.ts` 将 `bundleCache` 键按 `canonical(dataDir)\0full` 隔离，并将 `receiptsSig` 与 `seatsSig` 纳入命中判断，`recordHostVerificationReceipt` 后无需重启或碰文件即立刻返回最新 `verified: true` / `verificationTrust: 'host-recomputed'`；
- `tests/host/cabinet-routes.spec.ts` 验证缓存预热后写入宿主回执立刻刷新状态。

## 落地结果
- 已在 [`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 与 [`deliverable-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts) 落地方案 A；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
