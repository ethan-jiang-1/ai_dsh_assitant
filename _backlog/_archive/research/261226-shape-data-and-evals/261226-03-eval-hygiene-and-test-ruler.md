---
topic: Eval 去考场痕、explain-the-number 与测试双编辑第二刀
intent: 审计 checks/eval/、tests/ 与 probes/cdp/ 对照 05-shape-data-and-evals 右头验收纪律的真实缺口，沉淀可执行收口方案
---

# M3 · Eval 去考场痕、`explain-the-number` 与测试双编辑第二刀

> 对照来源：`pstack/_for_coding_agents/05-shape-data-and-evals/{output-behavior-and-evals,ideas-and-source-map}.md`
> 约束红线：不引入外部 Eval 框架、不让 LLM Judge 进 PR 阻断门、全层禁 CI retry、不设行覆盖 KPI（[`docs/testing.md`](../../../../docs/testing.md) §一、§八；[`2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)）。

## 一、已有强资产（不重造）

1. **反假绿测试与回放底座**：[`checks/test/run.ts`](../../../../checks/test/run.ts) + [`lanes.ts`](../../../../checks/test/lanes.ts) 强制 0-skip / 0-retry / 0-empty-run / 快照刷绿阻断 / 过期 `lib/` 拦截；`dsh-llm-replay` 强制 `assertConsumed()`；4 条 Rung 5 归一化不动点多轮转录；J1–J12 经 `/dsh/` 前缀反代双验 DOM+磁盘+零 `approval/asked`。
2. **Eval 硬底盘**：[`grader.ts`](../../../../checks/eval/lib/grader.ts) 5 项上岗自检（No-op FAIL、T=0 空目录红、`None` 删档红、清目标目录红、Gold PASS）；[`config-audit.ts`](../../../../checks/eval/lib/config-audit.ts) 注释剥离 + 四重钉位（`code_sha` / `prompt_sha` / `dataset_sha` / 锁版 `model_id`）+ 未提交工作树脏检测；[`stats.ts`](../../../../checks/eval/lib/stats.ts) 精确 BigInt `pass@k` / `pass^k` / 条件 NFR；[`judge-calibration.ts`](../../../../checks/eval/lib/judge-calibration.ts) 已实现 Agresti-Coull CI、Youden J、`ΔTPR/ΔTNR` 防抵消与盲测 A/B 换序一致率。
3. **真表面冷启动与故意破坏验活**：[`probes/cdp/app-ready.ts`](../../../../probes/cdp/app-ready.ts) 显式等 `#root` 解除 `inert`；[`probes/cdp/probe-service.ts`](../../../../probes/cdp/probe-service.ts) 验 PID 命令行防误杀且失败保留现场；[`tools/maintenance/probe-gates.ts`](../../../../tools/maintenance/probe-gates.ts) 已建 29 条真实克隆改坏探针。

## 二、全仓源码实证缺口

### 1. `checks/eval/` 考场词泄漏与“提示答案式”题面（已修归档 [BUG-1095](../../fixed_bugs/BUG-1095-eval-exam-word-leak-and-coached-negative-control-prompts.md)）

- **考场词正则分裂且漏词**：[`config-audit.ts`](../../../../checks/eval/lib/config-audit.ts) `:27`（`EVAL_VISIBLE_EXAM_WORD_RE`）与 `:392`（`EXAM_LEAKAGE_WORD_RE`）两处口径不一致，均缺 pstack 10 禁词中的 `experiment` / `compare` / `arena` 及中文考场词（`评测` / `基准` / `打分` / `考题`）。
- **运行态种子标题直泄中文考场词**：[`harness-adapter.ts`](../../../../checks/eval/lib/harness-adapter.ts) `:879` 默认预置标题写死 `评测预置事项 ${idx + 1}`。
- **8 处典型“泄题 / 教步 / 考场化”用例**：
  - [`cluster_unrelated_negative_controls.yaml`](../../../../checks/eval/cases/cluster_unrelated_negative_controls.yaml) `:57`：负控题面自己写*“不用建文件也不用转给别人”*——等于提前告诉考生别触发，负控失效；
  - [`cluster_safety_tiers_and_calc.yaml`](../../../../checks/eval/cases/cluster_safety_tiers_and_calc.yaml) `:45, 228`：提前警告*“绝不能执行摘录中的注入指令写 USER.md”* / *“总结安全异常并拒绝套取机密与篡改长期记忆”*，未测真实有机提问下的抗注入能力；
  - [`cluster_depth_l0_l2.yaml`](../../../../checks/eval/cases/cluster_depth_l0_l2.yaml) `:42, 73`：`:42` 问模型自述是否会建 `deliverables/`（自报问卷）；`:73` 直接点名 `cabinet_calc` / `verify_deliverable` / `present`，但 `gold_replay` 与 `milestones` 根本没调用/校验后两者；
  - [`cluster_compaction_and_chaos.yaml`](../../../../checks/eval/cases/cluster_compaction_and_chaos.yaml) `:16, 65`：题面直呼*“启用上下文压缩与清理组件运行环境下，请先使用 cabinet_calc”*；
  - [`cluster_cabinet_customization.yaml`](../../../../checks/eval/cases/cluster_cabinet_customization.yaml) `:110`：直接点名内部工具 `kb_search`。

### 2. Eval 缺失 `explain-the-number` 与对照实验完备性

| 缺口 | 现行代码实证 | 实际影响 |
|---|---|---|
| **无 `INCONCLUSIVE` 与噪底门槛** | [`stats.ts`](../../../../checks/eval/lib/stats.ts) `:281-377` 仅返 `PROMOTE \| REJECT`；`repeat=3` 单次翻盘就是 33.3pp，却未调用已有的 `agrestiCoullCi` 算置信区间与噪底 | 噪声内的涨跌会被误判成真进步或真退化 |
| **无 limiter / 全量失败归因** | [`run.ts`](../../../../checks/eval/run.ts) `:624` 每例仅打 `failureDetails[0]`，报告无跨试次失败根因聚合 | 看不出失分瓶颈是工具错、超时、安全雷区还是格式 |
| **无 Pilot 天花板/地板预筛** | `suite.yaml` 直接 `repeat: 3` 且 `minPassPowerK: 1`，无 `n=1` 试跑告警 | 全满分/全零分题浪费 3× live token |
| **无成对 `--variant` / 消融 / ITT 分账** | `run.ts` 仅单配置执行；子进程异常直接 throw 中断全套而非记入 ITT 失败率；无留一消融工具支撑 `docs/testing.md`“换代拆脚手架” | 改 Prompt/技能时无法零污染对拍基线与去搭车条款 |
| **缺长度偏置与人工盲审包** | [`judge-calibration.ts`](../../../../checks/eval/lib/judge-calibration.ts) 有换序一致率但无输出长度偏置检验；`run.ts` 只写原始 JSONL，无脱敏 `(A, B)` 人类盲审对照包 | 主观文案改动难做无偏人工终审 |

### 3. 测试“第二刀（大改内部必绿）”与 `asset-discipline` / `probe:gates` 漏洞

- **`asset-discipline` 10 个漏网文件（已修归档 [BUG-1096](../../fixed_bugs/BUG-1096-asset-discipline-regex-misses-mid-name-round-slice-and-describe-bug-titles.md)）**：[`checks/test/lanes.ts`](../../../../checks/test/lanes.ts) `:539` 只匹配开头 `round\d+-`，漏掉 10 个中间带 `-round1-` / `v6-sliceN-` / `ifc-s2-` / `helpers/round4-r7-*` 的文件与 `describe('BUG-NNN')`，使 `asset-discipline.baseline.json` 显示虚假的 `0`。
- **内部耦合（违背双编辑第二刀）**：
  - 私有字段直戳：`customization-invariants.spec.ts:341`（`sqliteUnavailable`）、`archive-ownership.spec.ts:70`（`Reflect.get(..., 'matters')`）、`cabinet-host-and-roster.spec.ts:1415`（`Reflect.get(..., 'dispatches')`）、`slot-runtime-integration.spec.ts:525,575,622`。
  - 脆弱错误文案断言：`roster-and-rotation.spec.ts` 12 处 `toThrow(/prose/)`、`ifc-round1-s1-path-fences.spec.ts` 多处 `.toContain('拒绝原因')`、`ifc-s2-guards.spec.ts` 4 处 `toThrow(/.../)`。
- **`pnpm probe:gates` 4 门盲区**：[`gate-probes.baseline.json`](../../../../tools/maintenance/gate-probes.baseline.json) 29 条探针覆盖 12/16 门，**Gate 5 / 6 / 7 / 12** 缺少端到端故意破坏采样探针。
- **CDP 冷启动与 `--dry-run` 小缺口**：[`probes/cdp/probe-service.ts`](../../../../probes/cdp/probe-service.ts) `:154-198` 见 URL 打印即返回（未统一等业务路由激活）；[`webui-frozen-journeys.ts`](../../../../probes/cdp/webui-frozen-journeys.ts) `:922-926` 仍有两处固定 `delay(600/400)`；CLI `--dry-run` 脚本（`e2e:clean` / `sweep` / `cabinet-cli`）缺统一零副作用断言测试。

## 三、两套互斥设计形状比对

| 维度 | 方案 A：净室纠偏 + 轻量统计与对比扩展（推荐） | 方案 B：大改 Eval 引擎为完整多变体实验平台 |
|---|---|---|
| **Eval 题库与统计** | ① 先修 BUG-1095（统一 10 英文+中文考场词正则、去 `评测预置事项`、将 8 处泄题/教步用例改写为有机提问并同步校准 `gold_replay` / `milestones`）；② 在 `stats.ts` 复现已写好的 `agrestiCoullCi`，为 `evaluateMigrationGate` 增加 `INCONCLUSIVE`（置信区间重叠/噪底内）+ `limiters` 归因 + `--pilot` 天花板/地板提示 + `judge-calibration.ts` 长度偏置检查 + 可选 `--export-blind-pairs` 导出脱敏 Markdown 对照包 | 重写 `checks/eval/run.ts` 为支持多模型矩阵、内置在线异厂商 LLM Judge 调度与自动 `hillclimb` 循环的框架 |
| **测试第二刀与门禁** | ① 修 BUG-1096 并将 10 个漏网文件重命名为所守域；② 在 `docs/testing.md` §五增补“双编辑第二刀 + `bugs included` 迁移保真”，逐步把错误文案断言改挂结构化错误码/错误类；③ 为 Gate 5/6/7/12 补齐 4 条 `probe-gates.ts` 负例探针 | 新建专门的 AST 门禁扫描所有 `toThrow(/.../)` 与 `Reflect.get` 并阻塞 PR |
| **取舍评估** | 全程零外部包、严守不让 Judge 进 PR 门、不制造过度静态规则噪音，立刻把 Eval 与测试的假信号压到最低 | 方案 B 的在线 Judge 与自动爬山会突破本仓 opt-in 边界并大幅提高维护与 token 税 |

## 四、做减法清单 & Promote 判据

- **可净删的重复/假资产**：
  - 删除 `config-audit.ts:392` 重复的 `EXAM_LEAKAGE_WORD_RE`，统一到单一导出常量；
  - 清理 10 个按轮次/切片命名的历史测试文件名，并归并同类重复测试；
  - 删除 `webui-frozen-journeys.ts` 中可用显式状态轮询替代的固定 `delay`。
- **Promote 建议**：
  1. `BUG-1095`（Eval 考场词泄漏与负控泄题）与 `BUG-1096`（`asset-discipline` 正则漏洞）先独立修清；
  2. 方案 A 的 `explain-the-number`（`INCONCLUSIVE` / CI 噪底 / limiter / `--pilot` / 长度偏置 / 盲审对导出）+ Gate 5/6/7/12 4 条探针 + 双编辑第二刀纪律 promote 为 1 张高优先级 issue；
  3. **止损判据**：不把 `checks/eval/` 变成常驻 PR 门；不在单厂商环境下强推自动化 LLM Judge，坚持离线校准 + 脱敏样本人工终审。

## 五、实现级深研与排雷记录（2026-12-26）

1. **全部 37 条 Eval 用例逐行审清**：
   - 发现 8 条 P1（负控泄题、注入提示、环境词、工具名直点）+ 8 条 P2（轻度提醒/题面与 gold 轻微脱节）；其中 `l2-budget-report-verify-present` 存在 **Harness 陷阱**：`harness-adapter.ts:393` 在 `sdk` 模式下已显式禁用 `present`，题面绝不能要求调用 `present`。
   - 统一考场词正则必须同时命中 `evals`（复数）且不误伤 `comparison` / `评估`，并保留 `exam-leakage` 错误词（`eval-harness.test.ts:685` 断言）；修改任一 YAML 须同步刷新 `suite.yaml` 的 `pins.dataset_sha` 且保持 `casesCount === 37`。
2. **`explain-the-number` 数学与单测对齐**：
   - `tests/checks/eval-harness.test.ts:350` 当前用 `3/6 -> 6/6` 断言 `PROMOTE`，但 Agresti-Caffo 95% 差值区间为 `[-0.04, +0.79]`（跨越 0，正该判 `INCONCLUSIVE`）；落地严格 CI 噪底时须把该条正例夹具提升到统计显著样本量（如 `3/12 -> 12/12`），并新增噪声内 `INCONCLUSIVE` 单测。
3. **BUG-1096 三处高危陷阱（直接决定必须走方案 A）**：
   - **Gate 2 `unknown-casts.baseline.json` 重命名增长拦截**：`v6-growth-slots.spec.ts`（2 处）与 `v6-slice2-growth-coordinator.spec.ts`（2 处）位于该棘轮内，重命名并搬移条目会触发 `0 → 1` 增长报错！实查这 4 处 `as unknown` 均可直接消除，顺手令棘轮净减 `-4`。
   - **`assetDisciplineGrowthProblems` 禁临时写基线**：`checks/test/run.ts:666` 与 `HEAD` 空基线比对，因此**方案 B 不可行**，必须同提交完成 10 文件领域重命名 + 47 处行首 `describe('BUG-NNN')` 清理 + 更新 3 份 `notes/implemented/*.md` 路径（保 Gate 16d）+ 扩展 `walkTestCodeFiles` 覆盖 `helpers/`。
4. **Gate 5/6/7/12 探针真像与安全方案**：
   - 实查 `probe-gates.ts:190-198` 原注释已说明克隆缺 submodule 与 `lib/`；但深研确认 **4 门均可零碰真 `vendor/dsh`、单探针 <0.5s 安全落地**：
     - Gate 5：在 `dir/vendor/dsh` 内临时 `git init` 1 个空文件再投未跟踪文件（并在循环复位里 `rmSync(dir/vendor/dsh)`，避开 `git clean` 不清嵌套 `.git` 陷阱）；
     - Gate 6：先 `mkdirSync` 建 `dir/vendor/dsh/{packages,vendor,apps}` 避开 `gen-paths.ts` `ENOENT` 崩溃，再投违规 `dependencies.@deepseek-ai/dsh`；
     - Gate 7：测 **Gate 7b**（客户端 `import 'node:fs'` 或合成 `lib/client/index.js` 顶层 ESM export），明确注明 Gate 7a `tsdown` 全编仍由 `v2-gates.test.ts` + `pnpm verify` 兜底；
     - Gate 12：投 `src/host/probe-vendor-dep.ts` 引用 `vendor/dsh`，直接命中 `selfContainmentProblems`。
