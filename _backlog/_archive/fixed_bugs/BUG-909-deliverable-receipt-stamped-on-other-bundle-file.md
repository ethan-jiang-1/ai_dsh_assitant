---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-909：handleDeliverable 把 README.md 的 host-recomputed 收据错盖到同包内未核验的其他文件

> 严重级别：P1（核验可信度伪造 / 假绿徽章）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts:163-166,334-340` 与 `src/host/host-fs-gateway.ts:297-315`。

## 现象与现场证据
- 源码 `deliverable-routes.ts:163-166` 调用 `readMatchingHostVerificationReceipt(dataDir, dir, candidates, (fileName) => ...)`，按 `entry.fileName`（如 `README.md`）校验 SHA-256，但未校验 `entry.fileName` 是否等于当前请求展示的文件（`reqFile` / `bundle.primaryFile`）。
- 因此读取 `deliverables/foo/appendix-draft.md`（未核验甚至含伪造数字）时，API 仍附带 `README.md` 的 `trust: "host-recomputed"` 与全绿 `rows`。

## 根因（读码确认）
- 宿主收据按目录键控（`ledger[relDir]`），读取展示接口未核对当前渲染文件与收据 `fileName` 一致。

## 复现
1. 对 `deliverables/foo/README.md` 执行 `verify_deliverable` 生成宿主收据。
2. 同目录新增含假数字的 `appendix-draft.md`。
3. 请求 `GET /api/cabinet.deliverable?dir=deliverables/foo&file=appendix-draft.md`，观察返回 `trust: "host-recomputed"`。

## 修复方案（候选，未选定）
- 方案 A：将收据按 `(relDir, fileName)` 键控或在 `readMatchingHostVerificationReceipt` 显式传入 `activeFileName`，不匹配则返回 `undefined`（代价：需兼容旧版仅含 `dir` 的收据）。
- 方案 B：保留按目录键控，但前端/API 显式标注「该核验仅针对 README.md，当前查看的附录未经复算」（代价：UI 信息密度增加，容易误读）。

## 修好定义
- 值域：`tests/host/round4-r4-verify-receipts.spec.ts` `BUG-909` — 验证 `?file=README.md` 命中、`?file=appendix-draft.md` 返回 undefined。
- 表示：同上 `it()` — 防止同目录未核验附录盗用 README.md 绿标。
- 时序：不适用 + 理由：纯收据读取匹配。
- 相反证据：同上 `it()` — 断言多 md 包在 `listDeliverableBundles` 中仍保留 `host-recomputed`。
