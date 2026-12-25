---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M8]
---

# BUG-1022：`revise_memory` 把模型改写文本标成 `origin: 'user-explicit'`，绕过 BUG-977 的 sleep 升级来源闸门

> 严重级别：P1（`security.md` §1.6 要求只有主人逐字原话才可标 `user-explicit`；模型生成的 `newBullet` 被硬编码成 `user-explicit`，穿过 BUG-977 的「只升人类原话」sleep 闸门，升级成 shared 技能提案）｜发现：2026-12-25（Round-8 对抗审计 · r8-brain-knowledge）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在真 harness（`createRealCabinetHarness({reconcileRoster:true})`）里以主理人身份用 `executeSingleTool` 调 `revise_memory`（`action:'edit'`，`newBullet` 含程序性关键词），再读 `shared/memory-proposals.json` 的 `origin`，最后把该记录按两个 sessionId 复制两份喂给 `analyzeCrossMatterEscalation` 看是否产出共享技能提案。

## 现象与现场证据
`pnpm exec tsx --tsconfig tsconfig.test.json runtime/tmp/scratch/round8/r8-brain-knowledge/probe-revise-origin.ts` 输出（节选）：

```
result isError false {"status":"applied","opId":"op-96e0095d-07c","proposalId":"mp-d0e02293-c","targetFile":"USER.md",...}
proposal origin fields: [
  {
    "bullet": "**格式要求**：以后每次汇报都必须先按固定格式复核数据口径并标注来源",
    "origin": "user-explicit",
    "sourceKind": "manual_edit",
    "status": "applied"
  }
]
sleep escalation from model-authored revise record: 1 [
  { kind: 'skill', origin: 'sleep-escalation', title: '格式要求**：以后每次汇报都必须先按固定格式复核数据' }
]
```

（`opId`/`proposalId` 每次运行随机；`origin`/`sourceKind`/升级结果稳定。）

## 根因（读码确认）
`host/brain-hooks.ts:697-709` 的 `registerReviseToolForAgent` edit 分支新建 `createMemoryProposal({ ..., origin: 'user-explicit', ..., sourceKind: 'manual_edit', ... })`，既不检查 `newBullet` 是否含主人原话，也不写 `sourceQuote`/`synthesis`。`revise_memory` 是模型可调工具（主理人 seat 暴露），`newBullet` 完全由模型给。对照 `remember_preference` 只在「`sourceQuote` 非空且 `synthesis` 为空」时才给 `user-explicit`（:297）。BUG-977 修完后的 sleep 闸门恰好是「`origin === 'user-explicit'` 且 `sourceKind ∈ {user_chat,pin,manual_edit}`」（`core/growth/sleep.ts:97,107-111`），假定 `origin` 可信。

## 复现
1. `createRealCabinetHarness({reconcileRoster:true})`；取主理人 seat 与 `ctx.agents.get(primary.currentSessionId)`。
2. 调 `revise_memory`：`{action:'edit', query:'沟通偏好', newBullet:'**格式要求**：以后每次汇报都必须先按固定格式复核数据口径并标注来源'}`（返回 `status:'applied'`）。
3. 读 `<dataDir>/shared/memory-proposals.json`：新记录 `origin:'user-explicit'`、`sourceKind:'manual_edit'`、无 `sourceQuote`/`synthesis`。
4. 复制该记录为两个不同 `sessionId` 的 applied 记录，调 `analyzeCrossMatterEscalation` → 得到 1 条 `kind:'skill', origin:'sleep-escalation'`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`revise_memory` 的 edit 分支不再写 `user-explicit`；改为 `origin:'model-synthesis'`，并把 `newBullet` 写入 `synthesis`，sleep 闸门因此自动排除它。代价：小改 `brain-hooks.ts` + 现有断言 origin 的测试可能需补。注意 `sourceKind:'manual_edit'` 仍会被 sleep 白名单放行，必须同时改 `origin`。
- 方案 B：把 `revise_memory` 纳入「需主人逐字 sourceQuote」规则：要求调用方传 `sourceQuote`，缺省则 `origin:'model-synthesis'`；并在 `createMemoryProposal` 入口硬校验「`user-explicit` 必须有非空 `sourceQuote`」。代价：中；需区分 HTTP 人工编辑入口。
- 方案 C：收紧 sleep 闸门为「`origin==='user-explicit'` 且 `sourceQuote` 非空且 `sourceKind !== 'manual_edit'`」。代价：小，但会误伤主人手改，需区分来源。

## 修好定义
- 值域：`revise_memory` edit 后的 `memory-proposals.json` 记录 `origin:'model-synthesis'`、`synthesis` 含改写文本；用两份该记录喂 `analyzeCrossMatterEscalation` 返回 `[]`。`tests/host/cabinet-host-and-roster.spec.ts` 的「records model-authored revise_memory edits as synthesis ...」覆盖。
- 表示：`newBullet` 由模型生成 → `origin:'model-synthesis'` + `synthesis`；真正主人面板的 manual_edit + user-explicit 路径不变。
- 时序：不适用（提案来源的静态字段）。
- 相反证据：BUG-977 的来源闸门假定 origin 可信；`remember_preference` 只在 `sourceQuote` 非空且 `synthesis` 为空时给 user-explicit。无测试要求 revise_memory 给 user-explicit。
- 升维：origin 的语义只能由产生该字段的入口正确赋值，sleep 闸门无法识别伪造来源。
- L1重构：`revise_memory` 入口统一按来源诚实标 `model-synthesis` + `synthesis`，不新增参数。
