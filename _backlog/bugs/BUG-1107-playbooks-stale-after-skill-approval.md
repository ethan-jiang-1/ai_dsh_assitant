---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M11]
---

# BUG-1107：在「它记得的」批准技能提案后，「学会的打法与资料」仍是批准前的旧列表

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `memory-hub-panel.tsx:133-146` 的 `loadSkills` / effect，`:487-509` 的 growth confirm 路径；`skillsState` 仅在进入 playbooks 时 idle→loading→ready。

- 2026-12-27 真浏览器复核：seed 一条 kind=skill 的 pending growth proposal（skillSlug e2e-skill-probe）→ 先看 playbooks（13 条，无该 slug）→ 回 remembered 点「批准并生效」→ state 变 applied → 再切 playbooks：仍是 13 条、无 e2e-skill-probe（未刷新）。

## 最早可拦截层
- 层：client happy-dom：挂 Memory Hub，先切 playbooks 让 `list-skills` 返回旧列表 → 回 remembered → 批准一个 skill growth proposal（假 store 更新 growthProposals）→ 再切 playbooks，断言发出的 list-skills 重新拉并出现新 skill。

## 现象与现场证据
- `memory-hub-panel.tsx:146`：`useEffect(() => { if (lens === 'playbooks' && skillsState === 'idle') loadSkills() }, [lens, skillsState])`；`skillsState` 变 `ready` 后再也不会回 `idle`。
- confirm 路径 `:503`/`:707` 只 `if (lens === 'playbooks') loadSkills()`；在「它记得的」批准一个 `kind:skill` 提案时 lens 不是 playbooks → 不刷新。
- 后果：批准成功（提案变 applied）→ 切到「学会的打法与资料」看到的还是批准前的 skill 列表（新打法没出现），只有整页刷新（或再点顶部刷新）才会好。

## 根因（读码确认 / 假设）
`skillsState` 只有 `idle` 时才加载，成为 `ready` 后不失效；批准 skill 提案的路径只在当前 lens 是 playbooks 时 loadSkills。

## 复现
1. 记忆 → 「学会的打法与资料」看一眼列表（让 skillsState=ready）。
2. 切回「它记得的」→ 找一条待确认的 skill 能力建议 → 点「批准并生效」。
3. 切回「学会的打法与资料」：列表没变，新 skill 不在；期望应已出现。
4. 刷新页面再进 → 新 skill 出现。

## 修复方案（候选，未选定）
- 方案 A（最小）：growth 提案状态变化（或确认成功后）无条件 `loadSkills()`（或 setSkillsState('idle') 使它下次进入时重拉）。
- 方案 B：skillsState 的失效键包含 `growthProposals` 签名/状态变化。
- 需一起处理从 AmbientDock / DREAM 批准 skill 的同类入口。
