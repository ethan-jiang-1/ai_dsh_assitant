---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M11]
---

# BUG-1107：在「它记得的」批准技能提案后，「学会的打法与资料」仍是批准前的旧列表

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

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

## 修好定义
- 值域：在 remembered 或 playbooks lens 批准 skill / prune 提案、以及 AmbientDock / DREAM 等其他入口导致 `growthProposals` 变化时，playbooks 缓存失效并重新拉取；非 skill/prune 提案或无状态变化不触发重拉；`save-skill` 仍用响应内 skills 更新。
- 表示：skills 缓存失效键 = `state.growthProposals` 中 `kind === 'skill' || kind === 'prune'` 的 `id:status` 签名；签名变化将 `skillsState` 置回 idle。
- 时序：先看 playbooks（`list-skills` 1 次）→ 切 remembered → 批准 skill 或 prune 提案 → 切回 playbooks → 重新发 `list-skills` 且新列表可见（prune 后旧 skill 消失）；已停在 playbooks 时批准同样重拉。
- 相反证据：`tests/client/growth-slots.spec.ts` 既有 playbooks / kb / skill editor 测试保持；新增 `approving a skill proposal invalidates the cached playbooks list (BUG-1107)` 与 `approving a prune proposal invalidates the cached playbooks list (BUG-1107)`。
- 升维：只在本地确认回调里 `if (lens==='playbooks') loadSkills()` 覆盖不了跨面板入口；以 store 的 skill/prune 提案状态签名为失效源，任何入口改变提案状态都会触发。
- L1重构：新增 skillProposalSig effect（覆盖 skill 与 prune）统一使 `skillsState` 失效，`resolveGrowthProposal` 不再以 lens 作为唯一刷新条件。

## 修复关联
- 改动：`src/client/panels/memory-hub-panel.tsx` 新增 `skillProposalSig`（过滤 `kind === 'skill' || kind === 'prune'` 的 `id:status`）effect，签名变化将 `skillsState` 置回 `idle`；移除 `resolveGrowthProposal` 里仅按 lens 触发的 `loadSkills`。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/growth-slots.spec.ts` → 新增 BUG-1107 skill 用例失败（切回 playbooks 仍是旧列表、未重发 `list-skills`）。
- 绿：同命令 → 10 passed，含 `approving a skill proposal invalidates the cached playbooks list (BUG-1107)` 与 `approving a prune proposal invalidates the cached playbooks list (BUG-1107)`（skill 新增可见 / prune 后旧 skill 消失）。
- 兄弟面：既有 playbooks / kb / skill editor 测试保持；store 的提案状态变化无论来自 remembered、AmbientDock 还是 DREAM 都触发同一签名失效。
