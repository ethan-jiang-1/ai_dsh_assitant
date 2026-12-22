---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-953：Gate 8（composition.ts）漏检 headless.patch.yml 的 tool-bash/tool-web/tool-workflow/tool-subagent-fork 等核心隔离行

> 严重级别：P1（门禁空洞 / RES-REM 漏测）｜发现：2026-12-23（Round-6 对抗审计 · gate）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
应用 RE-31 Ch.07 门禁语义审计与 `RES-REM` 变异思路检查 `checks/gates/composition.ts:405-410`。

## 现象与现场证据
- 源码 `checks/gates/composition.ts:405-410` 的循环仅校验 `['tool-goal', 'command-goal', 'command-compact', 'tool-agent-team']` 4 行。
- 若从 `packages/dsh-smart-assistant/headless.patch.yml` 删除 `tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-web`、`plan-mode`、`tool-subagent-fork` 或 `tool-workflow` 的 `disabled: true`，Gate 8 仍报绿。

## 根因（读码确认）
- Gate 8 手抄了一小段硬编码行 ID 列表，未与 `headless-guard.ts` 的 `HEADLESS_CODING_ROWS` 共享单一事实源。

## 复现
1. 对照 `src/host/headless-guard.ts:28-40` 与 `checks/gates/composition.ts:405-410`，确认 7 个高危编码行不在 Gate 8 校验列表中。

## 修复方案（候选，未选定）
- 方案 A：从 `HEADLESS_CODING_ROWS`（或统一导出常量）驱动 Gate 8，要求全部编码行在 `headless.patch.yml` 显式 `disabled: true`（代价：极小，需配负例测试）。
- 方案 B：在 `composition.ts` 原地补全数组（代价：保留双份清单仍会漂移）。

## 修好定义
- 值域：`tests/checks/round4-r2-gate4-ask-user.test.ts` `BUG-953` — 遍历全部 11 个 `HEADLESS_CODING_ROWS`，逐一剔除后断言 Gate 8 报错；同步补齐 `v2-gates.test.ts` 漏列 7 行的旧夹具。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：静态 YAML 门禁。
- 相反证据：真实 `headless.patch.yml` 通过 Gate 8 校验（`verify:fast` 绿）。
