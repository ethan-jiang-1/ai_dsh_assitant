---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M2, M8]
---

# BUG-1114：默认打开多文件交付时，把 README 的宿主复算收据盖到另一份 primary 文件上

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `host/routes/deliverable-routes.ts:369-388`、`host/host-fs-gateway.ts:414-434` 的 `readMatchingHostVerificationReceipt`，`core/verify/reader.ts:146-149` 的 primaryFile 选择；对照 `docs/contracts/product.md` P3「仅对宿主复算通过的记录展示绿色系统复算表」、BUG-909 的「never stamp a receipt recorded for README.md onto a different file」。

## 最早可拦截层
- 层：host `verify-receipts` spec：现有仅测 `?file=appendix`（tests/host/verify-receipts.spec.ts:122-155）；补一条**不传 file 的默认 open**：README 有 receipt + 另有 appendix（primary），断言返回的 verification 不能是 README 那套 host-recomputed 行。

## 现象与现场证据
- `deliverable-routes.ts:374-379` 把 `reqFile` 作为 `activeFileName` 传下去；默认经 `dsha-view-deliv-...` / 右栏 guide 打开时没有 `?file=` → `reqFile === undefined`。
- `host-fs-gateway.ts:418-422` 的文件名 parity 只在 `entry.fileName !== undefined && activeFileName !== undefined` 时执行——undefined 就跳过；`:423-427` 用 `readVerifiedFile(entry.fileName)` 读 README 并比 contentSha 通过，于是把 README 的 host-recomputed receipt 返回。
- `core/verify/reader.ts:146-149` 会选第一份非 README 的 .md 当 primaryFile（如 appendix-draft.md）；于是阅读器正文是 appendix，却顶了一份 README 的绿色系统复算表。
- 注释自认「default bundle opens pass reqFile (undefined) so multi-markdown bundles retain a verified README.md badge」——即这个 fallback 是刻意放的，但它没有告诉 UI receipt 属于 README 而非当前 primary。

## 根因（读码确认 / 假设）
默认 open 不传 activeFileName → 文件名 parity 绕过 → receipt 内容 hash 又匹配 (它是 README 自己) → 把 README receipt 套给 primary（可能是另一份 md）。

## 复现
1. 一个交付包：README.md 已被 verify_deliverable 写入宿主 receipt；再加一份未核验的 appendix-draft.md（primary 选它）。
2. 从「进展与成果」/右栏 guide 点该交付卡（默认打开，不指定 file）。
3. 阅读器正文显示 appendix-draft.md，但 `dsha-reader-verification-head` 显示 README 的 host-recomputed 行/头。
4. 期望：查看不同文件不继承 README 的复算收据，除非明确在 README。

## 修复方案（候选，未选定）
- 方案 A：default open 时让 activeFileName = bundle.primaryFile；这样 BUG-909 的 parity 生效。若需 README badge，就另给 README 单独绿标（别盖章到正文）。
- 方案 B：receipt 结果附带 fileName 并在 UI 只当「README 的 receipt」展示，而不是当前文件的 verification。
- 需回归 `verify-receipts.spec.ts` 的 default open 缺口。

## 修好定义
- 值域：多文件交付包中 README 有 receipt、primaryFile 为另一份 md → 默认 open（无 `file`）不返回 README 的 verification；显式 `?file=README.md` 仍返回 receipt；显式 `?file=appendix-draft.md` 无 receipt；单 README 包的默认 open 仍返回 receipt。
- 表示：active file = `reqFile ?? bundle.primaryFile`；parity 以当前实际文件名为准；交付列表的 bundle 级 verified 徽标保持。
- 时序：verify README → 添加 appendix（primary 变成 appendix）→ 默认打开无绿色复算表；切到 README 才显示；重新加载保持。
- 相反证据：`tests/host/verify-receipts.spec.ts` 的显式 `?file=` 用例与 `listDeliverableBundles` bundle 徽标用例保留；新增默认 open 断言（多文件不盖章、单 README 仍盖章）。
- 升维：默认 open 必须把实际 active file 交给 parity 检查，不能以 undefined 绕过 BUG-909；list view 的 bundle 级徽标与文件级正文是两种投影。
- L1重构：`handleDeliverable` 把 `reqFile ?? bundle.primaryFile` 作为 activeFileName 传给 `parseDeliverableVerification`，文件身份只从这一处取。

## 修复关联
- 改动：`src/host/routes/deliverable-routes.ts` 的 `handleDeliverable` 把 `reqFile ?? bundle.primaryFile` 传给 `parseDeliverableVerification` 的 activeFileName。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/verify-receipts.spec.ts` → 新增默认 open 断言失败（appendix primary 仍拿到 README 的 host-recomputed receipt）。
- 绿：同命令 → 5 passed，含 `handleDeliverable does not stamp README.md host-recomputed receipt onto another unverified file in the same dir` 中新增的默认 open 断言（多文件无 receipt；单 README 默认 open 仍 host-recomputed）。
- 兄弟面：显式 `?file=README.md` / `?file=appendix-draft.md` 与 `listDeliverableBundles` bundle 级 verified 徽标测试保持绿；`parseDeliverableVerification` 签名未变。
