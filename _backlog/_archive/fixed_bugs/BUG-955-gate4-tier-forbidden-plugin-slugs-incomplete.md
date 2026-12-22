---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-955：TIER_FORBIDDEN_PLUGIN_SLUGS 漏列 dsh-command-compact 与 dsh-tool-jobs/workflow/agent-team，Gate 4 拦不住回加

> 严重级别：P1（门禁矩阵漂移 / 契约失守）｜发现：2026-12-23（Round-6 对抗审计 · gate）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
对照 `docs/contracts/presets.md` 与 `headless-guard.ts` 审计 `packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts:733-757`。

## 现象与现场证据
- 源码 `tool-catalog.ts:733-757`：`TIER_FORBIDDEN_PLUGIN_SLUGS` 三档均漏列 `dsh-command-compact`（与 `docs/contracts/presets.md:12` 收起清单不符）。
- `cabinet-external` 与 `cabinet-sealed` 均漏列 `dsh-tool-jobs`、`dsh-tool-workflow` 与 `dsh-tool-agent-team`。

## 根因（读码确认）
- 预设收起与禁挂插件演进后未同步更新 Gate 4 读取的 `TIER_FORBIDDEN_PLUGIN_SLUGS` 权威表。

## 复现
1. 查看 `packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts:733-757` 并对照 `docs/contracts/presets.md:12` 与 `src/host/headless-guard.ts:28-40`。

## 修复方案（候选，未选定）
- 方案 A：将 `dsh-command-compact`、`dsh-tool-jobs`、`dsh-tool-workflow`、`dsh-tool-agent-team` 补入 `TIER_FORBIDDEN_PLUGIN_SLUGS` 并加 Gate 4 负例测试（代价：极小）。
- 方案 B：从单一“禁止插件总表”同时派生 `TIER_FORBIDDEN_PLUGIN_SLUGS` 与 `HEADLESS_CODING_ROWS`（代价：与 `BUG-953` 合并收口最佳）。

## 修好定义
- 值域：`tests/checks/round4-r2-gate4-ask-user.test.ts` `BUG-955` — 断言全部 5 个 slug 在三档预设中均被 Gate 4 拦截。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：静态隔离矩阵门禁。
- 相反证据：真实 `cabinet-core.patch.yml` 与 `executive-shell.patch.yml` 通过 Gate 4（`verify:fast` 绿）。
