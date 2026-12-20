---
status: 已结
opened: 2026-12-21
---

# 收口：Round-2 第一轮 · v0.5.0 新面与 Round-1 邻格对抗审计（目标 ≥20 张 P0/P1）

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 27 张缺陷卡已全部修复归档
> 授权：用户 2026-12-21 明示「消化两个 classic 手册 + 看 git 变化 → 计划第一轮 → 抓到至少 20+ 个 P0、P1 的 bug → 直接报 bug，暂时别修」。

**问题与期望结果：** v0.5.0（`c28b607`）刚落地 3-lens 左栏、Role 协作预览、可逆归档与 CJK 召回四个新面，Round-1 的 43 张缺陷卡已清零。期望：用 RE-31（动态验证五重武器）与 RE-51（Tests-as-Data / 约束型 DSL）的战术做一轮合同定向对抗审计，产出 **≥20 张 P0/P1 缺陷卡**（`_backlog/bugs/BUG-NNN`，停 `排查中`，只报不修），并把每张卡的抓法、现场证据、根因、复现写全。

**当前情况：** Round-1 修复收口在 `0f598a0`；`c28b607` 新增 49 文件 +6552/−319（`action-board.tsx`、`role-projection.ts`、`subagent-preview-composer.tsx`、`verify-tool.ts`、`brain-hooks.ts`、`matter-coordinator.ts`、`matters.ts` 等）。活跃缺陷清单为空，Next BUG ID = 714。全仓绿测 945+ 条，Round-1 证明既有门禁抓不到合同邻格。

**未决问题：** 无阻件；审计只写 `_backlog/bugs/` 与卡内证据，不改产品源码。

**下一步：** 按 ## 切片台账 顺序推进；每片独立报卡；收口时跑 `node checks/verify/run.ts --fast`。

## 已知与未决

- ADR 三步找法：已读 `docs/contracts/{product,security,data-model,presets}.md`、`docs/testing.md`、`docs/policy.md`、`_backlog/triggers.md` 与 `notes/implemented|rejected` 相关 owner；红线：`vendor/dsh` 只读、`ui-sidebar` 永不禁用、安全合同不得放松、只报不修。
- 两个 classic 手册：`20-deliverables-classics-dynamic/re-31-dynamic-verification-weapons/` 与 `20-deliverables-classics-craft/re-51-tests-as-data-and-constrained-dsls/`。
- Round-1 复盘教训（`_backlog/_archive/research/261220-round1-remediation-retro/`）：漏出的三类结构空白 = 值域（undefined/null/[]/""/未知枚举/错类型/解析失败）、表示（别名/包装/大小写/全半角/编码）、时序（失败/取消/撤销/重试/重启后的状态与副作用）。本轮把这四轴当成本轮的「发现模板」。

## 本轮战术（RE-31 × RE-51 的投影）

1. **合同定向探索（最高产，Round-1 29/43）**：先读合同/源码，再写临时 tsx PoC 直接调用纯核/路由/投影；只认实跑输出。
2. **差分 / 蜕变（RE-31 Ch.02）**：同一语义的两条路径对拍（服务端 state ↔ 客户端投影、`specialistChildren` ↔ dispatch 派生、`session_recall` 旧路径 ↔ CJK fallback、UI 归档状态 ↔ 落盘）；输入变形后断言守恒律。
3. **PBT（RE-31 Ch.03）**：对纯函数（`role-projection`、`scoreLexicalText`/`extractLexicalSnippet`、`trimMatterRecords`、`isMatterWithinContinuationWindow`、路径围栏）用固定种子生成相邻输入，断言不变量；只留可复现反例。
4. **Fuzzing（RE-31 Ch.04）**：畸形 localStorage 折叠 JSON、matter 记录值域、Unicode 查询（CJK 扩展区/大小写/全角）、长标题截断。
5. **特征快照 / 三臂证明（RE-31 Ch.05）**：新面「声称的 UI 行为」↔ 实际 DOM/状态；修复类问题要求 red→green 可复现，但本轮只报不修。
6. **Tests-as-Data 三轴表（RE-51 Ch.02/03）**：每条发现追问值域 / 表示 / 时序 / 相反证据；同一发现只按根因合并一张卡。
7. **Runner 元验证（RE-51 Ch.05）**：检查测试断言本身能否杀死结构变异（例如测试把「失败项也 close 了」写成期望 → 说明守卫反而把缺陷固化了）。
8. **分诊纪律（RE-31 Ch.06）**：只报有实跑证据的卡；猜测降级为 `（假设）` 且不单独成卡；P0/P1 才进本批目标，P2 另计。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 立卡 + 读手册 + 读 git diff | 已完成 | 本卡；两份 classic digest | RE-31/RE-51 digest 摘要见本卡「本轮战术」；`git show --stat c28b607` |
| S1 三视角看板 / role-projection | 已完成 | `role-projection.ts`、`action-board.tsx`、`sidebar-slots.tsx` 折叠/搜索/拖拽/角色投影 | BUG-720/721/722/738；`runtime/tmp/scratch/round2/client-board/` 探针 |
| S2 可逆归档 / 撤销 / 批量 / 保险箱 | 已完成 | `cards.tsx`、`action-board.tsx`、`brand-and-home.tsx`、`sidebar-slots.tsx` | BUG-715/723/724/735；`runtime/tmp/scratch/round2/probes/batch-partial.spec.ts` + client-board 探针 |
| S3 session_recall 富化 + CJK fallback | 已完成 | `verify-tool.ts`、`core/brain/recall.ts` | BUG-716/717/718/725/732/733/734/736/737；`runtime/tmp/scratch/round2/session-recall/` 6 个 repro |
| S4 归档巩固 / 30d 窗口 / MAX_MATTERS | 已完成 | `brain-hooks.ts`、`matter-coordinator.ts`、`core/roster/matters.ts`、`service.ts` | BUG-714/719/726/727/728/729/730/731/739/740；`runtime/tmp/scratch/round2/archive-host/` probe1–9 |
| S5 角色协作投影 + 只读预览 composer | 已完成 | `subagent-preview-composer.tsx`、`session-views.tsx`、`sidebar-slots.tsx` | BUG-721/722/738（与 S1 同源） |
| S6 Round-1 已修根因的邻格回扫 | 部分完成 | 安全围栏 / 工具策略 / verify / 门禁判分器 | 本轮未出独立 P0/P1（时间用在 v0.5.0 新面）；邻格候选仅 BUG-724（测试假绿），其余留 Round-2 第二轮 |
| S7 报卡收口 + verify | 已完成 | `_backlog/bugs/` 新卡 + README 活跃清单 | 27 张卡 BUG-714–BUG-740（1 P0 + 20 P1 + 6 P2）；`node checks/verify/run.ts --fast` → 16 passed / 1 skipped |

## 收口结果（2026-12-21）

- 新增 27 张缺陷卡：`BUG-714`（P0）+ 20 张 P1（`BUG-715`–`BUG-730`、`BUG-732`–`BUG-735`）+ 6 张 P2（`BUG-731`、`BUG-736`–`BUG-740`）；全部 `status: 排查中`，未修任何源码。
- 最高价值：BUG-714（席位轮转旧章被误判 primary-topic → 旧席私密对话写进主理人 MEMORY.md）；其次 BUG-715/716/717/718/719/722。
- 证据脚本：`runtime/tmp/scratch/round2/{client-board,archive-host,session-recall,probes}/`（scratch，未进库；卡内已内联输出）。
- 注意：审计期间有另一会话的 `261221-sidebar-bento-visual-polish` 改动落在工作树（action-board / board.module.css / role-projection / theme / tests + atlas），本卡未触碰这些源码改动；`docs:atlas` 已按其最新源重生成。行号引用可能随后续编辑漂移。
- 未修、未翻 `修复就绪`；本卡仍 `待落地`，等用户分诊。

## 验收标准

1. `_backlog/bugs/` 至少新增 20 张 `severity: P0|P1` 的 `排查中` 缺陷卡（编号从 `_backlog/bugs/README.md` 的 Next BUG ID 连续取），活跃清单逐行补齐。
2. 每张卡具备：`## 抓法`（实跑命令/脚本或合同对照）、`## 现象与现场证据`（真实输出）、`## 根因（读码确认 / 假设）`、`## 复现`、`## 修复方案（候选，未选定）` ≥2 条。
3. 至少一条发现来自 RE-31 的差分/蜕变/PBT 或 RE-51 的三轴数据表，不是纯读码猜测。
4. `node checks/verify/run.ts --fast` 通过；未修改产品源码（仅 `_backlog/` 与必要证据）。

## 收口结论（2026-12-21）

- 本轮产出 27 张缺陷卡（1 P0 + 20 P1 + 6 P2，`BUG-714`–`BUG-740`）；全部已在 [261221-round2-defect-remediation.md](261221-round2-defect-remediation.md) 中修复并归档到 `_backlog/_archive/fixed_bugs/`。
- 审计证据脚本留 `runtime/tmp/scratch/round2/`（scratch，未入库；卡内已内联输出）。
