---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-292：`handlePostSeat` 改停用席位档位泄漏在存会话且无效参数错报 `409`；`/api/cabinet.file` 无大小上限、`/source` 把 `403/400` 吞为 `404`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（路由错误码与并发/资源清理细节缺口：停用席位换档不归档旧会话、非改档降权不检忙碌、`USER.md` 允许百兆写入、越界读取报 404）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L616-L621) 修改 `disabled: true` 席位的 `preset` 时只清掉 `cabinet.yaml` 的 `currentSessionId`，从不归档原会话；非改档修改 `clearance`/`authorizedDirs` 时跳过第 610 行忙碌检验；且未先跑 `seatCandidateRejection` 致使校验出错落入第 661 行返 `409`。
2. 第 712–716 行对非 `MEMORY.md` 脑文件零体积校验；第 897 与 933 行把 `errorCode: 'escaped'`/`'invalid'` 统一按 HTTP `404` 返回。

## 根因（读码确认）

- `update` 与 `create`/`clone` 校验分支不一致；路由状态码映射过于粗暴。

## 复现

1. 编辑 `chief` 之外某已停用且带有旧会话的席位改换 `preset`，观察工作区旧会话成为孤儿；或带空 `roleSummary` 调 `update` 收到 `409` 而非 `400`。
2. 请求 `GET /api/cabinet.source?target=../../etc/passwd`，观察 HTTP 状态为 `404`（含 `errorCode: 'invalid'`）。

## 修复方案（候选，未选定）

- **方案 A**：`update` 与 `create`/`clone` 共用前置 `seatCandidateRejection` 返 `400`；停用席位清 `currentSessionId` 时显式归档旧会话及日程；`clearance`/目录降权补忙碌检查；脑文件加合理大小上限并区分 `400`/`403`/`404` 状态码。
- **方案 B**：保持错误响应结构不变，仅修正状态码与清理孤儿会话（代价：客户端错误提示需兼容 400/403）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
