---
topic: 质量门禁与回归测试资产的复核——FAQ 32 的可借边界、本仓实测家底与成本账
intent: 把上游 FAQ 32（门禁/抑制/绕过经济学）与本仓 17 道门、23 条负控探针、600+ 条用例逐条对照，用本机实测耗时与计数回答「还能借什么、我们这套到底硬不硬、钱花得对不对」，并标出三个真缺口
---

# 质量门禁资产复核：FAQ 32 能借的只剩两条半，我们的问题是分配不是速度

> 调研时间：2026-12-09 ｜ 基线：`c2caeaf`（master，V2 16 门 + `wiring` 元门禁）｜ 机器：arm64、Node 24.23.0、warm cache
> 证据：`pnpm verify` / `pnpm test` / `pnpm probe:gates` / `pnpm typecheck` / `pnpm lint` / `pnpm dup` 与 `git grep` 计数，命令见 §八。
> 未复测：`cdp:journeys`（需 Chrome，本机未起）与 `walk:dirty`；成本沿用 [`docs/reference/commands.md`](../../../../docs/reference/commands.md) 既有口径（`pnpm e2e` ~27s、`pnpm e2e:full` ~100s），不当实测引用。

## 结论先行

1. **借鉴空间已经很小。** FAQ 32 拆成 10 条可执行主张，本仓 **5 条已有等价物**——其中 E2 异源裁判 / P2 跳过即失败 / E4 先红后绿 **3 条明确比 DSH 更硬**（用例级 skip 即 fail、采样层负控是 DSH 没有的东西、金样走归一化不动点），E1 判定面分层 / P1 空语料无绿 2 条与 DSH 同级但落成了可执行体；**3 条只做到一半**（抑制账本、准入记录、效力账本），**2 条真空**（入口配置指纹、绕过率度量）。真正值得动手的只有两条半——G1、G2 两条真空 + G3 半条卫生问题（§四）；X4 绕过率度量本仓抑制存量只有 17 处，记了也是给 17 个数记账，不急。
2. **我们比 DSH 干净，靠的不是自律而是拒了一个 KPI。** DSH 1,732 处抑制标记里 1,070 处是 `v8 ignore`——那是它「逐文件 100% 覆盖率」的直接税。本仓拒了覆盖率 KPI（[`docs/testing.md`](../../../../docs/testing.md) §八），于是 `v8 ignore = 0`、`jscpd:ignore = 0`，抑制存量 **17 处**（15 条 `oxlint-disable-next-line` + 2 条测试里的 `@ts-expect-error`）。**否决一个坏指标，比事后建一套抑制审计器便宜一个数量级。**
3. **速度不是问题，分配是。** `pnpm verify` 17 道门 **6.7s**、`lint` 3.8s、`dup` 0.35s，机械门禁便宜到可以忽略；贵的只有 `typecheck` 15.8s 与 `test`（冷缓存 61.7s / 暖缓存 25.9s）。两种口径下 `gate-sampling` 都是套件的**关键路径**（暖 20.9s / 冷 57.6s），而同一份证据在 CI 里还要再跑一次。
4. **注意力倒挂。** 4/17 道阻塞门守的是可判定性最低的文档/台账面（① 词法层），而 `tests/checks/v2-gates.test.ts` 2304 行里 **1116 行（48%）**在给这 4 道门补解析器与边角用例。[`docs/policy.md`](../../../../docs/policy.md) §二.5 已经冻结这类扩张——本复核用数据支持这条冻结，并建议把它从「冻结扩张」升级为「同等注意力换更强判定面」。
5. **最贵的资产没有地板。** 23 条负控探针是本仓最强的判定资产（DSH 没有等价物），但删掉一条探针、或整锅端掉一道门（连核带导出带文档行），**全仓不会有一处变红**。门禁可以退役，退役必须留痕——现在这个动作是免费的。

---

## 一、先把 FAQ 32 压成可执行的东西

原文五篇 + answer，真正能落地的只有 4 台发动机 + 2 条原则。凡是不能落到「跑什么命令、红在哪一行」的段落，本复核一律不算主张。

| # | 主张 | 一句话 |
|---|---|---|
| E1 | **判定面分层** | 词法/语法/类型/依赖图能算死；覆盖率、快照、散文只能采样；前一道门的绿不给后一道担保 |
| E2 | **异源裁判** | 被测者不能同时是裁判：期望值由作者维护、只读、不由 `record` 覆写 |
| E3 | **抑制账本** | 禁文件级宽豁免、新增必带具体理由、只盯增量不刷存量、定期清理失效豁免 |
| E4 | **先红后绿** | 写完门禁先塞一个目标 bug 看它红；从没红过的门等于没装 |
| P1 | **空语料无绿** | 扫到 0 个目标却返回 0 是假绿；绿灯日志必须带分母 |
| P2 | **跳过 ≠ 通过** | 非 `allowFailure` 项 `skipped` 与 `failed` 等价；信号自杀不得冒充 `passed` |
| X1 | **入口焊死** | 配置/规则集本身要指纹化，防暗降级 |
| X2 | **效力账本** | 记「这道门拦过几次真 bug」，否则空跑的门永远混在绿阵列里 |
| X3 | **准入/阻塞/退役** | 准入六问、新门先 `report` 观测、退役写清「原来挡的那类谁兜底」 |
| X4 | **绕过率不是可选指标** | 只看告警率与误报率，所有质量数字系统性虚高 |

## 二、逐条对照本仓（10 条 × 现状）

判定口径：「更强」= 比 DSH 原生做法更硬且已有负控证据；「半个」= 机制在但缺一环；「缺口」= 没有任何机械手段。

| 主张 | 本仓现状 | 判定 | 证据 |
|---|---|---|---|
| E1 判定面分层 | 四平面正交分工 + 五级台阶按事故成本排序，`docs/testing.md` 即宪法 | **已有** | [`docs/testing.md`](../../../../docs/testing.md) §一/§五 |
| E2 异源裁判 | 多轮金样 `session.vN.jsonl` 既是回放输入又是期望；CI 钉 `DSH_SNAPSHOT=replay` 只读；`refresh` 后 diff 人工过目；「验世界不信自报」写进宪法 | **更强** | `tests/fixtures/scenarios/`；`docs/testing.md` §七 |
| E3 抑制账本 | 测试区禁文件级 `@ts-nocheck`/`eslint-disable`/`oxlint-disable`；`reportUnusedDisableDirectives: "warn"` + `--deny-warnings` 让失效豁免直接红 | **半个** | [`checks/test/lanes.ts`](../../../../checks/test/lanes.ts) `testDirectiveProblems`；`.oxlintrc.json` `options` |
| E4 先红后绿 | `probe:gates` 23 条探针 × 每探针二态声明（`catch` / `miss`），CI 独立步骤 + 套内再跑一遍；门模块必须 `exit 2` 拒绝裸跑（BUG-118） | **更强** | [`tools/maintenance/probe-gates.ts`](../../../../tools/maintenance/probe-gates.ts)；`tests/checks/gate-sampling.test.ts` |
| P1 空语料无绿 | `nonEmptyCorpusProblems` 13 处守在门 1/2/8/12 的取样点；测试跑器核验真实执行用例数 > 0 | **已有** | [`checks/gates/shared.ts`](../../../../checks/gates/shared.ts)；`checks/test/run.ts` |
| P2 跳过 ≠ 通过 | 非 `live` 车道 `skipped > 0` / `todo > 0` 直接 fail（比 DSH 严：DSH 只对门禁聚合做，我们对用例级做）；`BLOCKED` 绝不进绿名单 | **更强** | `docs/testing.md` §七；`testDirectiveProblems` 禁 `.skip`/`.only` |
| X1 入口指纹 | **无。** `.oxlintrc.json` 可被改成 `off`、被塞进 `ignorePatterns`、`overrides.files` 可被收窄，零信号 | **缺口** | `git grep oxlintrc -- checks tests` 只命中 hook 安装测试 |
| X2 效力账本 | 半张：测试名里引了 **344 个不同 BUG 号**、门实现里引了 13 个，但没有任何按门的汇总，「这道门今年拦住过几次」要人工 grep | **半个** | `git grep -oh -E 'BUG-[0-9]+' -- tests \| sort -u \| wc -l` → 344 |
| X3 准入/阻塞/退役 | 准入有宪法（新门必须消灭可复现缺陷类 + 配负例红测）、退役有去处（`notes/rejected/`）；缺**逐门准入记录**，阻塞权一律硬阻塞、没有 `report` 观测期 | **半个** | `docs/policy.md` §二.5；`notes/rejected/process/2026-11-30-*` |
| X4 绕过率度量 | **无。** 不统计新增抑制数、无 `--no-verify` 计数（钩子旁路走 `CABINET_SKIP_*_HOOK=1`，不记账） | **缺口** | `tools/maintenance/install-hooks.ts` 注释 |

**合计：5 已有（其中 3 条明确更强）、3 半个、2 缺口。** FAQ 32 对本仓的边际价值，就是把 X1/X2/X3 三条补完——它不提供新架构，只提供一张检查清单。

## 三、实测家底

### 3.1 门网络拓扑

- **17 个 check** = `wiring` 元门禁 + 16 条门，四组各 4 条（架构边界 / 宿主构建 / 安全隔离 / 文档协作）。
- **`wiring` 只守一个方向**：`verify-checks.ts` 导出的每个核必须被 `run.ts` 真实调用。反向（整门删除）不守，见 §四 G1。
- **只有 1 道门带 `slow`**（gate 7 双端构建新鲜度），即 `verify:fast` 只跳它一道；`pre-push` 用 `verify:fast`，所以**构建新鲜度不在 push 前拦**，由 CI 兜底。
- **实现体量**：`checks/gates/*.ts` 5,228 行 + `checks/verify/*.ts` 约 1,400 行。`architecture-boundary.ts` 1,085 行（门 1–4，最高价值面）；`resolution.ts` 842 行（门 6b + `wiring`）。

### 3.2 抑制账本实测（本仓 vs DSH）

| 族 | 本仓 | DSH 实测 | 说明 |
|---|---:|---:|---|
| `oxlint-disable*` | 15（全带 `-- 理由`） | 373 | 15 条理由**逐字相同**，见 §四 G3 |
| `v8 ignore` | 0 | 1,070 | 拒覆盖率 KPI 的直接收益 |
| `jscpd:ignore` | 0 | 98 | 同上（无逐文件覆盖压力） |
| `@ts-expect-error` | 2（均在 tests，均带说明） | 191 | `ban-ts-comment` 的 `minimumDescriptionLength: 10` 与 DSH 同级 |
| `as unknown` | 35 处 AST 指纹（20 文件） | 基线棘轮 | 我们额外要求**陈旧基线项直接红**，比 DSH 的「跑 `--prune` 才收敛」更硬 |
| **合计** | **17** | **1,732** | 本仓 TS/TSX 约 99.8k 行，抑制密度 ≈ 0.17‰ |

这组数字不能直接比强弱：DSH 的 1,070 条 `v8 ignore` 是覆盖率门禁**逼出来**的，删掉 KPI 就没有这笔债。可迁移的教训是**否决坏指标优先于审计坏行为**，不是「我们的抑制更少所以治理更好」。

### 3.3 负控三层（本仓最强的一块）

| 层 | 载体 | 抓什么 | 规模 |
|---|---|---|---|
| 核层 | `tests/checks/v2-gates.test.ts` | 把夹具直接喂给门核，证明判定正确 | 2,304 行 / 40+ 用例 / 覆盖门 1–16 + `wiring` + `--gate` 选择 |
| 采样层 | `tools/maintenance/probe-gates.ts` + `tests/checks/gate-sampling.test.ts` | 在一次性 clone 里注入缺陷，跑**真入口**，比对「目标门翻红 + 输出含专属标记」 | 23 条探针，当前全部 `expect: 'catch'`（`miss` 档机制保留作「已知未覆盖」留白，BUG-119/120/121 修好后已全部升格） |
| 入口层 | gate-sampling 的第一个 `it` | 每个门模块裸跑必须 `exit 2`，不许静默 exit 0（BUG-118） | 12 个模块 |

采样层是**本仓独有**：DSH 只在散文里写「哪些组合会给假绿」，我们把「这条缺陷该被哪道门抓住」做成了可重跑的执行体。三条真实漏检（BUG-119 去尾斜杠绕过、BUG-120 只扫已跟踪文件、BUG-121 只扫 `.mjs`）全部长在采样层——核层单测永远测不到。**判据也做对了**：非零退出码不算证据，必须同时满足「目标门 FAIL + 专属文件名出现在该门自己的输出块里」，杜绝跨门串扰与同门无关子检查假绿。

**未覆盖的 4 道门**：5/6/7/12 在 clone 环境里**本来就红**（缺 submodule 检出与 lib 产物），注入缺陷无法与既有红因区分。工具注释明确写了「假绿与假红一样有害」，改由核层单测兜底。这是对的取舍，但意味着**这 4 道门的取样表达式一旦收窄，没有任何机械信号**——和 BUG-120/121 是同一类缺陷、同一个位置。

### 3.4 成本账（本机实测）

| 命令 | 实测 | 构成 |
|---|---:|---|
| `pnpm build` | 1.7s | 双端 tsdown |
| `pnpm typecheck` | **15.8s** | 4 份 `tsc --noEmit`（静态面唯一大头） |
| `pnpm lint` | 3.8s | type-aware oxlint + `--deny-warnings` |
| `pnpm dup` | 0.35s | 0 clones（`tests/` 按配置排除） |
| `pnpm verify` | **6.7s** | 17 checks；gate7 3.1s、gate2 3.0s、gate11 0.79s、gate16 0.74s |
| `pnpm test` | **61.7s 冷 / 25.9s 暖** | build 1.7s + Vitest；613 用例 / 72 文件（checks 19 · spec 50 · e2e 2 · live 1）。首跑贵在 transform 缓存（冷 64.5s vs 暖 19.0s） |
| `pnpm probe:gates` | 11.0s | 23 探针，每探针只跑自己那道门 |
| `pnpm check` | **46.6s**（暖缓存整体计时；冷缓存分项求和约 88s） | typecheck + lint + dup + test + verify |

**结论：机械门禁便宜到不该再省（17 道 6.7s，单门摊 0.4s）；贵的两处都在测试层。**

## 四、四个缺口（按性价比排序）

### G1 · 最强的资产没有地板：删探针、退整门都是免费的（最该修）

- **现状**：`probe:gates` 的探针表是 TS 里的一张 `PROBES` 常量；负控测试只断言「表内每条探针符合声明」+ `contains('符合预期')`，**没有条数下限**。删掉任意一条探针（比如 gate 16 的孤立 rejected 无入链），全套仍绿。
  同理，整门退役 = 删 core + 删 `verify-checks.ts` 导出 + 删 `run.ts` 里的 check + 删 `docs/policy.md` 表格行 + 删对应探针，`wiring` 只核「导出必被调用」，**反向不核**，于是全绿。
- **为什么值钱**：这是 FAQ 04「退役机制」缺的那一环，也是 DSH 自己栽过的坑的同构版本（语料一窄就静默放行）。我们的 `nonEmptyCorpusProblems` 守住了门的**取样**，没守住门的**存在**。
- **最便宜的修法**（二选一，都只加一个文件）：
  1. 负控测试里断言 `PROBES.length >= 23`、`describe` 覆盖的门号集合 ⊇ `{1,2,3,4,8,9,10,11,13,14,15,16}`，并断言 `run.ts` 产出的 check 名字集合 ⊇ 17 项基线；把基线写成 `checks/gates/protection.baseline.json`。
  2. 反过来用现成棘轮思路：像 `unknown-casts.baseline.json` 那样给「门 + 探针」建基线，**删除必须改基线**，改基线必须在 diff 里可见。
- **代价**：一个 JSON + 约 30 行断言，零运行成本；退役从「免费」变成「显式一拍」，正是要的效果。
- **风险**：会挡住合法的整门退役——这是设计意图（退役要留痕、要写清谁兜底），不是副作用。

### G2 · 入口侧无指纹：`.oxlintrc.json` 可被暗降级

- **现状**：本仓的「入口焊死」是**意外获得**的——`lint` 带 `--deny-warnings`，所以把规则从 `error` 降成 `warn` 不减少阻塞力。但 `off`、删规则、加 `ignorePatterns`、收窄 `overrides.files` 全都没有任何信号；`.oxlintrc.staged.json` 更是独立一份（`typeAware:false`、`reportUnusedDisableDirectives:off`），只被 hook 测试间接碰到。
- **为什么值钱**：这是 FAQ 03 里 DSH 唯一真正「焊死」的地方（`lint-rule-fingerprint.spec.ts` 钉死三套 profile 的规则数与 SHA-256）。我们的规则集比 DSH 小得多，一次指纹化就能全覆盖。
- **最便宜的修法**：一个 spec，把 `.oxlintrc.json` 里 `overrides[].rules` 的启用规则数 + 严重度归一化后算 SHA-256，钉在常量里；改配置必须先改常量（即必须在 diff 里显形）。`.oxlintrc.staged.json` 断言 `extends` 仍指向根配置。
- **代价**：约 60 行，零运行成本。**但对 Agent 是痛点**：以后每次想调一条规则都要同时改指纹，这是「昂贵但正确」的税。要不要交，取决于人类维护者是否认为「规则集被悄悄放松」是真实风险——本仓是单人 + Agent 维护，我认为**是**，因为它正是 Agent 最省力的一条近道（关规则比修 3 个文件便宜）。

### G3 · 15 处 `no-deprecated` 共用一句话，上游明令「新调用禁止」却没有机械守

- **现状**：15 条抑制逐字都是 `-- existing reader deferred per 2026-09-09 DSH policy`。上游 `vendor/dsh` 对同一批符号的 JSDoc 写着 `@deprecated Existing logic may remain unmigrated for now, but new calls are prohibited.`——**「存量可留、新增禁止」是上游给的行为契约**，我们把它抄成了注释。抄一次是留档，抄十五次是模板；模板可以被复制第十六次，且没有任何东西会红。
- **为什么值钱**：这正是 FAQ 02「近道②：假修真吞」的镜像——**没有抑制标记的抑制**。而且它绕过了本地快检（`pre-commit` 用 `typeAware:false` + `reportUnusedDisableDirectives:off`，压根看不见 `no-deprecated`），只能等 `pnpm lint` 或 CI。
- **最便宜的修法**：给这 15 处建 15 项基线（按 `file:line-symbol` 指纹，不用行号），门 2 增加一条 `deprecatedSuppressionRatchetProblems`：新增即红，陈旧项要求删除。约 40 行 + 一个基线；与 `as unknown` 棘轮完全同构，可直接照抄。
- **代价**：与 G1 同款「退役要显式」。注意这会让「顺手 read 一下弃用 API」从 1 秒变成 3 步——**这就是目的**。

### G4 ·（可选）4 道门的采样层无负控

门 5/6/7/12 的取样表达式（vendor 状态、tsconfig 图、scratch 构建、lib 闭包）改窄时无信号。低成本补法：在**真实工作树**（不是 clone）里跑一条「取样点存在性」断言——断言 `run.ts` 里这 4 道门传给核的输入非空（gate 5 的 `vendor/dsh` status、gate 6 的 `walk(src)` 源集合、gate 7 的 packageDir、gate 12 的 `libFileObjs`）。比 clone 注入便宜得多，且能覆盖 BUG-120/121 那一类「样本变空仍绿」。

## 五、效率：三张账，问题只在第二张

**第一张·机械门禁（健康到不该动）**：17 道 6.7s，最贵的 gate 7 3.1s 是双端 scratch 重建（真干活）；`lint` 3.8s 做类型感知全仓扫。这两条的成本与收益完全不成比例地划算，**不建议做任何优化**。

**第二张·测试层（看着像有一笔明显不值，A/B 测完不成立）**：

| 事实 | 数字 |
|---|---:|
| 同一份证据单独跑（`pnpm probe:gates`） | 11.0s |
| 同一份证据在 checks lane 里单独跑（冷启动隔离） | 26.0s |
| `gate-sampling.test.ts` 单文件（套内） | 20.9s / 32.6s / 34.9s（三次暖跑） |
| 同三次的 `pnpm test` 总时长 | 25.5s / 37.4s / 37.9s |
| **抽掉该文件后的对照跑** | **30.6s**（71 文件，611 用例） |
| CI 里它被跑几次 | **2 次**（`pnpm check` 内嵌一次 + 独立 step 一次） |

**结论被自己的数据推翻了**：先前的「一条测试吃掉 99% 墙钟」来自一次**冷缓存首跑**（58.2s 里 57.6s）——那一跑的 transform 本身就花掉 64.5s，整机都在慢。补做 A/B 后，抽掉这条测试的对照跑反而要 **30.6s**，落在带它时 25.5–37.9s 的同一区间内：**这台机器上套件墙钟是负载主导（±50%），拆链省下的时间淹在噪声里，无法用单次测量证明。**

一个仍然成立、但不该据此动刀的事实：它**始终是套件里最长的单个文件**，因此它在多数跑里是关键路径；`11s → 21–35s` 的膨胀也确实来自「23 个 Node 子进程 × 并发 worker 争用」。但在没有稳定的 ≥3 次中位数之前，用一次 57.6s 去推动一个车道重构，正是本复核批评别人的那种「没有成本账就做决定」。

**因此本复核把「测试层拆链」判为「测量后否决，暂不动」**，重启条件写进 [`notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`](../../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)：当**连续 3 次暖跑的中位数**里该文件 ≥ 套件墙钟的 50%、且 ≥ 15s 时才重启评估。真正眼下值得做的只有一件小事——CI 里 `pnpm check` 与独立 `pnpm probe:gates` 步骤跑的是同一份证据，可以直接并进 `pnpm check`（省一次 11s，不减任何断言），但那属测试工程收口，不改变本复核的任何结论。

**第三张·注意力（这是真正失衡的一张）**：

| 面 | 实现行数 | 负控测试行数 | 可判定性层级 |
|---|---:|---:|---|
| 门 1–4（架构边界，含 AST 指纹棘轮、导出闭集、域图） | 1,085 | 约 300 | ②③④ |
| 门 5–8（宿主/构建/组合） | 2,010 | 约 420 | ①③④ |
| 门 9–12（安全隔离/自闭性） | 498 | 约 260 | ①③ |
| 门 13–16（文档/台账）+ `markdown.ts` | **1,434** | **1,116（48%）** | **①** |

四道文档门 + 自研 CommonMark 解析器（525 行）占了门实现体的 27%、负控测试的近一半，换来的是查「链接在不在、索引对不对、frontmatter 合不合文法」——FAQ 里的第八阶（自然语言工件），绿灯只保格式。`v2-gates.test.ts` 里连续三轮（Round-2/3/4）在补转义反引号、未闭合 HTML 注释、嵌套图片、1–2 列线表格的边角——**一个自研解析器就是一个你要长期养的语言**。

值得说清的是：这四道门不是没用。本仓的维护者是人类 + Agent，`AGENTS.md`/`docs/`/`_backlog/` 就是 Agent 的输入面，索引断了、note 死链了，Agent 的上下文就断层。它们的**运行成本极低（合计 ~2.5s）**，问题不在秒数，而在**同等注意力本可以换更强的判定面**。`policy.md` §二.5 已经冻结这类扩张——本复核的补充意见是：冻结得对，但还差一句「同类注意力优先投给 §四 的 G1–G3」这类**有去向的冻结**，否则冻结只是把需求憋在原地。

## 六、明确不借的

| DSH 做法 | 为什么不借 |
|---|---|
| 82 个 `verify-*.ts` + 19 个命名 Mode + lefthook 三层接线 | 大仓包袱。本仓 17 道 + 一个 flat runner（70 行）就够，三层接线会让「这条规则在哪生效」变成一道考古题 |
| 逐文件 100% 覆盖率 | 它自身制造了 1,070 条 `v8 ignore`。本仓已有立场（`docs/testing.md` §八），**不要因为 FAQ 提到覆盖率就把它请回来** |
| `report` / `block` 三档合并策略 | 单人 + Agent 维护，没有「新策略误杀全队」的场景；硬阻塞 + `--fast` 本地逃生已经足够。**除非** G2 指纹化后出现「规则太吵」，再谈观测期 |
| 双语配对、模块图生成器、`pre-merge-check` | 与发行形态绑定，本仓没有对应发布面 |
| `snapshots/` 的 `record` 模式 | 本仓用归一化不动点 + `replay` 只读，已足够；`record` 会给「自己给自己盖合格章」再开一扇门 |
| 把 `benchmarks/` 这类观测项混进绿阵列 | 本仓没有性能门，不存在该问题；反向教训是**观测项必须与阻塞项在输出上不同色**——我们的 `ok/FAIL/skip` 已经分色 |

## 七、判断与建议

**总判断**：本仓的门禁资产已经**过了「有没有」的阶段，处在「分配得对不对」和「退役留不留痕」的阶段**。FAQ 32 对我们不是路线图，是一张体检表——体检结果只有两处真病灶（G2 入口无指纹、G1 最强资产无地板）和一处卫生问题（G3 模板化理由）。

**建议顺序**（都属"先立卡再动手"，本文件不代替立卡）：

1. **G1（探针/门集合地板）** —— 最便宜、保护的是最强资产、顺带把「退役留痕」落实。一个 JSON + 30 行断言，无运行成本。
2. **G3（`no-deprecated` 棘轮）** —— 与现成 `unknown-casts` 棘轮同构，可直接照抄；把上游「新增禁止」变成机械事实。
3. **G2（`.oxlintrc.json` 指纹）** —— 价值最高但 Agent 痛感最强，建议等 G1/G3 落地后一并做，一次把「配置/基线/探针」三处入口都变成「改了就显形」。
4. **测试层拆链 —— 测量后否决**（A/B 对照见 §五 第二张账：省下的时间落在负载噪声内）。重启条件与判据住 `notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`。
5. **不要做**：任何新的纯文档/台账门（`policy.md` §二.5 已冻结，本复核支持并给出理由：48% 的负控篇幅已经证明这类门的边际成本在上升）。

**如果只做一件事**：做 G1。它把「门禁可以静悄悄变弱」这个唯一的系统性风险堵住，且不需要碰任何现有门。

## 八、复算命令

```sh
# 门与元门禁（17 项）
pnpm verify

# 抑制账本（本仓 17 处；DSH 对照用同一条正则跑其仓）
git grep -n -E 'oxlint-disable|eslint-disable|v8 ignore|jscpd:ignore|@ts-expect-error|@ts-nocheck' -- packages checks tools probes tests .agents
git grep -c 'existing reader deferred per 2026-09-09 DSH policy' -- packages

# 负控三层
pnpm probe:gates                      # 23 条探针，二态声明
pnpm exec vitest run tests/checks/gate-sampling.test.ts    # 采样层是否还活着

# 效力（半张）账本：测试名里引用的 BUG 号
git grep -oh -E 'BUG-[0-9]+' -- tests | sort -u | wc -l

# 成本
/usr/bin/time -p pnpm typecheck ; /usr/bin/time -p pnpm lint ; /usr/bin/time -p pnpm dup
/usr/bin/time -p pnpm verify ; /usr/bin/time -p pnpm test ; /usr/bin/time -p pnpm probe:gates

# 注意力分布
wc -l checks/gates/*.ts
awk 'NR>=835 && NR<=1950' tests/checks/v2-gates.test.ts | wc -l   # 文档/台账门的负控篇幅
```

## 附：与 FAQ 32 的差异声明

FAQ 32 的 1,732 处抑制、19 个门禁 Mode、82 个脚本、Knip 退役等数字均取自其**上游快照**，本复核只引用其结论与方法，不复核其数字（本仓 `vendor/dsh` 只读，无法用同一条命令对齐上游主仓的当前状态）。本文件所有本仓数字均为 2026-12-09 本机实测，随代码演进会漂移；**耗时对缓存与机器负载敏感**，`pnpm test` 一类同时给出冷/暖两种口径，引用时请按 §八重算。
