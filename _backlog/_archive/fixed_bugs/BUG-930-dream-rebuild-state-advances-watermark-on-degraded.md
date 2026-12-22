---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-930：rebuildDreamStateFromDisk 用 degraded 轮次推进 lastSourceFingerprint（绕过 BUG-811）

> 严重级别：P1（状态机回归 / 水位线错进）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

## 抓法
对照 `dream-coordinator.ts:986-991`（`BUG-811`）读码审计 `packages/dsh-smart-assistant/src/core/dream/schema.ts:531-549`。

## 现象与现场证据
- 源码 `schema.ts:531-549`：`const lastTerminal = runs.find(r => r.status === 'completed' || r.status === 'empty')`，未排除 `degraded === true` 轮次。
- `listDreamRuns` 按 `createdAt` 排序而非 `completedAt`，较慢的旧轮次也可能覆盖较新轮次的指纹。

## 根因（读码确认）
- 索引重建路径与主状态更新路径未共享同一“有效完成轮次”谓词。

## 复现
1. 记录一轮 `status: "completed", degraded: true` 的 DREAM run 后触发 `rebuildDreamStateFromDisk`。
2. 确认 `lastSourceFingerprint` 被推进至该降级轮次，静默抑制重试。

## 修复方案（候选，未选定）
- 方案 A：过滤掉 `r.degraded === true` 并按 `completedAt ?? createdAt` 排序选择 `lastTerminal`（代价：极小）。
- 方案 B：为降级完成引入独立终态枚举 `completed_degraded`（代价：需同步 UI 与状态机判断）。

## 修好定义
- 值域：`tests/core/dream-core.spec.ts` — 新建 `run-good` 与更新的 `run-degraded` 验证指纹停在 `fp-good`。
- 表示：经 `typecheck` 修正使用真实字段 `r.result?.degraded`。
- 时序：同上 `it()`。
- 相反证据：既有正常重建索引测试全绿。
