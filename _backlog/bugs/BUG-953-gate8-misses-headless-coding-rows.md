---
status: 排查中
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-953：Gate 8（composition.ts）漏检 headless.patch.yml 的 tool-bash/tool-web/tool-workflow/tool-subagent-fork 等核心隔离行

> 严重级别：P1（门禁空洞 / RES-REM 漏测）｜发现：2026-12-23（Round-6 对抗审计 · gate）｜状态：排查中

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
