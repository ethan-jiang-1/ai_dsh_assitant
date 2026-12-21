---
status: 已修
severity: P2
opened: 2026-12-21
source: gate
---

# BUG-770：Gate 4 的物理隔离扫描漏了 cabinet-general 预设：往 general 塞 `dsh-tool-bash` 也不报错（只查 external/sealed）

> 严重级别：P2（`checks/gates/architecture-boundary.ts:259-271` 只检查 external 与 sealed 的 forbidden plugins；general 的 matrix 声明（无 bash/web）没有机械守卫）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/checks/round3-r7-gates.test.ts` 2/2 绿（修前 2/2 红） ｜ 去向：none

## 抓法

门禁负例：用 gate4-probe 合成一份把 `@deepseek-ai/dsh-tool-bash` 加进 cabinet-general plugins 的 patch，调 Gate 4 核心 → 返回 []（control：sealed+tool-web 报 forbidden plugin）。探针：`runtime/tmp/scratch/round3/security-audit/gate4-probe.ts`。

## 现象与现场证据

- 实跑 gate4-probe：
  ```
  problems for cabinet-general + dsh-tool-bash: []
  control: sealed + tool-web -> [ "cabinet-sealed: forbidden plugin @deepseek-ai/dsh-tool-web breaks sealed no-network isolation" ]
  ```
- 读码 `checks/gates/architecture-boundary.ts:259-271`：只有 external / sealed 两个分支的 forbidden 列表检查；general 的「无 tool-web / 无 bash」只在 `docs/contracts/presets.md` 矩阵里写着，没有 Gate 检查。
- 运行时 checkHardGuardSync 对已知 bash/web 仍会拒绝，所以这是 defense-in-depth 缺口（gate 层面）。

## 根因（读码确认）

- 合同 `docs/contracts/presets.md:1` 的三档矩阵（general 无 tool-web / tool-bash）没有全部被 Gate 4 机械校核；回归只会在运行时被硬拒兜住，门禁不会红。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/gate4-probe.ts`
2. 看 general+bash 的 problems 为空、而 sealed+tool-web 有 forbidden。

## 修复方案（候选，未选定）

- 方案 A：给 Gate 4 补上 general 的 forbidden plugin 清单检查（代价：小）。
- 方案 B：把三档矩阵改成数据表，Gate 从同一份表派生（代价：重构）。
- 方案 C：用运行时能力清单反推 gate（代价：复杂）。

## 修好定义

- 值域：cabinet-general 里出现 `dsh-tool-bash`/`dsh-tool-web` 等 `TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-general']` 列出的插件 → Gate 4 报 `cabinet-general: forbidden plugin …`；external/sealed 原判定不变；schedule 等 general 允许的插件不误报。`tests/checks/round3-r7-gates.test.ts` 的 `it('BUG-770 Gate 4 flags a forbidden plugin in cabinet-general')`。
- 表示：给 `TIER_FORBIDDEN_PLUGIN_SLUGS` 增加 cabinet-general 键（web/bash/pwsh/browser-use/session-query/goal）。
- 时序：合成 patch 即测；Gate 4 与运行时 guard 同一清单。
- 相反证据：`tests/checks/round1-retro-gate-variants.test.ts` 的 sealed 断言仍绿。

## 修复落地（2026-12-21）

- 变更：`core/ifc/tool-catalog.ts` 的 `TIER_FORBIDDEN_PLUGIN_SLUGS` 加 cabinet-general 列表；`checks/gates/architecture-boundary.ts` 加 general 的 forbidden 循环。
- 回归：新增 `tests/checks/round3-r7-gates.test.ts` 的 BUG-770 it（修前红 → 修后绿）。
