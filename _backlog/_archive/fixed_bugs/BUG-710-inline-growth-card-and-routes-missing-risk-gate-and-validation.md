---
status: 已修
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-710：内联 GrowthProposalCard 缺失二次风险确认与涉密标签，且成长路由 resolve 透传未校验 edits 并漏转 allowedActions

> 严重级别：P1（外源/涉密提案一键直达生效且接口输入校验与契约不一致）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/product.md` 的确认流合同与 `growth-slots.tsx` / `growth-routes.ts`，静态确认内联卡片缺二次风险确认/涉密标签，路由 `resolve` 未校验 `edits` 且漏转 `allowedActions`（`toGrowthProposalViews`）。

## 现象与现场证据
- 读码检查 [growth-slots.tsx](../../packages/dsh-smart-assistant/src/client/conversation/growth-slots.tsx#L60-L112)：未渲染 `confidentialContext` 标签，对 `untrustedContext`/`confidentialContext` 待确认提案主按钮一键直接提交 `confirm`。
- 读码检查 [growth-routes.ts](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L81-L95) 与 [growth-routes.ts](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L134)：`edits` 未做运行时字段校验直接强转类型透传；返回裸 `GrowthProposalRecord[]` 而非 `toGrowthProposalViews(...)`（丢失 `allowedActions`）。

## 根因（读码确认）
- 内联卡片未复用面板级风险二次确认门控；成长路由缺少统一 DTO 运行时校验与视图映射封装。

## 复现
1. 渲染带 `untrustedContext: true, confidentialContext: true` 的 `GrowthProposalCard`，观察无涉密标签且单击即提交。
2. 向 `/api/cabinet.growth` 提交 `{ action: "resolve", id, decision: "confirm", edits: { title: 123, classification: "invalid" } }`，观察未做字段拦截且响应缺少 `allowedActions`。

## 修复方案（候选，未选定）
- 方案 A：内联卡片补显 `confidentialContext` 徽章并复用二次风险确认；`growth-routes.ts` 增加 `edits` 运行时白名单校验并统一调用 `toGrowthProposalViews(...)`（代价：极低）。
- 方案 B：同时在服务端 `resolve` 对 `untrustedContext || confidentialContext` 强制要求 `body.confirmRisk === true`（代价：前后端同步增加确认字段，但实现纵深防御）。

## 修好定义

1. GrowthProposalCard 显示 confidentialContext 标签；untrusted/confidential 提案须二次点击确认后才 confirm。
2. growth-routes resolve 运行时白名单校验 edits（未知键/错类型 → 400），record/growthProposals 用 toGrowthProposalViews 输出 allowedActions（distill 分支同样）。
3. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/client/conversation/growth-slots.tsx` GrowthProposalCard 增涉密标签 + `riskArm` 二次确认（untrusted/confidential 首次点击不提交）；`src/host/routes/growth-routes.ts` 增 `parseGrowthEdits` 运行时白名单/类型校验，resolve 与 distill 响应用 `toGrowthProposalViews` 输出 allowedActions。
- 回归：`tests/client/v6-growth-slots.spec.ts` BUG-710（涉密标签 + 首次无 resolve 请求）；`tests/host/v6-slice2-growth-coordinator.spec.ts` 增 invalid/unknown edits 400 与 record/growthProposals.allowedActions 断言。
