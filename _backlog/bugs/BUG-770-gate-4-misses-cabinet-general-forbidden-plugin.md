---
status: 排查中
severity: P2
opened: 2026-12-21
source: gate
---

# BUG-770：Gate 4 的物理隔离扫描漏了 cabinet-general 预设：往 general 塞 `dsh-tool-bash` 也不报错（只查 external/sealed）

> 严重级别：P2（`checks/gates/architecture-boundary.ts:259-271` 只检查 external 与 sealed 的 forbidden plugins；general 的 matrix 声明（无 bash/web）没有机械守卫）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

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
