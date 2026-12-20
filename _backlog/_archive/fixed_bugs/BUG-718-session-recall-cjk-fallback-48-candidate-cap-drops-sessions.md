---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-718：CJK fallback 固定 48 候选截断 + 桶优先级，静默丢弃「其他会话」与较旧命中

> 严重级别：P1（违反「双通道无损召回」：成熟幕僚台轻易超过 48 个 cabinet 候选，otherSessions 永远排不到，相关会话被静默丢失）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 7/7 绿 · 相关 recall/snapshot suite 61/61 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `lexicalFallbackSessionSearch` 的候选构造（`[...matterTitleMatches, ...cabinetPriority, ...otherSessions].slice(0, MAX_LEXICAL_SCAN_SESSIONS)`），用同一份 listSessions/filterEvents 数据只增减 desk topics 数量做差分。

## 现象与现场证据

- 读码 `src/host/verify-tool.ts:121`（`MAX_LEXICAL_SCAN_SESSIONS = 48`）、:186-218（桶拼接后 `.slice(0, 48)`；`cabinetPriority` 含所有 desk 分话题 / 席位绑定 / retired 席位 / 子代理绑定会话）；`listSessions` 新→旧排序，超出 48 的旧命中与 `otherSessions` 永不扫描；截断无 warn、无 truncated 标记。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts`：
  ```
  [cap] deskTopics=47: hitCount=2 otherFound=true
  [cap] deskTopics=48: hitCount=1 otherFound=false
  ```
  同一份数据只多 1 个分话题，目标 other session 的命中就消失（hitCount 2→1）。
- 该路径的触发条件 `hits.length < maxLimit && queryHasCjk(query)` 在日常 CJK 查询下很常见。

## 根因（读码确认）

- 候选预算被固定 48 硬截断，且排序是「matter 标题命中 → 所有 cabinet 会话 → 其他会话」的桶优先级，不是 score/时间混排；一旦 cabinet 桶 ≥48，`otherSessions` 永远进不了扫描窗。
- `listSessions` 顺序（新→旧）使更旧的相关会话在 `cabinetPriority` 内也被丢。
- 截断静默：没有 warn/truncated 字段，调用方无法知道召回不全。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts`
2. 对照 `deskTopics=47` 与 `deskTopics=48` 两段的 `hitCount` / `otherFound`。
3. 等价最小化：stub `sq.listSessions` 返回 48 个 desk topic 记录 + 1 个目标 session，`filterEvents` 只对目标返回匹配文本 → `session_recall` 命中数为 1（目标缺失）。

## 修复方案（候选，未选定）

- 方案 A：取消固定 48，按 `limit` 候选窗（如 maxLimit×4）并轮询 `otherSessions` 配额；截断时 `warn` 并带 truncated 标记（代价：单次召回成本略升）。
- 方案 B：按 score/时间混排全部候选后再截断（代价：需要先算分，成本集中在 filterEvents 之前）。
- 方案 C：用 provider 层带 text 过滤的扫描替代逐 session 全量 filterEvents（代价：依赖 upstream session-query 新能力）。

## 修好定义

- 值域：deskTopics 47 / 48 / 100 → other-session 仍能被扫到（`tests/host/round2-r4-recall-fallback.spec.ts` 的 `it('BUG-718 …')`）；候选 > 48 时 warn 显式报截断；≤48 不 warn。
- 表示：不适用。
- 时序：不适用。
- 相反证据：既有 `tests/host/ifc-taint-hardening.spec.ts` 的 CJK fallback 测试（matter/topic/external/sealed 命中）仍绿；48 硬上限保留但改为桶间轮转。

## 修复落地（2026-12-21）

- 变更：`verify-tool.ts` 新增 `interleaveBuckets`：matter 标题命中优先，cabinetPriority 与 otherSessions 轮转交错后 slice(48)；截断时 warn 显式报告。
- 回归：`tests/host/round2-r4-recall-fallback.spec.ts` → `it('BUG-718 interleaving lets an other-session hit through a 48-topic cabinet corpus')`。
