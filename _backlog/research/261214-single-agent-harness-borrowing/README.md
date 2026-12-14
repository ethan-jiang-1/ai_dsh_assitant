---
status: 调研中
opened: 2026-12-14
---

# 261214-single-agent-harness-borrowing：双系统 Harness（研发态 × 插件运行态）与 DSH 原生对齐借款研究

> 状态：调研中 ｜ 立题：2026-12-14
> 问题：结合本仓双系统（系统 1 生产/研发态 Harness + 系统 2 运行态桌面幕僚插件 Harness）质量把控现状、Git 历史 568 个已修缺陷（`BUG-75..664`）漏因，以及 `vendor/dsh`（`dsh-v0.2.2-rc.5`）原生已有能力，系统评估可从外源 `single-agent-engineering` 知识包及上游交付物借鉴哪些方案、优先解锁哪些 DSH 原生资产，以及明确拒借哪些路线。
> 消费者：下一位执行独立 Review 的 Agent，以及后续审定 `checks/`、`tests/`、`probes/` 与 `packages/dsh-smart-assistant/src/{host,core}/` 演进优先级并决定拆卡立项的维护者。
> 产出的卡：—（本轮只做研究，待另一位 Agent 独立 Review 及维护者拍板后再按需立卡）

---

## 一、研究背景、原始诉求脉络与工作边界

本研究承接维护者多轮叠加的四个核心问题，构成同一研究边界：

1. **双系统同步把控（Two-System Scope）**：不仅审视**系统 1（生产/研发态 Harness：`checks/`、`tests/`、`probes/`、CI/Hooks）**如何卡控仓库交付质量，还要审视它生产出的**系统 2（运行态插件 Harness：`packages/dsh-smart-assistant/` 的 `src/core/`、`src/host/`、`src/client/`、`patches/`、`presets/`）**在用户真实会话中如何守住安全、隔离、连续性与可靠性。
2. **外源知识深度挖掘**：精读并拆解同级参考库 `../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/` 及其上游 `MODEL.md` 与 `20-*` 系列交付物，识别可落地做法与明确禁用边界。
3. **DSH-First 原生挖掘优先**：结合 `vendor/dsh`（`dsh-v0.2.2-rc.5` @ `9c2670d3bc`）既有组件、hook、testkit、guard 与流程深挖潜力——**优先把 DSH 原生已有手段吃干榨净，实在缺口才在本仓适配层轻量补充，严禁越界修改 `vendor/dsh/`**。
4. **Git 历史漏虫取证启发**：结合仓库演进史上 568 个已修 Bug（含多个波次的逃逸复盘），追问“为什么在 `1.64×` 验证/生产比和 16+1 门禁下仍然持续漏虫”，让借鉴结论直接瞄准真实盲区而非纸上谈兵。

**范围约束（硬边界）**：本轮产物**严格限定在 `_backlog/research/` 目录下**（本专题目录 + [_backlog/research/README.md](../README.md) 索引行），不修改任何源码、门禁、`notes/`、`_backlog/issues/`、`_backlog/bugs/` 或 `vendor/dsh/`。

---

## 二、完整信息源头清单（Source Provenance）

为方便下一位独立 Review Agent 从零上下文直接追溯每一条判断的原始依据，全部源头按以下五组实录列出（仓内一律给出相对链接，仓外参考库与目录清单以行内代码路径标注，避免本机绝对路径污染 Gate 11b）：

### 源头 A · 外源参考知识库（仓外同级目录，只读参考，基线 `master` @ `72271ad`）

- 入口知识包（3 份核心文档）：
  - `../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/README.md`
  - `../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/BRIEF.md`
  - `../ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/probes-and-gates-map.md`
- 顶层方法论模型：
  - `../ai_dev_harness_testing/MODEL.md`（四轴 × 七个被打破假设 × 三条张力 × §1.5 对象平移禁令 × §1.8 `Pre / In / At-Boundary / Post` 六条跨对象共性不变量）
- `single-agent-engineering/README.md` 索引指向的上游 `20-*` 交付物族群：
  - 确定性四拍、Linter 与 Browser/GUI：`../ai_dev_harness_testing/20-deliverables-traditional/re-01-test-strategy/`、`re-02-harness-engineering/`（含 `03-linter-deep-dive/`）、`re-03-e2e-and-exploratory/`
  - 单体离线 Eval 与长程运行态契约：`../ai_dev_harness_testing/20-deliverables-single-agent/re-11-agent-eval-engineering/`、`re-12-agent-runtime-contracts-and-simulation-testing/`（含七道运行时门禁与 `SkillTriage` / `Compact-Bench` / `ARCBench` / `CompAct-Bench` / `AgenticRV` / `Oathpost`）
  - 单环边界梯、混沌与硬件熔断：`../ai_dev_harness_testing/20-deliverables-multi-agent/re-21-multi-agent-orchestration-and-resilience-testing/`（Ch.01 单体天花板 & `L0→L4` 梯、Ch.03 协议混沌、Ch.04 框架暗坑、Ch.05 `$0` Cut-Point 重放、Ch.06 零 LLM 硬熔断）、`re-22-cross-boundary-interop-hitl-and-load-testing/`（Ch.01）
  - 经典动态武器、形式化核查与 Tests-as-Data：`../ai_dev_harness_testing/20-deliverables-classics-dynamic/re-31-dynamic-verification-weapons/`、`../ai_dev_harness_testing/20-deliverables-classics-formal/re-41-formal-sim-and-analysis/`、`../ai_dev_harness_testing/20-deliverables-classics-craft/re-51-tests-as-data-and-constrained-dsls/`

### 源头 B · 本仓双系统基线、架构契约与既定 ADR 否决边界（基线 `HEAD 9c06b76` / `0.3.4`）

- 入口与契约：[AGENTS.md](../../../AGENTS.md) · [docs/architecture.md](../../../docs/architecture.md) · [docs/testing.md](../../../docs/testing.md) · [docs/policy.md](../../../docs/policy.md) · [product.md](../../../docs/contracts/product.md) · [presets.md](../../../docs/contracts/presets.md) · [security.md](../../../docs/contracts/security.md) · [data-model.md](../../../docs/contracts/data-model.md)
- 系统 1 工程配置与检验底座：[package.json](../../../package.json) · [ci.yml](../../../.github/workflows/ci.yml) · [.oxlintrc.json](../../../.oxlintrc.json) · [checks/gates/README.md](../../../checks/gates/README.md) · [checks/test/run.ts](../../../checks/test/run.ts) · [checks/eval/README.md](../../../checks/eval/README.md) · [checks/eval/run.ts](../../../checks/eval/run.ts) · [harness-adapter.ts](../../../checks/eval/lib/harness-adapter.ts) · [probe-gates.ts](../../../tools/maintenance/probe-gates.ts) · [install-hooks.ts](../../../tools/maintenance/install-hooks.ts) · [diagnose-core.ts](../../../probes/diagnose/diagnose-core.ts)
- 既定生效与否决决策（避让红线）：
  - [2026-11-29 测试 Harness 与 Eval 工程](../../../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)
  - [2026-11-29 否决重框架/覆盖率KPI/VLM门](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)
  - [2026-12-09 否决拆探针测试 Lane](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)
  - [2026-11-27 否决第三方重包组装](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)
  - [2026-11-30 否决 Note 数量与文档字数门禁](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)
  - [_backlog/triggers.md](../../triggers.md)

### 源头 C · 系统 2（运行态插件）实审源码

- 六个宿主协调器与核心接入层：
  - [routine-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) · [dispatch-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) · [matter-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) · [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) · [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) · [growth-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts)
  - [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) · [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) · [tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) · [skill-provider.ts](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) · [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts)
- 预设补丁、默认蓝图与零依赖纯核：
  - [cabinet-core.patch.yml](../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) · [pack.yaml](../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)
  - `packages/dsh-smart-assistant/src/core/`（`ifc/` · `verify/` · `growth/` · `safety/` · `brain/` · `roster/` · `knowledge/`）

### 源头 D · Git 历史 568 缺陷账本与已归档研究（去重基准）

- 缺陷全集与分类账（2026-11-28 → 2026-12-14，配合 `git log --grep='BUG-'`）：
  - [_backlog/_archive/ledger.json](../../_archive/ledger.json)（`epoch-001`，461 个已修 ID：`[75..100, 102..128, 130..321, 344..559]`）
  - [_backlog/_archive/fixed_bugs/README.md](../../_archive/fixed_bugs/README.md)（目录共 107 份卡：`BUG-101`、`BUG-129`、`BUG-560..664`）
  - [adversarial-fence-matrix.md](../../methods/adversarial-fence-matrix.md)
- 已归档历史复盘与工具研判（防止重复建设或忽视既有二阶诊断）：
  - [261205-bug-escape-postmortem-and-defense-architecture](../../_archive/research/261205-bug-escape-postmortem-and-defense-architecture/README.md)（含 [二阶 Owner 复盘](../../_archive/research/261205-bug-escape-postmortem-and-defense-architecture/261205-owner-second-order-diagnosis.md)：对 255 缺陷、循环自证陷阱与上帝对象的深度诊断）
  - [261205-ui-ux-change-bug-waves-and-prevention](../../_archive/research/261205-ui-ux-change-bug-waves-and-prevention/README.md)（UI/UX 缺陷波与真接缝方案）
  - [261207-dsh-022-testing-observability-tooling](../../_archive/research/261207-dsh-022-testing-observability-tooling/README.md)（含 [差距分析](../../_archive/research/261207-dsh-022-testing-observability-tooling/261207-dsh-022-tooling-gap-and-adoption-study.md)）
  - [261209-gate-asset-audit](../../_archive/research/261209-gate-asset-audit/README.md)（FAQ 32 与门禁资产审计，明确 G1–G4 缺口与分拆否决证据）
  - [261210 DSH 原生能力图谱](../../_archive/research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md)
  - [261214 围栏泄露复盘](../../_archive/settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md) 与 [261214b 残余围栏衍生资产](../../_archive/settled_issues/261214b-residual-fence-gaps-and-derived-assets.md)

### 源头 E · `vendor/dsh` 原生权威源码（钉位 `dsh-v0.2.2-rc.5` @ `9c2670d3bc`，绝对只读）

- 核心运行与防呆源码：
  - [agent-loop/src/agent.ts](../../../vendor/dsh/packages/core/agent-loop/src/agent.ts) · [timeout-policy/src/index.ts](../../../vendor/dsh/packages/guard/timeout-policy/src/index.ts) · [repeat-tool-reminder/src/index.ts](../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) · [compaction-basic/src/index.ts](../../../vendor/dsh/packages/compaction/compaction-basic/src/index.ts) · [base/cordis.patch.yml](../../../vendor/dsh/packages/bundle/base/cordis.patch.yml) · [tool-testkit/README.md](../../../vendor/dsh/packages/test-support/tool-testkit/README.md) · [defensive-patterns/README.zh.md](../../../vendor/dsh/docs/defensive-patterns/README.zh.md)
- 待进一步排查的原生包家族与脚本目录：
  - `vendor/dsh/packages/test-support/`（`llm-replay`、`agent-loop-testkit`、`session-snapshot`、`tool-testkit`、`loader-smoke`、`client-runtime`、`llm-mock-server`、`remote-mock`）
  - `vendor/dsh/packages/compaction/`（`compaction`、`compaction-basic`、`compaction-image-offload`、`compaction-tool-result-pruner`、`command-compact`）
  - `vendor/dsh/packages/guard/`、`mcp/`、`subagent/`、`hooks/`、`sandbox/`、`session/`（含 `session-telemetry-otel`、`session-log-export`、`session-query`）
  - `vendor/dsh/packages/experimental/`（含 `inspector`、`session-inspector`、`auto-review`、`hooks-claude-code`、`hooks-codex` 等）
  - `vendor/dsh/scripts/`（如 `change-scope.ts`、`verify-skill-invocation-metadata.ts`、`coverage-fork-diagnostics.ts`、`test-fixture-cleanup.ts`）

---

## 三、核心研究问题与初步结论摘要（待独立 Review）

1. **双系统实情是什么**：System 1（`69,880` 行验证/治理面）与 System 2（`42,604` 行运行态插件）现有防线与既定 [notes/rejected/](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 否决红线各在哪里？
2. **为什么仍漏出 568 个缺陷**：`1.64×` 验证/生产代码比下，究竟哪些结构性盲区（协调器吞错/降级回退主席、悬空异步 `AbortController`、共享 `deskDir` 并发写、`compaction` 失明、MCP 参数键/HTTP-200 语义缝隙、先写副作用后落盘）持续逃逸？
3. **DSH 原生能先吃透多少**：`vendor/dsh` 与 root `devDependencies` 里哪些原生机制/测试资产已经存在（可零改动解锁）或半沉睡，无需重造轮子或破坏只读边界？
4. **外源知识库怎么筛**：面对 `ai_dev_harness_testing` 的 `single-agent-engineering` 与 `MODEL.md` / `RE-01..51`，逐条划分 `A·原生解锁` / `B·轻量补齐` / `C·夜间试点` / `D·已达标` / `E·明确不借`。

初步结论摘要（待复核）：
- **第一优先级不是装新框架，而是“解锁 DSH 原生能力 + 修 6 个协调器结构缺陷”**：`@deepseek-ai/dsh-llm-replay` Cut-Point 重放、`agent/pre-step` `{ kind: 'reject' }`、`compaction/summary` 事件、`guard/timeout-policy`、`dsh-session-snapshot`、`dsh-session-log-export` 均已就绪；先接管原生资产，再在宿主/纯核补薄层。
- **严谨避让 9 项已否决/负收益路线**：不引第三方重型 Eval 框架、不设 PR 覆盖率/VLM 硬卡口、不把高误报 PBT/扫描器直接设成 PR 阻断、不用软提示替代 `ifc-hooks` 物理边界、严禁改动只读 `vendor/dsh/`。

---

## 四、材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261214-repo-context-bug-forensics-and-dsh-native-audit.md](./261214-repo-context-bug-forensics-and-dsh-native-audit.md) | 双系统基线测绘、568 缺陷 6 类漏因取证、6 协调器逐行实审及 `vendor/dsh` 原生能力三态审计 | 2026-12-14 |
| [261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md) | 对照 `single-agent-engineering` 与 `RE-01..51` 的四拍 A–E 裁决总表、System 1 十大借鉴、System 2 八大加固、九项禁用边界与 P0/P1/P2 建议 | 2026-12-14 |

---

## 五、给下一位 Review Agent 的交接上下文与重点复核清单

> **诚实披露上下文背景**：以下两份材料是在多轮增量需求输入与会话上下文压缩（compaction）后成稿的；虽已做过基线与源码校验，仍建议独立 Reviewer 直接对照上节 **源头 A–E** 原文做以下六项批判性复核：

1. **外源一手口径逐字核验（防压缩转述漂移）**：
   - 请直接对照 `../ai_dev_harness_testing/MODEL.md`（§1.8）与 `40-for-coding-agents/single-agent-engineering/BRIEF.md`，核查**四拍框架名词与定义**：材料 2 表二使用了 `Build / Constrain / Verify / Defend` 分拍，而外源最新原文明确采用 **`Pre 前馈约束 × In 环内信号与隔离 × At-Boundary 门禁/资产/Eval × Post 熔断与演进`**；
   - 核查 **Lossy Printer** 在 `BRIEF.md`（状态 D）与 `RE-51 Ch.03` 的原始定义（测试序列化器漏打印关键状态字段导致回归隐形），检查材料 2 `S1-08` 是否把概念外延泛化到了提示词截断预览；
   - 核查材料 2 中引用的 `RE-01..51` 分母/论文编号/百分点数据是否与各自原始章节逐字一致。
2. **被材料初稿漏切或偏薄的 `single-agent-engineering` 高信号维度**：
   - **多写者边界定位（`L2 → L3`）**：`single-agent-engineering/README.md` 与 `RE-21` 明确区分“单环 + 1–2 个窄只读子代理（`L2`）”与“共享可写空间/多写者编排（`L3`）”；本仓多席位共享 `host.deskDir` 实质涉及哪一层、是否还需同步参照 `../ai_dev_harness_testing/40-for-coding-agents/multi-agent-system/`？
   - **Browser / GUI 操作面（`RE-03 Ch.01–06`）**：本仓既有 [src/client/](../../../packages/dsh-smart-assistant/src/client/) 又有 `probes/cdp/`（`12` 条冻结旅程 + `walk:dirty`），目前两份材料对 `RE-03` 视觉/DOM 四重盲区、自愈放水（`03-self-healing`）、Browser 隔离（`04-browser`）对照明显偏薄；
   - **三域物理隔离 & 反写码 Agent 绕过（`RE-51 Ch.05` / `RE-01 Ch.04,07` / `RE-02 Ch.05`）**：如何物理防写码 Agent 改松测试/删测/消警/利用 `hooks` 洗白、是否值得设仓外或只读 Holdout 场景；
   - **Linter 运行模型与退役机制（`RE-02/03-linter-deep-dive/02–04`）**，以及 **双语/延迟披露对抗与 DDOR 最小过度拒答短语（`RE-12 Ch.03–04`、`RE-41 Ch.05`）** 是否适用于本仓多语言场景与安全误拒调优。
3. **历史 568 缺陷纵向演变 vs 当前 `HEAD` 潜伏风险分离**：
   - 复核 [261205-bug-escape-postmortem-and-defense-architecture](../../_archive/research/261205-bug-escape-postmortem-and-defense-architecture/README.md)（`BUG-118..394`、`255` 缺陷的“上帝对象 `roster-bridge`/`cabinet-routes`、补丁跑步机、循环自证陷阱”二阶诊断）与 [261209-gate-asset-audit](../../_archive/research/261209-gate-asset-audit/README.md)，辨析哪些根因已被前期治理闭环，哪些（如协调器吞错、上帝对象回归、`0/105` 探索漏检）仍在当前 `HEAD` 持续复发。
4. **`vendor/dsh` 遗漏原生组件盘点**：
   - 重点复查 `vendor/dsh/packages/` 下未列入材料 1 表 3-A/3-B 的包能否直接复用：例如 `compaction/compaction-tool-result-pruner`、`compaction/compaction-image-offload`、`session/session-telemetry-otel`、`guard/` 与 `hooks/`、`sandbox/`、`test-support/loader-smoke`、`experimental/session-inspector`、`experimental/auto-review`，以及 `vendor/dsh/scripts/` 的门禁借鉴边界。
5. **材料 1 代码行号与源码事实复核**：
   - 对照当前 `HEAD` 复核材料 1 第二节逐行引用的 6 个协调器、`brain-hooks.ts`、`ifc-hooks.ts`、`service.ts`、`checks/eval/lib/harness-adapter.ts` 的精确行号与真实控制流（排除过度归因或漏看上下文保护分支）。
6. **去重与立卡前裁决**：
   - 对比 [261207-dsh-022-testing-observability-tooling](../../_archive/research/261207-dsh-022-testing-observability-tooling/README.md)、[261209-gate-asset-audit](../../_archive/research/261209-gate-asset-audit/README.md) 与 [261210-customization-and-package-seam](../../_archive/research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md)，剔除已落地/已否决重叠项，收拢为可向维护者呈批的净增量方案。
