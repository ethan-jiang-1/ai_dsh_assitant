---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-710：内联 GrowthProposalCard 缺失二次风险确认与涉密标签，且成长路由 resolve 透传未校验 edits 并漏转 allowedActions

> 严重级别：P1（外源/涉密提案一键直达生效且接口输入校验与契约不一致）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
