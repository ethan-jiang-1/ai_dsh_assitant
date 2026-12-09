---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-485：英文/非中文 0.2.2 语言下「溯源阅读器」核验降级原因泄露原始中文，且「沉淀打法」硬编码中文后缀

> 严重级别：P1（英文与其余 6 种 DSH 0.2.2 语言纯度违约：当交付物 `verification.json` 出现 `totals`/`figures`/`checks` 格式非法、软链或算术复核未通过时，宿主返回中文 `trustReason`，客户端 `fmtVerifyMeta` 翻译表遗漏超过半数模式，导致英文界面直接把原始中文渲染到 `dsha-reader-trust-warn` 与 `dsha-reader-verification-head`；且后端 `distill-deliverable` 固定拼接中文后缀 `打法`）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe8`/`probe9` 与 `deliverable-routes.ts` / `reader-model.ts` 对照审计）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 对照 [`packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts) 与 [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) 第 114–125 行：
  - 宿主实际产出 11 类中文降级原因（如 `为软链或非普通文件`、`checks 字段格式非法`、`totals 字段格式非法`、`figures 字段格式非法`、`totals 包含非法条目`、`totals 包含非数字或空标签条目`、`figures 包含非法条目`、`figures 包含非数字或空标签条目`、`算术复核未通过「...」`、`算术复核无法执行`、`核验包含未在宿主执行的外包脚本`）；
  - 客户端 `VERIFY_META_EN` 仅匹配 5 条正则，其余 6+ 类在英文模式下原样透传中文（如 `totals 字段格式非法` 实测原样命中降级文本 `"verification.json totals 字段格式非法，已降级为席位自报"`）。
- 读码 [`packages/dsh-smart-assistant/src/host/routes/growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 第 100 行：`title: `${baseName} 打法`` 在所有语言环境下硬编码中文词。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) 第 114–125 行 `fmtVerifyMeta()` 未全量覆盖 `deliverable-routes.ts` 产出的所有中文 `trustReason` 变体，也缺少通用兜底防止任意未知中文串穿透到非中文阅读器。
- [`packages/dsh-smart-assistant/src/host/routes/growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 第 100 行在宿主侧写死了中文标题后缀 `打法`。

## 复现

1. 准备一份 `verification.json` 含 `"totals": "not-an-array"` 或算术不匹配的交付物。
2. 在设置中将 DSH 语言切为 English（或 ja/fr/de 等 0.2.2 语言）。
3. 在「记忆与成果 → Deliverables」打开该交付物进入右栏 `Source-Linked Reader`，观察顶部警告与「Verify & Source」页签标题直接泄露中文 `totals 字段格式非法，已降级为席位自报`。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) 扩充 `VERIFY_META_EN` 覆盖全部 11 类宿主降级原因并为非中文语境加 CJK 兜底翻译；在 [`packages/dsh-smart-assistant/src/host/routes/growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 按文件名是否含中文选择 `打法` 或 `Playbook` 后缀。

## 修好定义

1. 英文/非中文模式下，所有畸形 `verification.json` 降级原因均输出纯英文、零 CJK 字符泄露。
2. ASCII 交付物蒸馏出的打法标题以 `Playbook` 结尾，中文文件名保留 `打法`。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：覆盖 8 类宿主降级原因调用 `fmtVerifyMeta(..., "en")` 零 CJK 泄露。
- [`tests/host/v6-slice2-growth-coordinator.spec.ts`](../../../tests/host/v6-slice2-growth-coordinator.spec.ts)：验证 `q3-audit.md` -> `q3-audit Playbook`、`季度汇报.md` -> `季度汇报 打法`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
