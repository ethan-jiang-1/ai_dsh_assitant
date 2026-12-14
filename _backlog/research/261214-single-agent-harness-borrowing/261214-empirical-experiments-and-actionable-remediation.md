---
topic: 261214-single-agent-harness-borrowing
intent: 基于 HEAD 07a6a03 十项可复跑现场实测实验与 Git 双纪元（BUG-75..669）考古，澄清“防线全在为何仍漏虫”的真实病灶，沉淀可落地的“补充 × 剔除 × 更新”三刀矩阵与五张 85–95% 可直接拆卡的候选 Issue 蓝图
opened: 2026-12-14
baseline: HEAD 07a6a03 (0.3.4 / vendor dsh-v0.2.2-rc.5 @ 9c2670d3bc)
---

# 十项现场实测、历史漏虫二阶解剖与可执行三刀清单（补充 × 剔除 × 更新）

> 本文用 `HEAD 07a6a03` 上的**十项只读现场实测实验**直接验证并纠偏了 [261214-repo-context-bug-forensics-and-dsh-native-audit.md](./261214-repo-context-bug-forensics-and-dsh-native-audit.md) 与 [261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md) 中的直觉假设（含**明确撤回初稿中被实测证伪的 4 项建议**），并将结论收敛成可向维护者呈批、直接按切片建卡的 **五张候选 Issue 蓝图（Issue A–E）**。总索引见 [README.md](./README.md)。

---

## 一、十项现场实测实验（Reproducible Read-Only Experiments on `HEAD 07a6a03`）

### 实验 1 · Git 双纪元考古、107 卡分类 Pareto 与“千行热点复胀”

- **实测对象**：[ledger.json](../../_archive/ledger.json)（461 个已修 ID）、[_backlog/_archive/fixed_bugs/](../../_archive/fixed_bugs/README.md)（107 份磁盘归档卡 `BUG-101`、`BUG-129`、`BUG-560..664`）、[261205 255-bug 复盘](../../_archive/research/261205-bug-escape-postmortem-and-defense-architecture/README.md)、近期三波收口卡（[BUG-620..636](../../_archive/settled_issues/261213-systematic-fix-bug-620-to-636.md) / [BUG-637..651](../../_archive/settled_issues/261213-systematic-fix-bug-637-to-651.md) / [BUG-652..662](../../_archive/settled_issues/261214-bug-campaign-652-662-containment-and-knowledge-seams.md)），以及 `git log --since=2026-12-06 --grep=BUG-`。
- **实测结论**：
  1. **发现渠道极端不对称**：107 份磁盘归档卡（`12` P0 / `85` P1 / `10` P2）中，**`90/107`（`84.1%`）由手工探索走查、代码审计或临时探针脚本发现，仅 `13` 条出自 CI/测试/门禁**（其余 `4` 条未标注）。
  2. **48 小时“侧门连爆”**：12 月 13–14 日在 `pnpm check` 持续全绿下连续收口 `BUG-620..636` → `BUG-637..651` → `BUG-652..662` → `BUG-663..664`（另在 `tests/host/` 直接落测 `BUG-667`/`BUG-669`）。在 `BUG-652..662` 立卡前，受影响 10 个核心 spec 跑出 **`86/86` 全绿**——它们**全部打在“已修缺陷的侧门/多入口变体”**上（多入口不同步、伴生声明越权、动词黑名单漏词、客户端手写双份常量）。
  3. **9 个 `>1,000` LOC 文件重新包揽 Bug Pareto**：全历史修改榜首是 `roster-bridge.ts`（21）、`cabinet-routes.ts`（21）；`261205` 拆解之后（`--since=2026-12-06`），缺陷修复重新精确聚集在全仓 **9 个超千行热点文件**上——`memory-hub-panel.tsx`（`1,169` LOC，**8 次**）、`routes/state-and-seat.ts`（`929` LOC，**8 次**）、`service.ts`（`1,409` LOC，**6 次**）、`cabinet-panel.tsx`（`1,137` LOC，**6 次**）、`verify-tool.ts`（`809` LOC，**6 次**）、`pack.ts`（`1,293` LOC，5 次）、`growth-coordinator.ts`（`1,184` LOC，5 次）、`ifc-hooks.ts` / `seat-lifecycle.ts` / `tool-catalog.ts` / `guard.ts`（各 5 次）；全包最大生产单体 `dispatch-coordinator.ts` 已达 **`1,618` LOC**（加上 `roster-bridge.ts` `1,072`、`matter-coordinator.ts` `1,032`、`tool-policy.ts` `1,010`，共 9 个 prod 文件超千行）。

### 实验 2 · 吞错实scan（直接证伪“泛化空 catch 静态 linter”）

- **实测对象**：全量扫描 `packages/dsh-smart-assistant/src/{host,core,client}` 全部 `.catch(() => empty/const)` 与空 `catch {}` 块并逐行读上下文。
- **实测结果**：
  - `src/host/` 共 `15` 处 `.catch(() => ...)`，其中 **`14/15` 为良性串行队列延续或会话清理**（如 `prev.catch(() => undefined).then(...)`、`archiveSession(...).catch(() => {})`），**仅 `routine-coordinator.ts:147` 1 处属真故障吞错**；
  - `src/host/` 共 `11` 处空 `catch {}`，**`11/11` 全带清晰隔离注释**（例如 headless 缺 Roster、日志写失败隔离、单 provider 隔离）；另 `src/core/` 8+27 处、`src/client/` 7+0 处。
- **证伪决定**：**撤回**初稿 `S1-01` 中的“泛化 `.catch(() => {})` / 空 `catch` 静态门禁”。强上该规则会在 `src/host/` 产生 **`~90%` 假阳性（FP）**，迅速引发批量豁免；真正需要打击的，是下文**实验 8** 锁定的 **协调器语义状态机缺陷**（回退主席、未检查 `syncErrors`、丢失 `AbortController`、先副作用后持久化）。

### 实验 3 · 10 个宿主 `defineTool()` 全量体检（实证 `MODEL.md §1.5` 对象平移）

- **实测对象**：扫描 `packages/dsh-smart-assistant/src/host/**/*.ts` 全部 `defineTool()` 注册，并对照 [contracts.ts](../../../vendor/dsh/packages/core/tools/src/contracts.ts) `L65-70` 与 [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts) `L782-889`。
- **实测结果**：
  1. `additionalProperties: false`：**`10/10` 已全配** → 初稿拟补的同类 Schema 检查属冗余；
  2. DSH 原生 `timeoutMs`：**7 个真正异步宿主工具（`cabinet_ask` / `cabinet_open_matter` / `session_recall` / `kb_search` / `verify_deliverable` / `propose_skill` / `ingest_knowledge`）均未设工具级 `timeoutMs`**（仅 `verify-tool.ts:280` `cabinet_calc` 读用户参数 `timeout_ms`；其余 3 个纯同步工具 `remember_preference` / `cabinet_calc` / `read_document` 不得伪造 `timeoutMs`）；
  3. 协作取消 `exec.signal`：**`9/10` 工具完全不读取/传递 `exec.signal`**（仅 `verify-tool.ts:319` `session_recall` 使用了 `signal`），而上游 `contracts.ts:65-70` 规定 **`timeoutMs` 只有在工具响应 `exec.signal` 达到 quiescence 时才真正生效**；
  4. 错误通道：`verify_deliverable`（`verify-tool.ts:625-655`）、`cabinet_calc`（`L255-261`）、`session_recall`（`L336-346`）、`cabinet_open_matter`（`roster-bridge.ts:919-924`）及 `cabinet_ask`（`dispatch-coordinator.ts:868-873`）返回 `{ ok: false }` / `{ status: 'error' }` 属已声明的 `output.schema` 领域 DTO，对抗复核明确不可破坏性改抛；真正要修的是 `dispatch-coordinator.ts:492,1072,1156` 对报错/中止空输出误标 `done`，以及外部 `mcp__*` HTTP-200 静默失败告警；
  5. **典型对象平移**：`real-loop-replay-and-chaos.spec.ts:835-852` 仅用现场临时注册的假工具 **`cabinet_test_slow_abort`**（带 `timeoutMs: 10_000` + `exec.signal`）证明 `timeout-policy` 挂载成功，却未覆盖真实 `10/10` 宿主生产工具。

### 实验 4 · 质量面投入失衡、客户端假 Mock、CDP 视觉偏置与快照 `-u` 漏洞

- **实测结果**：
  1. **门禁注意力严重向词法元治理倾斜**：`checks/gates/*.ts` 共 `6,424` LOC、`tests/checks/` 共 `8,741` LOC（合计 `15,165` LOC）；其中光 Markdown/Note/Backlog 检查 4 个模块（`notes.ts 603 + backlog-ledger.ts 538 + markdown.ts 525 + docs-collab.ts 344`）就占去 **`2,010` LOC（`31.3%` 门禁 `.ts` 代码）**，[v2-gates.test.ts](../../../tests/checks/v2-gates.test.ts)（`2,716` LOC）中仅 `Gate 16 (Agent Notes)` 一个 `describe` 块就占 **`1,127` LOC（`41.5%`）**；对比之下，产品物理隔离门 [safety-isolation.ts](../../../checks/gates/safety-isolation.ts) 仅 `89` LOC。
  2. **客户端 `68%` 测试代码脱离运行态**：`tests/client/` 共 `11,317` LOC，其中三大巨石文件——[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)（`3,887` LOC，整个文件只包在**单个 `describe` 块**内）、[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)（`1,933` LOC）、[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)（`1,874` LOC）——合占 **`7,694` LOC（`68.0%`）**，对 `@deepseek-ai/dsh-client-test-runtime` **引用数为 `0`**；真正接入真实运行时引导与 mock server 的只有 `2` 份文件（`1,437` LOC）。
  3. **CDP 重 DOM 视觉轻后端真态**：[webui-ux-walk.ts](../../../probes/cdp/webui-ux-walk.ts)（`1,392` LOC，含 `BUG-151..175` 绊线）定位为健康/视觉巡检，暂保持不动；需要补足后端/磁盘持久化真态检验的是 [webui-frozen-journeys.ts](../../../probes/cdp/webui-frozen-journeys.ts)（`889` LOC，`212` DOM vs 仅 `23` 后端）的 6 条写旅程 `J1 / J3 / J4 / J5 / J7 / J8`。
  4. **本仓真实快照更新开关防守缺口**：本仓零 `.toMatchSnapshot()`；真实金色快照刷新开关是 **`DSH_SNAPSHOT=refresh`**（`prompt-and-schema-snapshot.spec.ts:33`）与 **`CABINET_UPDATE_SNAPSHOTS=1`**（`scenario-transcript.spec.ts:35`）。`checks/test/run.ts` 虽已拒绝未知 `-` 标志，但对这四项环境变量（含 `UPDATE_SNAPSHOTS`、`VITEST_UPDATE_SNAPSHOT`）**完全未拦截**（对应 `RE-51 Ch.03` Gate 03）。

### 实验 5 · `vendor/dsh` 原生能力真实导入率与 API 复核

- **全仓 import 统计**（`tests/`、`checks/`、`probes/`、`tools/`）：
  - **已在深度使用的底座**（修正初稿低估）：`@deepseek-ai/dsh-session-snapshot`（**`12` 文件**）、`@deepseek-ai/dsh-llm-replay`（**`9` 文件**）、`@deepseek-ai/dsh-agent-loop-testkit`（**`8` 文件**）、`@deepseek-ai/dsh-session-log-export`（`3` 文件）、`@deepseek-ai/dsh-client-test-runtime`（`2` 文件）、`@deepseek-ai/dsh-remote-mock`（`2` 文件）、`@deepseek-ai/dsh-llm-mock-server`（`1` 文件）；
  - **真·零消费 vs `docs/testing.md:11` 既定合同（对抗核查纠偏）**：`docs/testing.md:11` 明确登记 `@deepseek-ai/dsh-launch-environment` 并说明 **`dsh-loader-smoke` 未采用（无 bin）** —— 对抗复核决定**尊重 `docs/testing.md:11` 现状，既不移除 `dsh-launch-environment`，也不引入 `dsh-loader-smoke`**；
  - **证伪并撤回 `dsh-tool-testkit`**：直读 [tool-testkit/src/index.ts](../../../vendor/dsh/packages/test-support/tool-testkit/src/index.ts) 确认其为测试夹具 `ContentBlock[]` 序列化 `@internal` 辅助工具，**非参数模糊测试框架** → **撤回 (`E`)**。
- **关键原生能力 API 复核**：
  - `PreStepDecision` 与 `PostToolDecision` 配合实现两段式熔断：Stage 1 通过 `tools/post-execute` `{ kind: 'block', feedback, additionalContexts }` 强制模型优雅总结，Stage 2 由 `agent/pre-step` `{ kind: 'reject' }` 兜底（防止直接 `reject` 在 `agent.ts:353-357` 产生零回复）；`agent.ts:682` 已在压缩后开启新序列，配合 `host.invalidateSessionPromptSnapshot(sid)` 即可刷新 Hot Memory；
  - `subagents.interrupt(SessionId(childSessionId), { kind: 'user' })`（`vendor/dsh/packages/subagent/subagent/src/index.ts:392-394`）配合启动 `AbortController`；
  - 本仓生产配置零自定 provider `retryPolicy`（两套 harness 已硬编码 `mode: 'normal'`），故不建空转的 `retryPolicy` 静态门禁；
  - [base/cordis.patch.yml](../../../vendor/dsh/packages/bundle/base/cordis.patch.yml) 已全量挂载 `llm-retry`（`L99`）、`timeout-policy`（`L418`）、**`session-checkpoint-policy`（`L430`）** 与 `repeat-tool-reminder`（`L458`）；
  - `experimental/auto-review` 与 `session-telemetry-otel` 均判定为 **`E·不借`**。

### 实验 6 · `pnpm eval -- --audit-only` 实跑与 Eval 覆盖盲区核对

- **实跑结果**：`node checks/eval/run.ts -- --audit-only` 在 `Node v24.23.0` 返回 `"ok": true`、5 项自带负控自检全过，**实装 `8` 簇 `33` 条 case**（`model_id: deepseek-flash`；[docs/testing.md](../../../docs/testing.md) 仍误写为 `31 题`）。
- **核心覆盖盲区**：① [harness-adapter.ts](../../../checks/eval/lib/harness-adapter.ts) `L362-364` 一刀切禁用了 `compaction-basic`、`command-compact`、`tool-result-pruner`；② 全部 33 条用例中 **0 条**测压缩悬崖与 `sessionMemoryRev` 重锚、**0 条**测子代理 `AbortSignal`/并发写、**0 条**测外部 MCP HTTP-200 `partial_success` / `quiet_value`。

### 实验 7 · `tests/host/` vs `tests/client/` 真组合密度实测

- 对全部 `tests/host/*.spec.ts` 扫描显示：**`30/33` 份（`13,749/14,763` LOC = `93.1%`）已经使用 `createRealCabinetHarness` / DSH 原生组合**，仅 `3` 份纯单元测试未走真实组合（`session-diagnose.spec.ts` `808`、`inbox-watcher.spec.ts` `104`、`dev-instance-registry.spec.ts` `102`）。
- 与 `tests/client/` 形成极端反差（`93.1%` 真组合 vs 客户端 **`68.0%` 非 runtime 假 mock**）——证明后端已走上正轨，真正漏水的测试结构债集中在 **客户端真运行时对齐 + CDP 后端真态校验 + 全表面枚举矩阵**。

### 实验 8 · `HEAD` 核心接缝三项深钻（8A/8B 并发裸读改写 & 约束 + 8C `SKILL.md` T0 Linter）

- **8A（Host 持久化并发竞态精确纠偏）**：[seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) `L185,291,433` 使用了带 `expectedRevision` 的 CAS `commitManifest`；逐行阅读 `await` 后证实：**`growth-coordinator.ts` 9 处 `saveGrowthProposals`（`L319,476,747,796,805,816,870,884,895`）内部零 `await`**（Node 单线程同步执行，无需画蛇添足 JS 锁；仅需补 `L689-748` 写提案失败后清除孤儿文件），而 **`routine-coordinator.ts:396-402` (`deleteRoutine`) 在读写之间隔了一步 `await deleteScheduleById`**，是唯一的真异步 RMW 覆盖窗口（`await` 后重读最新 `getRoutines()` 即可根治）。
- **8B（`ifc-hooks.ts` 与 `cabinet-panel.tsx` 三个关键边界实证）**：
  - `ifc-hooks.ts:466-474` 明确记录 **`BUG-095/096` 硬约束**：`subagent` 在 DSH 上游强钉 `approvalPolicy: 'never'`，必须保留 `'overflow-allow'`，改以活跃子代理规范写路径冲突互斥解决多写者竞态；
  - **`ifc-hooks.ts:637`** 本身已全局挂载 `'tools/post-execute'`，插入约 25 行外部 `mcp__*` HTTP-200 静默故障告警即可；
  - [cabinet-panel.tsx](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) `L180-186` 删除 `tools.calc`/`sessionRecall` 实为 `BUG-659` 有意保护，严禁盲删！
- **8C（全仓 13 份 Curated `SKILL.md` T0 实测）**：对 `git ls-files` 下全部 13 份 `SKILL.md` 实跑 `RE-12 Gate 06/07` 指标：
  - 元信息词数全部 **`<= 104w`**（远低于 `150w` 上限，**`0` 超限**）；
  - 正文行数全部 **`<= 97L`**（远低于 `500L` 上限，**`0` 超限**）；
  - 中文残留 **`0`**；
  - 任意两两 description 词袋 Jaccard 重合度最大值仅 **`0.19`**（`project-economics <-> work-delivery`，远低于 `0.80` 冲突红线）。
  - **结论**：本仓 `SKILL.md` 工件卫生处于 **`D · 已达标`** 状态，**无需新增冗长 `SKILL.md` 字数或 Jaccard 描述冲突 Linter**！

### 实验 9 · `HEAD` 协调器精确行号核查（无偏移实证）

直接切片核对确认当前 `HEAD 07a6a03` 仍然原样保留以下 5 处结构漏洞（**并非已修旧闻**）：
- `routine-coordinator.ts`: `L147` 吞错误重建全部原生定时任务、`L203-214` `catch { targetSid = primary.currentSessionId }` 静默回退主席、`L379-383` 创建漏检查 `syncErrors`、`L472-489` 先 `followup` 再 `commitRoutineFields`；
- `dispatch-coordinator.ts`: `L735-756` 回传主会话 `envelope` 无字节预算直嵌裸 `reply`、`L786-820` + `L1053` 丢弃 `new AbortController()` 导致中断时子代理继续后台执行；
- `seat-lifecycle.ts`: `L424-430` 只捕获 `WorkspaceActiveSessionError` 而静默忽略其他所有 `archiveSession` 异常；
- `matter-coordinator.ts`: `L424-445` 先 `followup` 再 `commitMatter`、`L864-880` 首单 Brief 未投递仅打 warn 仍提交返回 `{ matter }`；
- `brain-hooks.ts`: 只监听 `agent/pre-step`（`L156`），与 `growth-coordinator.ts:224` 相反对 `compaction/summary` **零监听**（`sessionMemoryRev` 在摘要后不再重锚）。

### 实验 10 · 107 份近期缺陷互斥六分类账（彻底定位重心）

对 `_backlog/_archive/fixed_bugs/` 全部 `107` 份近期卡按主因**互斥单归类**（不重复计数）：

| 互斥主分类 | 缺陷数 | 占比 | P0 数 | 代表缺陷 |
|---|---:|---:|---:|---|
| **1. 安全围栏 / IFC / MCP / 信任隔离** | **33** | **30.8%** | **8** | `BUG-129, 577, 580, 581, 585, 620..629, 637..641, 652..655` |
| **2. 宿主协调器 / 会话生命周期 / 蓝图状态** | **24** | **22.4%** | **1** | `BUG-566, 568, 572, 582, 583, 630..635, 642, 647..650` |
| **3. 知识库 / 文档提取 / 入库接缝** | **11** | **10.3%** | **2** | `BUG-588, 591, 600, 634, 639, 643, 656..661` |
| **→ 核心后端与运行态合计（1 + 2 + 3）** | **68** | **63.6%** | **11 / 12 (`91.7%`)** | — |
| **4. 前端 UI / 状态机渲染 / 交互契约** | 17 | 15.9% | 0 | `BUG-560..562, 565, 569, 659, 662` |
| **5. 研发 Harness / 构建 / 安装 / 发布链** | 4 | 3.7% | 0 | `BUG-611, 615, 618, 630` |
| **6. 其他（工具语义 / 提示词 / 杂项）** | 18 | 16.8% | 1 | `BUG-101, 563, 564, 567, 570` |

**一目了然**：**`91.7%`（11/12）的 P0 与 `63.6%`（68/107）的总缺陷集中在“安全围栏 + 宿主协调器 + 知识入库接缝”这三大核心运行面**，而客户端 UI 与研发工具链占 19.6%、0 个 P0。下一阶段工程资源必须向这三大运行面及其全表面不变量倾斜。

---

## 二、根本归因：为什么“防线全在”，依然连漏 568 虫？

综合 `Era 1`、`Era 2` 与十项实测实验，总结出四条结构性病灶：

1. **修复停在“堵单口”、缺乏“全表面枚举矩阵”**：`BUG-620 → 669` 证明单点回归越写越多（`86/86` 全绿），但凡同一语义存在多入口（HTTP 路由 vs LLM 工具）、多参数键名、多动词、或多档位切换变体，没有基于“单一真源 + 矩阵全枚举测试”的面立刻被侧门打穿；一旦落地矩阵（如 `growth-action-parity`、`surface-declaration-parity`），同类复发立即止住。
2. **注意力量衡与测试真实性错配**：`31.3%` 门禁代码（`2,010` LOC）和 `41.5%` `v2-gates.test.ts` 测试在管 Markdown/Note 词法语法，`68%` 客户端测试（`7,694` LOC）在脱离 `dsh-client-test-runtime` 的手造假 Context 上打转，CDP 探针 `229:9` / `212:23` 严重偏向 DOM 像素而非后端落盘，生产宿主与核心 IFC 则堆出 `9` 个 `>1,000` LOC 的重回流巨石文件。
3. **DSH 原生防线存在“虚挂空转”与“对象平移（`MODEL.md §1.5`）”**：`timeout-policy` 因生产工具 `0/10` 设 `timeoutMs` 且 `9/10` 忽略 `exec.signal` 而事实休眠（测试只测过假工具 `cabinet_test_slow_abort`）；`compaction-basic` 三档挂载却在 Eval 被一刀禁用、在 `brain-hooks` 零监听；`agent/pre-step` 原生 `{ kind: 'reject' }` 与 `startsRequestSeries` 从未用于硬熔断或压缩后重锚。
4. **“未经实验验证的外源规则”本身就是噪声源**：若不实测就直接照搬泛化空 `catch` 检测（`~90%` FP）、`dsh-tool-testkit`（用途误判）、`additionalProperties` Linter（已 `10/10`）、或 `SKILL.md` T0 Linter（已全达标 `Jaccard <= 0.19`），只会把更多注意力继续浪费在低价值扫描器上。

---

## 三、三刀核心决策：补充（ADD）× 剔除/冻结/撤回（PRUNE）× 更新（UPDATE）

### 刀 1 · 补充（ADD —— 只补被实验实证有缺口、高杠杆、贴合 DSH 原生的硬能力）

| 编号 | 补充项 | 系统面 | DSH 原生支撑（零改 `vendor/dsh`） | 针对的实测缺口（对应实验） |
|---|---|---|---|---|
| **ADD-1** | **宿主工具契约枚举矩阵**：挂载真实 10 工具，断言 `additionalProperties: false` 与 `ASYNC_HOST_TOOLS (7)` / `SYNC_HOST_TOOLS (3)` 互斥穷举 | S1 `tests/` | `real-cabinet-harness` | 防堵侧门漂移与异步超时遗漏（实验 1、3、10） |
| **ADD-2** | **Eval 新增“真实开启 `enable_compaction`”专簇 + `brain-hooks` 订阅 `compaction/summary` 调用 `host.invalidateSessionPromptSnapshot(sid)`** | S1 + S2 | `compaction-basic` + `agent.ts:682` 序列重置 | 消除 `harness-adapter.ts:362-364` 禁用盲区（实验 6）与压缩后热记忆陈旧（实验 9） |
| **ADD-3** | **激活 DSH 原生 `timeout-policy`（7 异步工具声明 `timeoutMs` + `exec.signal`）+ 两段式 Ring 2 熔断（Stage 1 `post-execute` block → Stage 2 `pre-step` `{ kind: 'reject' }`）** | S2 `host/` + S1 | `guard/timeout-policy` + `PostToolDecision` / `PreStepDecision` | 终结异步工具 `TOOL_TIMEOUT` 空转（实验 3）与无界换参死循环（同时防止 `reject` 吞回复） |
| **ADD-4** | **协调器故障/真 RMW/原生中断加固**：消除回退主席、补 `syncErrors` 回滚、`deleteRoutine` `await` 后重读、真持 `AbortController` + 原生 `subagents.interrupt`、先落盘后 `followup`、保 `BUG-095/096` 多子代理写互斥 | S2 `host/` + S1 | `subagents.interrupt` + `dsh-llm-replay` Cut-Point | 命中实验 8A/8B & 实验 9 实锤缺陷 |
| **ADD-5** | **基于 `ifc-hooks.ts:637` 拦截外部 `mcp__*` HTTP-200 静默故障，并修正 `dispatch-coordinator` 报错空输出误标 `done`** | S2 `host/` + S1 | `PostToolDecision.additionalContexts` | 保留声明式 5 工具 DTO，堵住 MCP 200 编造与错误结算标 `done` |
| **ADD-6** | **Runner/CI 封堵 `DSH_SNAPSHOT=refresh` / `CABINET_UPDATE_SNAPSHOTS=1` / `UPDATE_SNAPSHOTS` / `VITEST_UPDATE_SNAPSHOT` + Lossy Printer 必需标记校验** | S1 `checks/` | `checks/test/run.ts` + `prompt-and-schema-snapshot` | 堵住真实环境变量快照刷绿漏洞（`RE-51 Ch.03` Gate 03） |
| **ADD-7** | **CDP 写旅程后端真态核验（`webui-frozen-journeys.ts` `J1/J3/J4/J5/J7/J8` 盘/API 校验）** | S1 `probes/cdp/` | `readFileSync` / 状态校验 | 扭转写旅程仅看 DOM 的盲区 |
| **ADD-8** | **门禁退役规程（`protection-floor.test.ts` + `gates.baseline.json`）+ 3 热点拆瘦 + 零依赖 Mulberry32 Nightly 探针** | S1 `docs/` & `probes/` | `probes/diagnose/nightly-invariants.ts` | 停扩词法门、降超千行熵增、离线抓时序违例 |

### 刀 2 · 剔除 / 冻结 / 撤回（PRUNE / FREEZE / RETRACT）

| 编号 | 剔除 / 冻结 / 撤回项 | 实测证伪依据 |
|---|---|---|
| **PRUNE-1** | **撤回初稿 `S1-01` 中的“泛化扫 `.catch(() => {})` / 空 `catch` 门禁”** | **实验 2**：`src/host/` `14/15` `.catch` 与 `11/11` 空 `catch {}` 为良性隔离，规则误报高达 `~90%` |
| **PRUNE-2** | **撤回引入 `dsh-tool-testkit`、“检查 `additionalProperties: false`”与“新增 `SKILL.md` 字数/Jaccard 描述冲突 Linter”** | **实验 3 / 5 / 8C**：`tool-testkit` 非参数模糊器；`10/10` 工具已设 `additionalProperties: false`；13 份技能全达标（元词 `<=104w`、正文 `<=97L`、Jaccard `<=0.19`） |
| **PRUNE-3** | **冻结 Markdown/Note/Backlog 元治理规则扩容**（Gate 13–16 与 `v2-gates.test.ts` 不再添词法细则） | **实验 4 & `261209`**：已有 `2,010` 行门禁 + `1,127` 行 Gate 16 单块，词法层边际收益已枯竭 |
| **PRUNE-4** | **冻结旧式 `MockCtx` 客户端巨石测试文件膨胀**（`cabinet-ui-slots.spec.ts` 等；新增用例走 `dsh-client-test-runtime` + `dsh-remote-mock`）；**保留 `BUG-659`（`cabinet-panel.tsx:180-186`）与 `BUG-095/096`（`ifc-hooks.ts:466-474`）** | **实验 4/7 & 对抗核查**：避免假 mock 继续膨大，同时不误伤既有安全/UI 保护 |
| **PRUNE-5** | **尊重 `docs/testing.md:11` 既定合同**：保留 `@deepseek-ai/dsh-launch-environment` 声明，不采用 `dsh-loader-smoke`，不设空转 `retryPolicy` 静态门禁，不接入 `auto-review` / `otel` / `fast-check` | **实验 5 & 对抗核查**：消除伪需求与不必要重依赖 |
| **PRUNE-6** | **守住 `notes/rejected/` 既有红线**：零外部重型 Eval 框架、零 PR 覆盖率/VLM 卡口、零高误报 PBT 阻断 PR、零 `Direct-Refine`、零 `vendor/dsh/` 修改 | 对齐 [2026-11-29 否决记录](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与 `AGENTS.md` |

### 刀 3 · 更新（UPDATE）

| 编号 | 更新对象 | 具体改造方向 |
|---|---|---|
| **UPDATE-1** | **修正本研究初稿两篇材料及 12 项对抗审查真理** | 已全数同步至 `README.md` 与正文：`MODEL.md §1.8`、Lossy Printer 原意、Eval `33` 题、`growth` 0 await / `routine` 真 RMW、7 异步 vs 3 同步工具、两段式熔断、`compaction/summary` 刷新、原生 `subagents.interrupt`、真快照环境变量、保留 `BUG-659`/`095`/`096` & 领域 DTO。 |
| **UPDATE-2** | **按缺陷 Pareto 内聚拆解 `1,000+` LOC 热点** | `dispatch-coordinator.ts`（拆 `dispatch-settlement.ts`）、`memory-hub-panel.tsx`（分段/助手拆解）与 `probes/diagnose/diagnose-core.ts`（拆 `diagnose-smells.ts`），保行为通过 `pnpm dup` 与 `pnpm lint`。 |
| **UPDATE-3** | **Eval 与文档对齐更新** | 保留 `N=33` 快跑基线，增加 `enable_compaction` 专簇、`seed`、`NOT TESTED` 独立分母与 Rubric 预检，并同步 [docs/testing.md](../../../docs/testing.md)。 |
| **UPDATE-4** | **客户端与 `probes/cdp/` Oracle 升级** | 在 `tests/README.md` 冻结 `MockCtx` 并新增 `dsh-client-test-runtime` + `409` 状态流转用例；`webui-frozen-journeys.ts` 6 条写旅程补全磁盘/API 持久化验证（保留 `BUG-659` 与 `webui-ux-walk.ts` 原样）。 |

---

## 四、统一落地映射：S0–S6 收口总方案（已落地归档）

> 原先分散的 A–E 五张候选蓝图已在 3 轮对抗核查后合流为 [261214-harness-and-runtime-hardening-plan.md](../../_archive/settled_issues/261214-harness-and-runtime-hardening-plan.md) 的 **`S0 → S6`** 垂直切片流水线：

- **S0**：同步 12 项对抗审查修正、建立总方案 Issue + 六层自证闭环（Goal & Proof of Correctness）并即时提交基线；
- **S1（P0 · 协调器止血 & 压缩连续性）**：`routine-coordinator`（`L147,203-214,379-383,396-402,472-489`）、`dispatch-coordinator`（启动 `AbortController` + 原生 `subagents.interrupt` + 禁空错转 `'done'`）、`matter-coordinator` & `seat-lifecycle` 回滚与孤儿回收、`growth-coordinator`（`L689-748` 回滚）及 `service.ts` + `brain-hooks.ts` `compaction/summary` 快照失效刷新；
- **S2（P0 · 工具超时 / 两段熔断 / 并发隔离 / MCP 200）**：7 异步工具真接 `timeoutMs` + `exec.signal`、两段式 Ring 2 熔断（`post-execute` block → `pre-step` reject + trace + `diagnose`）、保 `BUG-095/096` 多写者规范路径互斥 + `4,000` 字符信封落盘溢出、外部 `mcp__*` HTTP-200 告警；
- **S3（P1 · 研发门控 & Eval 精度）**：`checks/test/run.ts` 拦截四类快照刷新环境变量（`--allow-snapshot-refresh` 仅本地有效）、Lossy Printer 关键标记断言、`host-tool-contract-inventory.spec.ts`、Eval `enable_compaction` 专簇与 `NOT TESTED`/`seed`/Rubric 前检、`docs/testing.md` 对齐；
- **S4（P1 · 客户端真实运行时 & CDP 写路径真态）**：`webui-frozen-journeys.ts` `J1/J3/J4/J5/J7/J8` 后端/磁盘持久化核验、`tests/README.md` 冻结 `MockCtx`、新增 `tests/client/cabinet-panels-runtime.spec.ts`（含 409 冲突）；
- **S5（P2 · 门禁冻结/退役、热点拆解 & 零依赖 Nightly 探针）**：`docs/policy.md` 冻结词法扩容与退役机制、`dispatch-coordinator`/`memory-hub-panel`/`diagnose-core` 内聚拆解、`probes/diagnose/nightly-invariants.ts`（Mulberry32 属性 + 离线 LTL 时序检查）+ 正负控快测；
- **S6（闭环 & 归档）**：`notes/implemented/architecture/` 决策 Note 原地挂链、Node 24 全量 6 层底线跑通、`settled_issues` 结案归档。
