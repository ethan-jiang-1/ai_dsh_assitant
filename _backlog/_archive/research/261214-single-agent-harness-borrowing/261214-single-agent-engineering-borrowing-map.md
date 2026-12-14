---
topic: 261214-single-agent-harness-borrowing
intent: 对照 ai_dev_harness_testing（single-agent-engineering 主线及 MODEL.md / RE-01..51 上游交付物）与 DSH 原生能力，逐项评估生产态 Harness 与运行态插件 Harness 可借鉴方案、已证伪撤回项与禁用边界
opened: 2026-12-14
source_knowledge: ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/{README,BRIEF,probes-and-gates-map}.md & MODEL.md
---

# `single-agent-engineering` 双系统借鉴评估矩阵（结合 DSH 原生与实测纠偏）

> 前置基线、568 缺陷取证与 `vendor/dsh` 审计见 [261214-repo-context-bug-forensics-and-dsh-native-audit.md](./261214-repo-context-bug-forensics-and-dsh-native-audit.md)；**基于 `HEAD 07a6a03` 十项实测的纠偏实验（含撤回清单与五张可执行候选 Issue 蓝图）见 [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md)**；研究总入口见 [README.md](./README.md)。

---

## 一、评估口径与五档裁决标准（A–E）

严格沿用 `ai_dev_harness_testing/MODEL.md`（§1.8 六条跨对象共性不变量与 §1.5 对象平移禁令）及 `40-for-coding-agents/single-agent-engineering/BRIEF.md` 的**四拍全周期结构（`Pre 前馈约束 × In 环内信号与隔离 × At-Boundary 门禁/资产/Eval × Post 熔断与演进`）**，对每项条目先问四问：

1. **它打中了我们哪一类历史漏虫（尤其占比 `63.6%` / `91.7%` P0 的三大后端运行面）或实测盲区？**
2. **`vendor/dsh`（`dsh-v0.2.2-rc.5`）是否已提供原生组件/接口可直接接管？**
3. **本仓是否经过本地现场实验验证其信噪比（如误报率、现有落实度），还是属于“已有达标/高噪误报”？**
4. **是否触犯既定 [notes/rejected/](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 红线或 [AGENTS.md](../../../../AGENTS.md) 禁区？**

| 档位 | 含义与行动原则 |
|---|---|
| **A · 零成本 DSH 原生解锁** | 原生包或 hook 已存在本仓源码/依赖中，无需新增包也不改 `vendor/dsh`，只需接线或补齐声明 |
| **B · 高杠杆轻量补齐** | `vendor/dsh` 原生确有空白且实测命中本仓漏因，适合在 `src/host/`、`src/core/`、`checks/`、`tests/`、`probes/` 补薄层 |
| **C · 夜间池 / 试点探索** | 有独到发现力但误报高或成本高，只准进 Nightly / `WARN` / 离线基准池（带分诊上限），**禁直接阻断 PR** |
| **D · 本仓已达标** | 经本轮实测确认本仓现状已对齐或优于建议，守住不回退、冻结冗余扩容 |
| **E · 不借 / 实测撤回** | 触犯 ADR 红线、跨生态不适用、或经本地实测（实验 2/3/5/8C）证明高误报/无收益 |

---

## 二、四拍全景 × 双系统 × `vendor/dsh` 原生对照总表

| 四拍节拍 | 知识库核心条目（`single-agent-engineering` & `RE-01..51`） | 命中面 | `vendor/dsh` 原生现状 | 本仓现状与实测校验（`HEAD 07a6a03`） | 裁决 |
|---|---|---|---|---|---|
| **Pre 前馈** | 1. 仓内地图、仓根目录闭集、静态类型墙与棘轮基线 | S1 研发 | `vendor/dsh` 独立门禁思路 | Gate 11 + `probe:gates`（23+ 负控）+ 两份棘轮基线 + 5 份 `--noEmit` `tsconfig` + `oxlint --type-aware` | **D · 已达标** |
| **Pre 前馈** | 2. 工件静态预检（MCP `additionalProperties: false`、`SKILL.md` `<=150w` Meta / `<=500L` Body / Jaccard `>0.80` 冲突，`RE-12 Gate 07`） | S1 研发 | 各自 schema 校验 | **实验 3 & 8C 实测已全部达标**：`10/10` 宿主工具均有 `additionalProperties: false`；`13/13` curated skills 元词 `<=104w`、正文 `<=97L`、两两 Jaccard 最大仅 `0.19` | **D · 已达标（撤回冗余规则）** |
| **Pre 前馈** | 3. 规则 **7 步生命周期与退役机制** + **抑制当债务** + 警惕跨层默认值组合（`RE-02/03-linter-deep-dive/04`） | S1 研发 | 静态检查参考脚本 `vendor/dsh/scripts/*` | **实验 4 实测失衡**：`31.3%` 门禁代码（`2,010` LOC）+ `41.5%` `v2-gates.test.ts` 在管 Markdown/Note；Gate 缺正规退役机制 | **B（冻结扩容，引入退役制）** |
| **Pre 前馈** | 4. 大文件拆瘦（`17k` → 19 模块输入 token `-82.9%`，但输出/耗时未单调下降，`RE-51 Ch.06` / `09`）+ 热点聚焦 | S1+S2 | 无强制 | **实验 1 实测**：`--since=2026-12-06` Bug 高度复发于全仓 **9 个 `>1,000` LOC 热点文件**（`dispatch-coordinator.ts 1,618`、`service.ts 1,409`、`memory-hub-panel.tsx 1,169` 等） | **B / C** |
| **In 环内** | 5. 防空跑、防假绿管道与 `.skip`/`.only` 阻断（`RE-01 Ch.01,04`） | S1 研发 | 原生测试套件纪律 | [checks/test/run.ts](../../../../checks/test/run.ts) 已硬守 `executed > 0` 与禁止 `.skip`/`.only` | **D · 已达标** |
| **In 环内** | 6. 协调器“泛化吞错 / 空 catch”语法 Linter（`arXiv:2612.02421`） | S1+S2 | `vendor/dsh/docs/defensive-patterns/` | **实验 2 实测证伪**：`src/host/` `14/15` `.catch` 为良性队列/清理、`11/11` 空 catch 全带隔离注释——通用语法扫描 FP `~90%` | **E · 撤回（改查精确状态机）** |
| **In 环内** | 7. **两段式 Ring 2 零 LLM 熔断** + **7 异步宿主工具真超时**（非同参重试 `12.5%–22.2%` vs 严格同参 `0.8%–1.8%`，`RE-21/03,06`） | S2 运行 | `post-execute` `block` + `pre-step` `{ kind: 'reject' }` + `timeout-policy` | **实测 & 对抗纠偏**：7 异步工具未配 `timeoutMs`、6 个忽略 `exec.signal`（3 同步工具保持纯净）；直接 `pre-step` reject 会零回复，改用 Stage 1 `post-execute` 促收敛 + Stage 2 `reject` 兜底 | **A + B** |
| **In 环内** | 8. **单环 → `L2 → L3` 多写者共享 `deskDir` 隔离边界**（保留 `BUG-095/096` `approvalPolicy: 'never'`，`RE-21/01,03`） | S2 运行 | `subagent`（`maxActiveSubagents = 8`, `approvalPolicy = 'never'`） | 多并发专席共享 `host.deskDir` 缺按活跃子代理规范写路径互斥；`ifc-hooks.ts:466-474` 保留 `BUG-095/096` 不回退 | **B** |
| **At-Boundary** | 9. **三区物理写锁 / 封禁快照自动刷绿（`DSH_SNAPSHOT=refresh` / `CABINET_UPDATE_SNAPSHOTS=1` / `UPDATE_SNAPSHOTS`）**（`RE-51 Ch.03 Gate 03`, `RE-01 Ch.07`） | S1 研发 | `dsh-session-snapshot`（已 `12` 文件使用） | **对抗核实**：本仓零 `.toMatchSnapshot()`，真开关是 `DSH_SNAPSHOT=refresh` 与 `CABINET_UPDATE_SNAPSHOTS=1`；`checks/test/run.ts` 必须显式封堵 | **B** |
| **At-Boundary** | 10. **Lossy Printer（测试投影序列化器防漏关键字段）**（`BRIEF.md` & `RE-51 Ch.03`） | S1 研发 | `dsh-session-snapshot` + `dsh-session-log-export` | 投影/快照断言缺必需合同标记校验（如隔离档位、边界标号、Schema 核心字段），防止弱化序列化器后仍通过等值比对 | **B** |
| **At-Boundary** | 11. **`dsh-llm-replay` Cut-Point `$0` 行为切片 & 三臂证伪（`FAIL→PASS→FAIL`，`RE-21/05`, `RE-31/05`）** | S1 研发 | `dsh-llm-replay`（`9` 文件）+ `dsh-agent-loop-testkit`（`8` 文件） | 宿主已有 `93.1%`（`30/33`）真组合测试，但 Cut-Point 切片尚未覆及 6 协调器故障恢复、压缩快照刷新与两段式熔断 | **A（首选扩展）** |
| **At-Boundary** | 12. **全表面枚举矩阵** & **真实开启 `compaction-basic` 的 Eval 专簇**（`Compact-Bench <=16%` vs `79.1%`、`ARCBench`、`RE-12 Ch.02`） | S1+S2 | `compaction-basic` + `compaction-tool-result-pruner` 已全挂载；`agent.ts:682` + `invalidateSessionPromptSnapshot` | **实测 & 对抗纠偏**：`harness-adapter.ts:362-364` 全禁压缩；`brain-hooks` 零监听 `compaction/summary`；工具清单测试补齐 7 异步 vs 3 同步划分 | **A + B** |
| **At-Boundary** | 13. **外部 `mcp__*` HTTP-200 静默失败告警**（`58.8%` vs `91.3%` 检出，`38.3%` 编造，`RE-21/03,09`） | S1+S2 | `PostToolDecision.additionalContexts` 已在 `ifc-hooks.ts:637` 挂钩 | 保留本地 5 工具声明式 DTO；在 `ifc-hooks.ts:637` 侦测外部 `mcp__*` `ok: false`/`partial_success`/`truncated`/`error` 注入告警 | **A + B** |
| **At-Boundary** | 14. **CDP 写路径后端真态核验（`webui-frozen-journeys` `J1/J3/J4/J5/J7/J8`）& 客户端真运行时新增覆盖（`RE-03`）** | S1 研发 | `dsh-client-test-runtime`（仅 `2` 文件用） | 保持 `webui-ux-walk.ts` 与 `BUG-659` 不动，聚焦 `webui-frozen-journeys.ts` 6 条写旅程补全磁盘/API 验证；冻结 `MockCtx` 并增 `runtime` + 409 用例 | **B（重优先）** |
| **At-Boundary** | 15. **Eval 运行器精度（`seed`、`NOT TESTED` 独立分母、Rubric 否定预检、精确写计数 vs Judge `24.1%` 召回，`RE-11`, `RE-22`, `RE-31/07`）** | S1 研发 | `checks/eval/` 自研底座（`8` 簇 **`33` case**） | `docs/testing.md` 仍写 `31`；缺少 `NOT TESTED` 分离、Rubric 前检与 `seed` 记录（[install-hooks.ts:84](../../../../tools/maintenance/install-hooks.ts) 已接 `pre-push` 提示） | **B** |
| **At-Boundary** | 16. **零第三方依赖 Mulberry32 属性探针 + 离线 JSONL LTL 时序校验（仅 Nightly）**（`RE-31/01,03`, `RE-41/01`） | S1 研发 | `dsh-session-log-export` + `dsh-session-snapshot` | 不安装 `fast-check` 重包；以零依赖 PRNG 探针与 JSONL trace 时序不变量校验器落地，物理隔离于 PR 门之外 | **C（Nightly）** |
| **Post 演化** | 17. **PoC-Only 缺陷录入、`BUG-NNN` 可重放载体、SBTM 探索宪章（`RE-01/07`, `RE-03/05-06`, `RE-31/06`）** | S1 `_backlog/` | `probes/diagnose/` + `dsh-llm-replay` | **实验 1**：近期 **`84.1%`（`90/107`）缺陷靠探索发现**，急需机制把探索线索直接固化为最小 Replay/Spec 并定期瘦身 | **B** |
| **Post 演化** | 18. **运行态协调器幂等状态机 + 真持 `AbortController` + 原生 `subagents.interrupt` + `deleteRoutine` 真 RMW + 有界回报信封（`RE-21/01,05`）** | S2 运行 | `subagents.interrupt` + `seat-lifecycle` CAS 模式 | **实验 8A/9 + 对抗核查**：`routine` 回退主席、`deleteRoutine` `await` 后 RMW、`dispatch` 丢 `AbortController`/无 `subagents.interrupt`/报错空输出标 `done`/无上限正文 | **A + B** |
| **禁用边界** | 19. **撤回 `dsh-tool-testkit`（实验 5）；不引重型 Eval/覆盖率 PR 门/VLM 门/C-Rust BMC/`Direct-Refine`/`auto-review`/`session-telemetry-otel`/改 `vendor/dsh`** | 全部 | — | 与 `notes/rejected/` 冲突、用途不匹配或负收益 | **E · 不借/撤回** |

---

## 三、系统 1（生产/研发态 Harness）借鉴与本地校准细则

### S1-01 · 宿主工具全量契约枚举矩阵 `[B]`
- **实测依据**：`BUG-620..669`（实验 1 & 10）揭示 **`63.6%`（`68/107`）总缺陷与 `91.7%`（`11/12`）P0** 落在安全围栏、宿主协调器、知识入库接缝，核心在于缺少基于单一真源的穷举清单。
- **方案**：新增 `tests/host/host-tool-contract-inventory.spec.ts`，挂载真实全部宿主工具，穷举断言 `additionalProperties: false` 以及 `ASYNC_HOST_TOOLS`（7 个必配 `timeoutMs > 0`）与 `SYNC_HOST_TOOLS`（3 个保持纯净）的互斥划分。

### S1-02 · `@deepseek-ai/dsh-llm-replay` Cut-Point 扩展 & 三臂证伪（`FAIL→PASS→FAIL`） `[A]`
- **实测纠偏**：`tests/host/` 已达 `93.1%` 真组合、已有 `9` 文件导入 `dsh-llm-replay`，无需“从零引入”，而是定向扩写 **6 协调器失败恢复、Compaction 摘要断崖、HTTP-200 MCP 错值** 三类高价值 Cut-Point 行为切片（配合 `childFiles` 与 `assertConsumed()`），并借鉴 `RE-31/05` 对逻辑类 Bug 修复执行“旧代码 `FAIL` → 新代码 `PASS` → 对照回归还原 `FAIL`”三臂校验（排除测试改宽松假绿）。

### S1-03 · 解禁真实 `compaction-basic` 的 Eval 专簇 + Eval 精度治理 `[A + B]`
- **外源与实测**：`RE-12 Ch.02` 表明压缩后软规则呈 `8.3×` 衰减、声明式约束跌 `38–48pp`、`ARCBench` 显示 `70.1%` 原文仍在仍违规 `2.6×`；`RE-11` 指出缺显式 `seed` 时 `temp=0` 仍有 `2/7` 不可复现、Rubric 删参考答案使 ICC 从 `0.88 → 0.628`、且 `N=33` 下禁以 `<5pp` 波动做定论；`RE-22` 要求 `NOT TESTED` 独立分母。
- **方案**：**不改动现有 33 题快跑基准**，额外增加启用 [compaction-basic](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 `tool-result-pruner` 的独立压缩回归簇；同步在 [checks/eval/run.ts](../../../../checks/eval/run.ts) 增加 `seed`、`NOT TESTED` 独立分母与 Rubric 机械 preflight，并更新 [docs/testing.md](../../../../docs/testing.md) 过时的 `31` 题描述。

### S1-04 · 封禁真实快照刷绿开关（`DSH_SNAPSHOT=refresh` / `CABINET_UPDATE_SNAPSHOTS=1`）与 Lossy Printer 字段检验 `[B]`
- **外源与对抗实测**：`checks/test/run.ts` 既有的未知参数拒收机制已拦 `-u`，真正危险窗口是 `DSH_SNAPSHOT=refresh`、`CABINET_UPDATE_SNAPSHOTS=1`、`UPDATE_SNAPSHOTS` 与 `VITEST_UPDATE_SNAPSHOT`。必须在 `checks/test/run.ts` 物理拦截（仅允许本地显式 `--allow-snapshot-refresh` 且禁用于 `CI`），并在 [prompt-and-schema-snapshot.spec.ts](../../../../tests/host/prompt-and-schema-snapshot.spec.ts) 补强必需安全标记（Lossy Printer 不变量）。

### S1-05 · 客户端迁移 `dsh-client-test-runtime` & CDP 写路径后端真态核验 `[B]`
- **方案**：在 `tests/README.md` 明确冻结旧 `MockCtx` 三份文件，新增 `tests/client/cabinet-panels-runtime.spec.ts` 覆盖 `@deepseek-ai/dsh-client-test-runtime` + `dsh-remote-mock` 含 409 冲突状态流转；在 `probes/cdp/webui-frozen-journeys.ts` 全部 6 条写旅程（`J1/J3/J4/J5/J7/J8`）补全磁盘/API 持久化真相校验（保持 `webui-ux-walk.ts` 与 `BUG-659` `cabinet-panel.tsx:180-186` 原样不变）。

### S1-06 · 规则退役机制与词法门冻结 `[B]`
- **方案**：在 `docs/policy.md` 显式冻结 Gate 13–16 词法扩容，并以既有 `tests/checks/protection-floor.test.ts` + `checks/verify/gates.baseline.json` + `notes/rejected/` 作为正式退役规程（保持 `dsh-launch-environment` 契约，不引入 `dsh-loader-smoke`）。

### S1-07 · 热点超千行文件内聚拆瘦 `[B]`
- **方案**：对 Bug Pareto 居首且结构耦合最紧的 `dispatch-coordinator.ts`（`dispatch-settlement.ts`）、`memory-hub-panel.tsx`（分段视图助手）与 `probes/diagnose/diagnose-core.ts`（`diagnose-smells.ts`）做保行为拆解，严过 `pnpm dup` 与 `pnpm lint`。

### S1-08 · 零第三方依赖 Nightly 属性与 Trace LTL 探针 `[C]`
- **方案**：不装 `fast-check` 重包（遵守硬规则 8），自建零依赖 Mulberry32 确定性 PRNG 属性套件 + 离线 JSONL trace LTL 时序不变量校验器 `probes/diagnose/nightly-invariants.ts`，配套快跑正负控测试，与 PR 阻断门完全隔离。

---

## 四、系统 2（运行态桌面幕僚插件 Harness）八大高杠杆加固

> 严格执行 **DSH-First**：原生已有 hook/patch/guard 的，绝不在本仓重造底座；适配层仅作精确声明、轻量补盲与状态机修正。

### S2-01 · 激活 DSH 原生 `timeout-policy` + 补齐 `agent/pre-step` Ring 2 零模型熔断 `[A + B]`
- **实测问题**：实验 3 发现 `0/10` 宿主工具设 `timeoutMs` 且 **`9/10` 忽略 `exec.signal`**，导致 `base` 已挂载的 `timeout-policy` 对生产工具事实上完全无效；同时 [repeat-tool-reminder](../../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) 只拦连续严格同参调用（`0.8%–1.8%`），抓不住占 **`12.5%–22.2%`** 的换参死循环（`re-21/09`）。
- **方案（零改 `vendor/dsh`）**：① 按操作性质为全部 `10/10` 宿主 `defineTool()` 配 `timeoutMs` 并让执行体响应 `exec.signal` 达到 quiescence（对照 [contracts.ts](../../../../vendor/dsh/packages/core/tools/src/contracts.ts) `L65-70`），配全表面超时单测替代仅测假工具 `cabinet_test_slow_abort` 的对象平移；② 在 [brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) `agent/pre-step` 加 Ring 2 零 LLM 计数器（单轮步数上限 + 同目标换参滑窗计数 + 遥测缺测/`NaN` fail-closed），超限直接返 [PreStepDecision](../../../../vendor/dsh/packages/core/agent/src/runtime-types.ts) `{ kind: 'reject' }`。

### S2-02 · 订阅原生 `compaction/summary` + `startsRequestSeries` 重锚规则与 `sessionMemoryRev` `[A]`
- **依据与现状**：`cabinet-core.patch.yml` 三档均已启用 `compaction-basic` + `compaction-tool-result-pruner`；`growth-coordinator.ts:224` 已订阅，而 **`brain-hooks.ts` 零监听**（`service.ts:1370-1395` `sessionMemoryRev` 在摘要后会失效）。
- **方案（零改 `vendor/dsh`）**：在 `brain-hooks.ts` 监听 `compaction/summary` 重设 `sessionMemoryRev`，并在下次 `agent/pre-step` 通过原生 `startsRequestSeries: true` 重新锚定安全红线与关键增量提示。

### S2-03 · 真持 `AbortController` 与不破坏 `BUG-095/096` 的多写者 `deskDir` 隔离（`L2 → L3`） `[A + B]`
- **实测边界**：`dispatch-coordinator.ts:1053` 丢弃 `new AbortController()` 致 `L786-820` 假中断；同时 `L1050` 最多 8 个子代理共享 `host.deskDir`，且实验 8B 证实 `ifc-hooks.ts:466-474` 对子代理 `overflow-allow` **因上游强钉 `approvalPolicy: 'never'` 而不可简单回退**（`BUG-095/096`）。
- **方案**：在 `dispatch-coordinator` 持久存储 `AbortController` 并真调 `.abort()`；对共享 `deskDir` 采用按 `dispatchId` / 专事工作子目录切分写权限或跨子代理冲突路径锁，在不重现 `BUG-095/096` 的前提下解决并发写覆盖。

### S2-04 · 有界结构化异步回报信封（遏制 *Orchestrator's Tax* & *Game of Telephone*） `[B]`
- **现状与方案**：修 `dispatch-coordinator.ts:735-756` 异步回报主会话 `envelope` 无字节预算直嵌全文 `reply`；改以固定 schema 摘要 + 工件文件引用路径回传，控制主会话上下文膨化与转述失真。

### S2-05 · `tools/post-execute` 拦截外部 MCP HTTP-200 假成功 + 错误通道归一 `[A + B]`
- **外源与实测**：`RE-21/03,09` 实证 HTTP-200 静默错值检出率从显式报错的 **`91.3%` 暴跌至 `58.8%`**（`-32.5pp`），`partial_success` 静默吞咽触发 **`38.3%`** 自信编造；实验 8B & 9 证实 **[ifc-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) `L637` 已全局挂载 `'tools/post-execute'`** 且原生 `PostToolDecision` 支持 `additionalContexts` / `{ kind: 'block' }`。
- **方案**：① 把 `verify-tool.ts:223,319`（`cabinet_calc`/`session_recall`）、`dispatch-coordinator` 与 `roster-bridge` 非 `isError` 假对象与空文本 `'(completed with no text output)'` 全部收口回 `isError: true` / 明确异常；② 在 `ifc-hooks.ts:637` 插入 ~25 行轻量检查，对外部 MCP `isError: false` 却含顶层 `ok === false`、`partial_success`、`truncated: true` 或非空 `error` 注入强制 `additionalContexts` 告警。

### S2-06 · 协调器精确语义状态机修复 & `growth`/`routine` 裸 RMW 加锁 `[B]`
- **实测靶点（实验 8A & 9）**：
  - `routine-coordinator.ts`：`L203-214` 删除静默回退主席、`L147` 禁吞调度列表查询异常、`L379-383` 补齐 `syncErrors` 回滚、`L472-489` 先写 `running` 与幂等运行 ID 再 `followup`，并给 `6` 处无锁裸 `saveRoutines` 加串行化保护；
  - `growth-coordinator.ts`：为 **`9` 处无锁裸 `saveGrowthProposals`** 加串行/版本保护，并将 `L689-748` 改为先确认元数据/幂等键再拷文件；
  - `matter-coordinator.ts`（`L424-445, 864-880`）& `seat-lifecycle.ts`（`L151-191, 424-430`）：持久化先于投递、CAS 失败收回新建孤儿会话、除明确可控错误外禁吞归档异常；
  - `dispatch-coordinator.ts:985-989`：区分投递后超时与未发出异常，禁无条件删单双倍重拉子代理。

### S2-07 · 延续单通道解析投影 + 审计 Provider 级 `retryPolicy` `[D + B]`
- **依据与实测**：`RE-31/02` `ParseGap`（`43/55` 源于双重解析分歧）与 `RE-51/05`（`278` 词规则文件令隐藏通过率反从 `98.2% → 90.9%`）均印证 `src/core/ifc/` + `ifc-hooks` 物理三档防线的正确性；同时实验 9 确认 `RetryPolicyConfig.mode`（`'normal' | 'always'`）位于 **provider 配置**而非 `llm-retry` 插件本身，应在配置门禁层看守禁止任何 provider 配 `'always'`。

### S2-08 · “默认即安全（Dan Luu Default）”与诊断事件对齐 `[B]`
- **依据与方案**：利用 [probes/diagnose/diagnose-core.ts](../../../../probes/diagnose/diagnose-core.ts) 接入上述 `pre-step` Ring 2 熔断事件、MCP 200 警告标签与压缩后重锚标记，保证现场事故可一键归因；确保默认 [pack.yaml](../../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml) 下的工具预设、超时与隔离默认即安全。

---

## 五、明确不借鉴 / 实测撤回清单（11 项克制）

| 序号 | 拟议条目 | 裁决与证据（ADR 边界 / 实测证伪） |
|---|---|---|
| **1** | **重型外部 Eval / Benchmark 平台**（DeepEval / Ragas / Promptfoo） | `[E · 不借]` 违反 [2026-11-29 否决记录](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与轻量四支柱纪律。 |
| **2** | **PR 阻断级代码覆盖率数字门槛或全量 VLM 视觉打分** | `[E · 不借]` 同一否决记录；`RE-03 Ch.02` 与 `RE-31/01` 亦证实 VLM 信息量偏置与覆盖率幻觉。 |
| **3** | **通用 `.catch(() => {})` / 空 `catch` 静态语法 Linter（初稿撤回）** | `[E · 实测撤回]` **实验 2 证伪**：`src/host/` 命中 `~90%` 为良性队列或带注释隔离，强上会制造大量误报。 |
| **4** | **接入 `vendor/dsh/packages/test-support/tool-testkit`（初稿撤回）** | `[E · 实测撤回]` **实验 5 证伪**：直读源码实为测试夹具 `ContentBlock[]` `@internal` 转换器，非模糊测试底座。 |
| **5** | **新增 `additionalProperties: false` 或 `SKILL.md` T0（字数/Jaccard）检查（初稿撤回）** | `[D · 已达标 / 撤回]` **实验 3 & 8C 实测**：宿主 `10/10` 工具已设 `additionalProperties: false`；`13/13` 技能全达标（Jaccard 最大仅 `0.19`）。 |
| **6** | **接入 `vendor/dsh/packages/experimental/auto-review` 或 `session-telemetry-otel`** | `[E · 不借]` **实验 5**：`auto-review` 耗 token 且易误放行，与确定性三档物理围栏冲突；`otel` 为外传后端。 |
| **7** | **把高误报 `fast-check`（`70–87%` FP）或图扫描直接设成 PR 阻断门** | `[E · 禁直入PR]` `RE-31/03`、`RE-02/03-linter-deep-dive/04`（`IAL-Scan` `80%` FP）均证实只准进 Nightly / `WARN`。 |
| **8** | **Eval 中启用多轮 `Direct-Refine` 自动优化 Judge 标尺** | `[E · 不借]` `RE-31/07` `Mubric` 实测准确率反降；坚持人工离线校准 + 确定性断言优先。 |
| **9** | **C / Rust BMC（CBMC/Kani）或新增仓根目录 / 拆分新 Test Lane** | `[E · 不借]` 生态不匹配，且违反 Gate 11 仓根目录闭集与 [2026-12-09 否决分拆 lane](../../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)。 |
| **10** | **新增“文档字数 / Note 数量”门禁或继续扩张 Gate 13–16 词法规则** | `[E · 不借]` 违反 [2026-11-30 否决记录](../../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [261209 门禁审计](../../research/261209-gate-asset-audit/README.md)。 |
| **11** | **用 `SKILL.md` / `SOUL.md` 替代 `ifc-hooks` 物理边界，或修改 `vendor/dsh/` 源码** | `[E · 最高禁区]` `RE-51/05` 证实提示词软约束必被穿透（`98.2% → 90.9%`）；`vendor/dsh/` 绝对只读。 |

---

## 六、从研究走向立项（详见实验三的五张候选 Issue 蓝图）

经十项实测校准后的最终**补充 × 剔除 × 更新**决策与可直接拆卡推进的 **Issue A–E 五张垂直切片蓝图**（`P0` 协调器故障/Compaction → `P0` DSH 原生超时/`pre-step` 熔断/MCP 200 → `P1` 四表面枚举/Eval 压缩/防 `-u` Gate → `P1` CDP 后端真态 & 客户端 `runtime` 迁移 → `P2` 门禁退役制/千行热点拆瘦/Nightly 池），统一收录于 [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md) 第三、四节，待维护者审定后即刻按切片建卡。
