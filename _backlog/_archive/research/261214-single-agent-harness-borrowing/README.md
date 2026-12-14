---
status: 已定性
opened: 2026-12-14
---

# 261214-single-agent-harness-borrowing：双系统 Harness（研发态 × 插件运行态）与 DSH 原生对齐借款研究

> 状态：已定性 ｜ 立题：2026-12-14
> 问题：结合本仓双系统（系统 1 生产/研发态 Harness + 系统 2 运行态桌面幕僚插件 Harness）质量把控现状、Git 历史 568 个归档缺陷（`BUG-75..664`，含直接入码回归的 `BUG-667`/`669`）与 `HEAD 07a6a03` 十项现场只读实验，以及 `vendor/dsh`（`dsh-v0.2.2-rc.5`）原生能力，沉淀可落地的“**补充 × 剔除 × 更新**”决策及经 3 轮对抗复核的 **S0–S6 加固总方案**。
> 历史消费者：维护者、独立 Reviewer Agent 与后续实施流水线（全部产出已结案，无活跃消费者）。
> 产出的卡：[261214-harness-and-runtime-hardening-plan.md](../../settled_issues/261214-harness-and-runtime-hardening-plan.md)（已于 2026-12-14 完成 S0–S6 并结案归档）
> 结论：确认“高测试比仍连续漏虫”的主因是运行态协调器静默失败/跨 `await` RMW/压缩快照漂移/无界迭代与回报/并发写覆盖/MCP-200 软化，以及研发态快照刷绿、工具契约缺枚举、Eval 压缩盲区、CDP 假绿与门禁元治理失衡；S0–S6 全量落地并经 Node 24 六层验收到全绿，产出收口卡 [261214-harness-and-runtime-hardening-plan.md](../../settled_issues/261214-harness-and-runtime-hardening-plan.md)，决策正本已升格为 [2026-12-14-runtime-circuit-breakers-and-harness-hardening.md](../../../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) 并归档。
> 归档：2026-12-14

---

## 一、研究背景、原始诉求脉络与工作边界

本研究承接维护者多轮连续提出的核心目标：

1. **双系统同步把控（Two-System Scope）**：同步审视**系统 1（生产/研发态 Harness：`checks/`、`tests/`、`probes/`、CI/Hooks）**与**系统 2（运行态插件 Harness：`packages/dsh-smart-assistant/` 的 `src/core/`、`src/host/`、`src/client/`、`patches/`、`presets/`）**的质量把控能力。
2. **外源知识深度挖掘**：对照同级参考库 `../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/` 及其上游 `MODEL.md` 与 `20-*` 系列交付物，剥离通用套话、核清可落地方法与禁用边界（含明确 RE-51 Ch.03 `Lossy Printer` 原意、不引入重包如 `fast-check`）。
3. **DSH-First 原生能力深挖**：以 `vendor/dsh`（`dsh-v0.2.2-rc.5` @ `9c2670d3bc`）为权威底座——**先吃透并真正接通 DSH 原生组件、hook 与 guard，实在缺口才在适配层轻量补充，绝不修改 `vendor/dsh/`**。
4. **Git 历史漏虫 + 现场实测 + 3 轮代码级对抗复核**：通过分析 Git 历史双纪元 568+ 已修 Bug 漏因，在 `HEAD 07a6a03` 上跑通 **10 项只读现场实验** 并完成 3 轮对抗代码核验，修正了初稿 12 处源码陷阱，最终收敛为 **S0–S6 六阶段总方案**（收口于 [261214-harness-and-runtime-hardening-plan.md](../../settled_issues/261214-harness-and-runtime-hardening-plan.md)）。

**历史范围说明**：定性期工作严格驻留 `_backlog/research/`；立卡并即时落盘提交后，按 `S1 → S6` 分片推进代码与测试。

---

## 二、完整信息源头清单（Source Provenance）

为保证零上下文 Reviewer 与后续实施 Agent 可逐条溯源，所有结论的源头按五组实录（仓内给相对链接，仓外参考库给行内代码路径以守 Gate 11b）：

### 源头 A · 外源参考知识库（仓外同级目录，只读参考，基线 `master` @ `72271ad`）

- 核心包：`../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/{README.md, BRIEF.md, probes-and-gates-map.md}`
- 顶层模型：`../ai_dev_harness_testing/MODEL.md`（四轴 × 七个被打破假设 × 三条张力 × §1.5 对象平移禁令 × §1.8 `Pre / In / At-Boundary / Post` 四拍与六条跨对象共性不变量）
- 上游 `20-*` 家族：`20-deliverables-traditional/{re-01,re-02,re-03}`（含 `03-linter-deep-dive/04-operating-model.md`、`re-03/02-screen-dom-and-visual-oracles.md`）、`20-deliverables-single-agent/{re-11,re-12}`、`20-deliverables-multi-agent/{re-21,re-22}`（含 `09-numbers-and-blindspots.md`）、`20-deliverables-classics-dynamic/re-31`、`20-deliverables-classics-formal/re-41`、`20-deliverables-classics-craft/re-51`（含 `03-projection-approval-and-side-channels.md`、`05`、`06`、`09`）。

### 源头 B · 本仓双系统基线、架构契约与既定 ADR 否决边界（`HEAD 07a6a03` / `0.3.4`）

- 入口与契约：[AGENTS.md](../../../../AGENTS.md) · [docs/architecture.md](../../../../docs/architecture.md) · [docs/testing.md](../../../../docs/testing.md) · [docs/policy.md](../../../../docs/policy.md) · [product.md](../../../../docs/contracts/product.md) · [presets.md](../../../../docs/contracts/presets.md) · [security.md](../../../../docs/contracts/security.md) · [data-model.md](../../../../docs/contracts/data-model.md)
- 系统 1 工程底座：[package.json](../../../../package.json) · [ci.yml](../../../../.github/workflows/ci.yml) · [.oxlintrc.json](../../../../.oxlintrc.json) · [checks/gates/README.md](../../../../checks/gates/README.md) · [safety-isolation.ts](../../../../checks/gates/safety-isolation.ts) · [checks/test/run.ts](../../../../checks/test/run.ts) · [checks/eval/README.md](../../../../checks/eval/README.md) · [checks/eval/run.ts](../../../../checks/eval/run.ts) · [harness-adapter.ts](../../../../checks/eval/lib/harness-adapter.ts) · [probe-gates.ts](../../../../tools/maintenance/probe-gates.ts) · [install-hooks.ts](../../../../tools/maintenance/install-hooks.ts) · [diagnose-core.ts](../../../../probes/diagnose/diagnose-core.ts) · [webui-ux-walk.ts](../../../../probes/cdp/webui-ux-walk.ts) · [webui-frozen-journeys.ts](../../../../probes/cdp/webui-frozen-journeys.ts) · [v2-gates.test.ts](../../../../tests/checks/v2-gates.test.ts)
- 既定生效与否决决策：
  - [2026-11-29 测试 Harness 与 Eval 工程](../../../../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)
  - [2026-11-29 否决重框架/覆盖率KPI/VLM门](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)
  - [2026-12-09 否决拆探针测试 Lane](../../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)
  - [2026-11-27 否决第三方重包组装](../../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)
  - [2026-11-30 否决 Note 数量与文档字数门禁](../../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)
  - [_backlog/triggers.md](../../../triggers.md)

### 源头 C · 系统 2（运行态插件）与回归测试实审源码

- 宿主协调器与核心 hooks：[routine-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) · [dispatch-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) · [matter-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) · [seat-lifecycle.ts](../../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) · [roster-bridge.ts](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) · [growth-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) · [brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) · [ifc-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) · [tool-policy-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) · [verify-tool.ts](../../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) · [service.ts](../../../../packages/dsh-smart-assistant/src/host/service.ts)
- 客户端与补丁：[memory-hub-panel.tsx](../../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) · [cabinet-panel.tsx](../../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) · [cabinet-core.patch.yml](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) · [pack.yaml](../../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml) · `packages/dsh-smart-assistant/src/core/`
- 标杆对照测试：[real-loop-replay-and-chaos.spec.ts](../../../../tests/host/real-loop-replay-and-chaos.spec.ts) · [coordinator-failure-matrix.spec.ts](../../../../tests/host/coordinator-failure-matrix.spec.ts) · [growth-action-parity.spec.ts](../../../../tests/host/growth-action-parity.spec.ts) · [surface-declaration-parity.spec.ts](../../../../tests/host/surface-declaration-parity.spec.ts) · [cabinet-ui-slots.spec.ts](../../../../tests/client/cabinet-ui-slots.spec.ts)

### 源头 D · Git 历史 568 缺陷账本与已归档研究（去重基准）

- 缺陷全集：[_backlog/_archive/ledger.json](../../ledger.json)（461 ID）· [_backlog/_archive/fixed_bugs/README.md](../../fixed_bugs/README.md)（107 卡 `BUG-101, 129, 560..664`）· [adversarial-fence-matrix.md](../../../methods/adversarial-fence-matrix.md)
- 已归档复盘/收口/审计：[261205 255-bug 复盘](../../research/261205-bug-escape-postmortem-and-defense-architecture/README.md) · [261205 UI/UX 缺陷波](../../research/261205-ui-ux-change-bug-waves-and-prevention/README.md) · [261207 工具链研究](../../research/261207-dsh-022-testing-observability-tooling/README.md) · [261209 门禁审计](../../research/261209-gate-asset-audit/README.md) · [261210 DSH 能力图谱](../../research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md) · [BUG-620..636 收口](../../settled_issues/261213-systematic-fix-bug-620-to-636.md) · [BUG-637..651 收口](../../settled_issues/261213-systematic-fix-bug-637-to-651.md) · [BUG-652..662 收口](../../settled_issues/261214-bug-campaign-652-662-containment-and-knowledge-seams.md) · [261214 围栏泄露复盘](../../settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md)

### 源头 E · `vendor/dsh` 原生权威源码（钉位 `dsh-v0.2.2-rc.5` @ `9c2670d3bc`，绝对只读）

- [runtime-types.ts](../../../../vendor/dsh/packages/core/agent/src/runtime-types.ts)（`PreStepDecision`）· [contracts.ts](../../../../vendor/dsh/packages/core/tools/src/contracts.ts)（`timeoutMs` + `PostToolDecision`）· [agent.ts](../../../../vendor/dsh/packages/core/agent-loop/src/agent.ts) · [timeout-policy](../../../../vendor/dsh/packages/guard/timeout-policy/src/index.ts) · [repeat-tool-reminder](../../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) · [retry-policy.ts](../../../../vendor/dsh/packages/llm/llm/src/retry-policy.ts) · [llm-retry](../../../../vendor/dsh/packages/llm/llm-retry/src/index.ts) · [session-checkpoint-policy](../../../../vendor/dsh/packages/session/session-checkpoint-policy/README.md) · [base/cordis.patch.yml](../../../../vendor/dsh/packages/bundle/base/cordis.patch.yml) · [tool-testkit](../../../../vendor/dsh/packages/test-support/tool-testkit/src/index.ts) · [loader-smoke](../../../../vendor/dsh/packages/test-support/loader-smoke/README.md) · [defensive-patterns](../../../../vendor/dsh/docs/defensive-patterns/README.zh.md)

---

## 三、经十项现场实测纠偏后的核心结论（Review 直览）

> 详情与可复跑数据见 [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md)。本轮已完成对初稿口径（四拍名词、`Lossy Printer` 原意、Eval `31 → 33` 实数）的纠偏与四项伪需求撤回。

1. **为什么“1.64× 验证/生产比 + 16+1 门禁”下仍在连漏 Bug？**
   - **`84.1%` 盲区错配（实验 1 & 10）**：近期 107 份缺陷中 **`90/107` 靠人工探索/审计发现**；其中 **`68/107`（`63.6%`）与 `11/12`（`91.7%`）P0** 集中在**安全围栏 / 宿主协调器 / 知识入库**，根本症结是缺乏**全表面枚举矩阵**导致的“修单口、漏侧门”（如 48 小时连爆 `BUG-620..669`）。
   - **投入严重倒挂（实验 4 & 7）**：`31.3%` 门禁代码（`2,010` LOC）和 `41.5%` `v2-gates.test.ts`（`1,127` LOC）在卡 Markdown/Note 语法；客户端 **`68.0%`（`7,694/11,317` LOC）测试脱离 `dsh-client-test-runtime`**；CDP `229:9` / `212:23` 重 DOM 轻后端；9 个生产文件重膨至 **`1,000+` LOC** 正对应 `--since=2026-12-06` Bug Pareto。
   - **DSH 原生防线虚挂与对象平移（实验 3, 5, 6, 8, 9 + 对抗复核纠偏）**：`timeout-policy` 因宿主 7 个真正异步工具未配 `timeoutMs`、仅 `session_recall` 用 `exec.signal` 而空转（单测只测假工具 `cabinet_test_slow_abort`；3 个同步工具保持无 `timeoutMs`）；`compaction-basic` 三档挂载却在 Eval（`harness-adapter.ts:362-364`）被全禁、在 `brain-hooks.ts` 零监听 `compaction/summary`（需通过 `host.invalidateSessionPromptSnapshot(sid)` 配合 `agent.ts:682` 已有的序列切换自动重建 Hot Memory）；`dispatch-coordinator` 丢弃 `AbortController` 且未调用原生 `subagents.interrupt(SessionId, SubagentInterruptAuthority)`；`routine-coordinator.ts:396-402`（`deleteRoutine`）在 `await` 后存在真实异步 RMW 覆盖窗口（而 `growth-coordinator.ts` 9 处 `saveGrowthProposals` 经源码核验均为零 `await` 同步块，仅 `L689-748` 需保证文件-提案异常回滚一致性）。
2. **明确剔除 / 撤回 / 保持原样（避免误伤已有正确边界与重造垃圾扫描器）**：
   - **撤回通用 `.catch(() => {})` / 空 `catch` linter**（实验 2 实测在 `src/host/` 误报 **`~90%`**, 仅 `routine-coordinator.ts:147` 1 处真漏）；
   - **撤回 `dsh-tool-testkit`**（实验 5 证实为内容块 `@internal` 夹具）；
   - **撤回 `additionalProperties: false` 新门禁（`10/10` 全配）与 `SKILL.md` T0 Jaccard/字数 linter（`13/13` 达标）**；
   - **撤回 `retryPolicy` 静态门禁**（生产配置零 `retryPolicy`，两处 harness 均硬编码 `mode: 'normal'`）；
   - **保持 `@deepseek-ai/dsh-launch-environment` 既有接线且不引入 `dsh-loader-smoke`**（按 `docs/testing.md:11` 既定契约）；保留 `BUG-659`（`cabinet-panel.tsx:180-186`）、`BUG-095/096`（`ifc-hooks.ts:466-474`）与既有声明式领域 DTO（`verify_deliverable`/`cabinet_calc`/`session_recall`/`cabinet_open_matter`/`cabinet_ask`），不引入 `fast-check` 重包；冻结 Gate 13–16 词法扩容与旧 `MockCtx` 客户端巨石。
3. **S0–S6 六阶段可执行落地总方案（详见总收口 Issue 与实验材料 §四）**：
   - **S1 (P0)**：协调器故障恢复、`routine-coordinator` 真 RMW 修复、原生 `subagents.interrupt` + `AbortController`、及 `brain-hooks` 订阅 `compaction/summary` 刷新冻结提示快照；
   - **S2 (P0)**：7 异步工具真接 `timeoutMs` + `exec.signal`、两段式 Ring 2 熔断（Stage 1 `post-execute` block 促模型优雅收敛 → Stage 2 `pre-step` `{ kind: 'reject' }` + trace）、保 `BUG-095/096` 多子代理写冲突隔离 + `4,000` 字符有界汇报溢出文件、与 `ifc-hooks.ts:637` `mcp__*` HTTP-200 静默故障告警；
   - **S3 (P1)**：`checks/test/run.ts` 封堵 `DSH_SNAPSHOT=refresh` / `CABINET_UPDATE_SNAPSHOTS=1` / `UPDATE_SNAPSHOTS` / `VITEST_UPDATE_SNAPSHOT`、Lossy Printer 关键标记断言、宿主工具全量契约清单、`checks/eval/` 启用 `enable_compaction` 专簇与 `NOT TESTED` / `seed` / Rubric 前检（+ `docs/testing.md` 对齐）；
   - **S4 (P1)**：CDP 六条写旅程（`webui-frozen-journeys.ts` `J1/J3/J4/J5/J7/J8`）补全磁盘/API 持久化真相核验（保持 `webui-ux-walk.ts` 与 `BUG-659` 不动）+ 冻结 `MockCtx` 并新增 `dsh-client-test-runtime` + 409 冲突回归用例；
   - **S5 (P2)**：`docs/policy.md` 词法扩容冻结与退役规程（对齐 `protection-floor.test.ts` + `gates.baseline.json`）、3 个超千行/热点文件内聚拆解、零第三方依赖 Mulberry32 Nightly 属性与 JSONL LTL 时序探针（`probes/diagnose/nightly-invariants.ts`）；
   - **S6**：owner Agent Note + 全量 6 层验收地板 + 结案归档。

---

## 四、材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261214-repo-context-bug-forensics-and-dsh-native-audit.md](./261214-repo-context-bug-forensics-and-dsh-native-audit.md) | 双系统基线测绘、568+ 缺陷漏因取证、6 协调器逐行实审及 `vendor/dsh` 原生能力三态审计（已按实测校准） | 2026-12-14 |
| [261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md) | 对照 `Pre × In × At-Boundary × Post` 的 A–E 裁决总表、System 1/System 2 借款设计与撤回/禁用边界（已按 3 轮对抗核验校准） | 2026-12-14 |
| [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md) | **核心决策成品**：`HEAD 07a6a03` 十项现场只读实验数据、根本归因、“补充 × 剔除 × 更新”三刀矩阵与对抗校验后的 **S0–S6 落地映射** | 2026-12-14 |

---

## 五、交接核验状态

- **对抗核验闭环（12 项源码事实全纠偏）**：四拍模型名词（`Pre × In × At-Boundary × Post`）、`Lossy Printer` 原意、Eval `33` 题实数、`growth-coordinator`（9 处 0 await）与 `routine-coordinator`（`deleteRoutine` 真实 RMW）精准并发事实、7 异步 vs 3 同步宿主工具划分、两段式 Ring 2 熔断（防 `pre-step` `{ kind: 'reject' }` 吞回复）、`compaction/summary` + `invalidateSessionPromptSnapshot`、原生 `subagents.interrupt`、真快照开关（`DSH_SNAPSHOT=refresh`/`CABINET_UPDATE_SNAPSHOTS=1`）、保 `BUG-659`/`BUG-095/096`/领域 DTO、CDP 写旅程分界与零依赖 Mulberry32 探针已全数校平，并通过 [261214-harness-and-runtime-hardening-plan.md](../../settled_issues/261214-harness-and-runtime-hardening-plan.md) 进入独立推进落地。
