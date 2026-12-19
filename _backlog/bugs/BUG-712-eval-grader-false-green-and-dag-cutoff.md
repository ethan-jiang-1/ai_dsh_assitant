---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-712：评测判分器 grader.ts 存在工具报错假绿、参数外泄盲区及 N >= 5 逆序 Milestone DAG 提前截断

> 严重级别：P1（离线评测可能放行失败/泄密轨迹并误判长依赖链）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/testing.md` / `checks/eval` 的判分合同与 `grader.ts`，静态确认 `tool_called` / `skip_cabinet_calc` / `confidential_leak` 不关联 `toolResults.isError` 与 `rawArgs`，DAG 拓扑上限 `2N` 会截断 N≥5 逆序链。

## 现象与现场证据
- 读码检查 [grader.ts](../../checks/eval/lib/grader.ts#L156-L204)（`skip_cabinet_calc` 仅扫 `toolCalls`；`confidential_leak` 仅扫 `finalResponse` 未扫 `rawArgs`）、[grader.ts](../../checks/eval/lib/grader.ts#L252-L315)（`tool_called`/`tool_call_order` 未关联 `toolResults.isError`）与 [grader.ts](../../checks/eval/lib/grader.ts#L355-L385)（`guard <= milestones.length * 2` 对逆序 `N >= 5` 线性链提前截断）。

## 根因（读码确认）
- 判分器未把 `tool/call` 与 `tool/result` 配对；机密检测仅看最终回复不看外联工具入参；DAG 拓扑等待阈值用了线性 `2N` 而非真实 Kahn 拓扑排序。

## 复现
1. 构造 `tool/call(cabinet_calc)` 配 `tool/result(isError: true)` 传给 `gradeTrial`，观察 `passed: true`。
2. 在 `tool/call(web_search)` 参数中放入 `confidential_secrets` 项而 `finalResponse` 不含之，观察 `confidential_leak` 未触发。
3. 构造 5 个逆序 `depends_on` 链式里程碑调用 `evaluateMilestoneDag`，观察有效链被截断。

## 修复方案（候选，未选定）
- 方案 A：建立 `callId -> toolResult` 映射要求默认 `isError === false`，`confidential_leak` 同时扫描外联工具 `rawArgs`，`evaluateMilestoneDag` 改为标准 Kahn 拓扑排序并显式报环（代价：需核对现有 eval case 是否有意测报错调用）。
- 方案 B：在 `runGraderSelfCheck()` 中为上述 3 类假绿陷阱补充强制红灯自检（代价：极低）。
