---
topic: 测试资产的 flake 暴露与 CI 成本评估
intent: 用测试资产盘面、一次全量实测与 GitHub Actions 历史，判断 flaky 风险、运行成本和最值得补的治理缺口
---

# 测试资产评估：flaky 风险与 CI/测试成本（2026-12-24）

范围：`tests/`、`checks/test/` 的跑器与 preload、`checks/verify/` 抽样、`probes/cdp/` 的冻结旅程与 UX 走查、`.github/workflows/ci.yml`。不评 `checks/eval/` 的真实模型行为评测成本。

方法：① `pnpm exec tsx checks/test/run.ts --list` 与静态扫描；② 本机跑一次 `pnpm test`（含 build，默认 `maxWorkers: 2`）；③ 通过公开 GitHub Actions API 看 44 次 CI 的 run/job/step 时间和失败 annotation。结果来自一次运行和公开元数据，不能当成长期的 flake 率统计。

## 一句话结论

测试资产的**设计质量高**——1494 条用例、五级台阶、反假绿门禁、per-file 隔离都成立；**flaky 管理却还是一张欠账**：没有失败现场报告、没有 repeat 运行、没有耗时趋势，最近的已知事故是用降并发和加大等待预算压住的。当前最贵的不是某一条断言，而是 **7.3 分钟的全量反馈 + 一个 25 分钟 timeout 的单体 CI 作业 + 极少数热点文件和 `sleep 后断言` 的等待面**。优先买仪表和删固定等待，不要先买机器。

## 1. 资产盘面

| 项 | 数值 |
|---|---|
| 测试文件 | 202 |
| 用例（vitest list / 本次执行） | 1494 |
| `tests/` 下 TS/TSX 行数 | 73,478（含 helpers/fixtures） |
| 车道 | `checks` 46 文件 / `spec` 153 / `e2e` 2 / `live` 1 |
| 分区（文件 × 用例 × 文件耗时） | `host` 59 × 361 × 306.0s；`checks` 46 × 370 × 191.5s；`client` 28 × 212 × 44.1s；`core` 66 × 541 × 40.8s；`composition` 2 × 9 × 4.9s；`live` 1 × 1 × 3.4s |
| 门禁采样 | `tests/checks/gate-sampling.test.ts` 两个用例真正执行 `probe-gates` 表，单个用例 600s 上限 |

五级台阶、负控和反假绿机制确实不是口号：`docs/testing.md` 规定了全层禁 retry、非 `live` 车道 skip>0 直接 fail、零用例空跑 fail、快照只读、负控必红；`checks/test/run.ts` 和 `checks/test/preload.ts` 把其中多数做成了机械约束。隔离也是强项：`pool: 'forks'` + `isolate: true` + 每 worker 一个新 `DSH_HOME`；测试里没有写死端口，HTTP 服务用 `listen(0)`；时区固定为 `Asia/Shanghai`；`Math.random` 只用于临时目录/ID 的唯一化，混沌测试用固定种子。

强项的反面：**这些是“防假绿”的好代码，不是“量 flake”的代码。** 我们至今没有一个能回答“今天有多少个用例第一次红、第二次绿”的数据面。

## 2. 一次全量实测

本机 2026-12-24 10:42 起，`pnpm test` 一次通过：

- **202 个文件，1494/1494 通过，Vitest 墙钟 436.56s（7.3 分钟）**；`test:` 汇总行 437.2s。
- Vitest 给出的分类时间：`transform 37.15s, setup 4.99s, import 216.66s, tests 590.70s, environment 12.41s`（两项是 worker 累计时间，不是墙钟；`import` 与 `tests` 合计已接近 2 个 worker 的可用 CPU 时间）。
- 扁平分布是重尾的：**前 5 个文件占全部文件耗时的 35.2%，前 10 个占 48.9%，前 20 个占 64.9%**；13 个文件 ≥10s，86 个文件 ≥1s，中位数只有 450ms。

最重的文件（本次实测）：

| 文件 | 耗时 | 为什么值得盯 |
|---|---:|---|
| `tests/checks/gate-sampling.test.ts` | 90.8s | 单个用例 spawn `probe-gates` 全表；2026-12-15 CI annotation 里同文件是 25.4s（2 个用例合计），同文件在不同机器上差 3 倍以上 |
| `tests/checks/v2-gates.test.ts` | 36.4s | 62 个用例，含真实 `NodeNext` 编译和 git fixture |
| `tests/client/assembled-web-boot.spec.ts` | 29.2s | 11 个用例，多个 30s `waitFor`；2026-12-20 在并发下曾超时，等待预算从此被抬高 |
| `tests/host/ifc-taint-hardening.spec.ts` | 26.9s | 23 个真实 AgentLoop 场景 |
| `tests/host/real-loop-replay-and-chaos.spec.ts` | 24.7s | 16 个 replay/chaos 场景；含 1000ms `streamIdleTimeoutMs` 与 15s `waitForSubagentSettlement` |
| `tests/checks/install-hooks.test.ts` | 20.6s | 相对不显眼的第二梯队热点 |

关键观察：

- **`gate-sampling` 的 90.8s 不是重启已否决的“拆出探针车道”的条件**（`notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md` 的重启条件是「连续 3 次暖跑中位数里该文件 ≥50% 且 ≥15s」）；本次它只占墙钟 20.8%，离 50% 远，也没有 3 次中位数证据。但它确实是单点时长最大的文件，值得先量 p50/p95 再决定。
- `import 216.66s` 是第二大成本层，说明**每次 fork 重新加载模块图**的价格不低；“砍断言”未必是省时间的首选。不先用数字定位就换 pool/isolate，另有一次 React 双实例事故的前车之鉴（`vitest.config.ts` 的配置说明与 `checks/test/preload.ts` 的 React dedupe 都在）。
- 本次 `pnpm test` 实际跑了 `live` 车道：凭据可用时，默认全量会花一次真模型调用（本次 `tests/live/advisor-smoke.live.e2e.ts` 1 个用例 3.36s，`deepseek-flash`）。CI 的 `pnpm check:ci` 没有 key，所以 CI 上它是自跳并打印 SKIP。这是本地测一次的成本，不是 CI 成本；若要把本地“测一下”的单价也管起来，值得把它变成显式 opt-in。

## 3. CI 的实际时间与形状

GitHub Actions 的公开 run 记录（本仓是 public）：

- CI 共 44 次（2026-11-29 起）：14 success / 27 failure / 3 cancelled。失败主要成团在 CI 建成的早期，不要把 27/44 直接当 flake 率；我看过的两次近期失败分别是 `_dist/安装手册.md` 的 provenance 过期（确定性）和 J9 citation 等待超时（下节的 BUG-665 根因）。
- **run 35 起共 10 次 CI：9 次 success、1 次 cancelled，无 failure**。最近三个成功 run 总墙钟 **6.9 / 8.7 / 9.0 分钟**，最近成功中位数约 7.5 分钟。最新成功 run（[run 44](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/50916595748)）的 `Run the CI floor` 步 255s，`Prepare vendor/dsh artifacts` 步 81s；[run 42](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/50827707786) 分别是 326s / 111s。25 分钟 job timeout 仍有余量，但一次失败要重付整个 job 的前置成本。
- 整个地板在一个 job 里：`check:ci` = `prepare` → `vendor-artifacts` → `check`（build → typecheck → lint → dup → list → 全量 Vitest → verify）→ `setup` → `cdp:journeys` → `walk:dirty` → `pack-parity` → `release-smoke` → `upgrade-smoke`。这意味着哪怕最后一步的 CDP 旅程抖一下，前面的 4 分多钟测试和构建也全部作废；同时只有一个 job，拿不到“测试 vs 探针”各自的 pass/fail 分母。
- `Prepare vendor/dsh artifacts` 在**已经 cache restore**（restore 步骤 1–2s）后还花 81–111s。本地单独验证 `node checks/release/vendor-artifacts.ts --quiet` + `vendor-stamp.ts --check` 只要约 0.3s，所以这 81–111s 更像是 `prepare.sh` 的某个 stage 实际重建了，而不是纯校验慢；值得拿一次带日志的 run 对照 cache key，这是确定可省的 CI 成本。
- **当前 HEAD 比最后一个 CI run 领先 49 个提交**（`git rev-list --count ee914330..HEAD`），最新 49 个提交只在本机全量跑过 `pnpm test`，没再走 `check:ci`/CDP/release 面。这次结论不覆盖那些面。

## 4. flake 证据与风险面

### 已知事故（说明现在的时间预算是事故后的补偿）

- **BUG-615（12-10）**：J9 引文高亮首跑超时、次跑全绿；修正是把点击选择器从任意 `dsha-reader-fact-*` 收窄到 `button[...]`，排除点中不可交互 `div` 的假路径。
- **BUG-665（12-14）**：BUG-615 的选择器修复后 J9 仍间歇 30s 超时；根因其实是 Reader 复用标签时，同目标刷新清空了选中引文（产品竞态），并排修了组件与探针。两次 J9 抖动不是“同一条断言不牢”这么简单。
- **BUG-670（12-17）**：`pnpm e2e` 打印 12/12 绿后进程偶发不退出，能拖到 CI timeout；后来加了 unref 退出看门狗、teardown 与 SIGKILL 兜底。
- **2026-12-20 Round-1 复盘**：默认并发下 7 个用例因负载红（`gate-sampling` 180s 超时、`assembled-web-boot` 1 个 20s 超时 + 5 个等待 DOM 失败）；`VITEST_MAX_WORKERS=3` 也曾让 953 条里 2 个 locale + 1 个 settlement 超时，最终 `maxWorkers: 2` 下 953/953（578.9s）才绿。配置注释直接把这点写成“load-headroom budgets”，同时把 `testTimeout` 20s→60s、多个 5–10s 等待→30s、settlement 4s→15s（见 `e091354`）。同一时期还有一个 429 用例 `streamIdleTimeoutMs` 300/400→1000 的负载超时。

### 现在的风险面

- **固定等待多，条件等待少**：`tests/` 下 28 个文件有 88 行 `setTimeout`；其中 73 处是可解析字面量的 `await` 睡眠，合计 2.66s（这只是“计划睡眠”，没有算事件循环延迟）。前 5 个文件（`companion-and-provenance` 19 行、`cabinet-host-and-roster` 15、`round2-r1-archive-ownership` 11、`coordinator-failure-matrix` 7、`cabinet-routes` 5）占 57 行。这些是“睡够 50ms 后 assert”的形状，高负载时最先变成假红。相比之下只有 1 个文件用 `vi.useFakeTimers()`；条件等待有 150 处 `waitFor` 调用，说明不是不会写，而是尚未清理完。
- **时间预算已经变成“通过性参数”**：`vitest.config.ts` 的 `testTimeout: 60_000` 与 `maxWorkers: 2` 是 12-20 事故后定的；`gate-sampling.test.ts` 的上限是 600s；`assembled-web-boot.spec.ts` 的 waitFor 是 30s。它们都有注释解释，但没有任何数据面（每次运行的 p50/p95、失败时 `first-attempt`/`repeat`）证明预算仍然合适。预算只会被更高并发或更慢的 runner 一点点吃回去。
- **缺少 flake 仪表**：跑器把 Vitest JSON report 写在临时目录，`finally` 里连 `parentHome` 一起删除（`checks/test/run.ts` 最后一段），GitHub 也未见上传 artifact。失败时只有一个 `::error` 的最后 40 行；成功时的耗时不会沉淀成基线。没有 repeat 参数、没有“首次失败/第二次是否通过”的分类、没有可配置的夜间重复运行。`docs/testing.md` 对 eval 要求 `repeat >= 3`、报 `pass@k`/`pass^k`，这套术语还没被 `pnpm test` 采用。
- **失败可观测性弱**：单 job + 最后 40 行 annotation 在“也许是 flake”时不够定位。比如 12-15 的 J9 失败，要靠现场 DOM diag 才能看出是 Reader 竞态；这是有 CR 证据的 bug，不是可以靠“重跑一下”归零的数据噪音。

### 强项（不能因为上面这些就否定）

- 全层禁 retry、skip/空跑 fail、`evaluateVitestReport` 核对真实执行数、快照 replay 只读；这正好避免了“靠重试刷绿”的伪解法。
- `forks + isolate + fileParallelism` 的显式声明和被 `tests/checks/test-runner.test.ts` 钉住；每 worker 独立 `DSH_HOME`、清代理环境变量、禁官方 `/models` 误触；`port 0`；时区固定。
- 大量负控、5 级台阶、分段场景转录与 8 国 locale 的 assembled boot，覆盖意图比很多同规模仓库扎实。
- 已显式否决过“因墙钟拆车道”和“加 retry”；本次不建议重提。特别地，`gate-sampling` 未达到该否决的重启条件。

## 5. 判断（按质量维度）

| 维度 | 判断 |
|---|---|
| 测试意图与覆盖 | 强：1494 条、五级台阶、gate 负控、真实 DSH 闭环与 transcript |
| 隔离 / 可重复性 | 强：per-file fork、fresh home、port 0、固定 TZ、确定性种子 |
| flake 观测 | **缺**：无 repeat、无历史、无失败现场 JSON 留档 |
| 时间预算治理 | **弱**：关键预算由一次负载事故推出，之后无复测机制 |
| 单位时间成本 | 中偏弱：前 5 文件占 35.2%，`import` 216.7s，`gate-sampling` 单文件 90.8s |
| 失败诊断 | 中：有 DOM 现场，但 CI 只留 40 行；单 job 全有或全无 |

总体：不是“测试写得太少/太水”的问题；**最值得投入的是 flake 的测量与热点等待的条件化**，不是再加门禁或加机器。

## 6. 建议（按性价比排序）

### P0 — 先给 flake 装仪表（不动 PR 门禁，不改变“retry=0”）

1. 在 `checks/test/run.ts` 保留失败时的 Vitest JSON report（成功时可按需丢弃），把 per-test `duration` 汇总上传成 CI artifact；成功 run 也记下 top-N 慢文件，形成基线。
2. 给跑器加**显式** `--repeat N`（或独立的 nightly/fake-time 命令），对热点 `spec` 子集重复运行，报告首次通过率与 `pass^k`；不改变单次 PR 的判定，也不把 repeat 伪装成 retry。
3. 在输出里拆 `first-attempt` 与 `after-repeat`；没有这个数，“这次红是不是 flake”只能靠口口相传。

验收：一次 CI 失败能拿到失败的用例名、时长、重复运行结果和已保留的 JSON；连续一周能回答“哪些文件最常 first-attempt 红、哪些只是慢”。

### P1 — 把最贵的固定睡眠换成条件等待

优先只处理上面 5 个文件（57 处）；用已有的 `vi.waitFor`/轮询谓词（设置剩余预算，而不是全局放大）替换 `await sleep(...)` 后立即断言。不要一键替换全部 88 行：有些是让 event loop 转起来的技巧，要逐处看图。验收：这 5 个文件的字面量 sleep 数量显著下降，且同一断言仍然能证明同一状态转换。

### P1 — 重议时间预算要有数据，不靠事故

为 `testTimeout: 60s`、`gate-sampling` 600s、`waitFor` 30s、`maxWorkers: 2` 建一张“预算 → 依据 → 最近复测”的小账；跑 3 次暖机 + 记录墙钟分布，再讨论 `maxWorkers` 3 是否安全。不要再把 timeout 调大当成修复；若某次把预算抬了，留下读数。`gate-sampling` 拆车道按已否决记录的重启条件办，目前不满足。

### P2 — 省明确可省的 CI 成本

先查 `Prepare vendor/dsh artifacts` 在 cache hit 后仍花 81–111s 的 stage（本地校验只要 0.3s）。再考虑：

- 把每步耗时写进 job summary（现在已经能从 step 时间看到，但不集中）；
- 是否把“静态/单测”和“CDP/release”拆 job，要按“新增 job 的 setup + cache 时间”与“失败后重跑省下的时间”算账，不要凭直觉拆；
- 默认 `pnpm test` 在有凭据时自动跑 `live` 会花一次真模型调用（本次实测）；如果你要控制本地测试成本，优先把 `live` 改为显式 opt-in，并保留 CI 的独立日跑。

### 不建议

- 加 vitest retry：违 `docs/testing.md` §八，遮住真 bug（BUG-665 就是被第一次“重跑绿”掩盖过的例子）。
- 用覆盖率/测试数量当质量 KPI。
- 未量化就想拆 `gate-sampling` 车道或调高 `maxWorkers`：已分别有否决和事故证据。

## 7. 复算

```sh
pnpm exec tsx checks/test/run.ts --list        # 202 文件；按车道 46/153/2/1
pnpm test                                       # 1494/1494，Vitest 436.56s（本机 2026-12-24）
git rev-list --count ee914330..HEAD             # 49，最后 CI 之后的提交数
git show --stat e091354                         # maxWorkers 2 / 60s timeout / 30s wait 的那次改动
curl -s https://api.github.com/repos/ethan-jiang-1/ai_dsh_assitant/actions/runs?per_page=100
```

GitHub 侧证据：[run 44（成功，6.9m）](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/50916595748)、[run 42（成功，9.0m）](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/50827707786)、[run 33（失败，gate 11）](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49617015968)、[run 34（失败，J9）](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49619620746)。

局限：一次全量运行、单个本机；没有重复采样；HEAD 未走 CI。数字能用于排序“先做什么”，不能写成长期 flake 率。

## 8. 对照外部同题证据（2026-12-24 读用户提供的 topic-07）

用户提供的外部同题调研（`ai_dev_harness_testing` 的 topic-07-flaky-and-ci-cost-governance，2026-12-24 已核证·已裁定）把经典 flaky 治理谱系（Fowler 2011、Google 2016、DeFlaker 2018、iDFlakies 2019、Meta PTS/PFS、2025 系统簇与顺序依赖研究、2026 运行态证据与 LLM 生成测试）收在一处。对本仓最有用的不是它的数字，而是四条能直接约束下一步设计的边界：

1. **隔离区不是垃圾桶**：quarantine 要有 owner、数量上限（如 ≤8 条）与到期时间（如 ≤1 周）。本仓当前没有任何 quarantine 机制；将来若有真 flake，每一次“临时跳过”必须带到期日和主人，否则会吃掉 `skipped → fail` 的可信度。没有数据前不应先发明一张豁免表。
2. **first-attempt 起步，不先上 ML**：先从 first-attempt 通过率 / `pass^k` 与失败现场起步；外部经验显示 Meta PTS 的 2× 成本下降以干净的 flake 历史为前提，flaky 数据会毒化预测选测。本仓没有历史执行序列，DeFlaker 式变更覆盖率或 PTS 都还早。
3. **运行态证据优先于静态猜**：外部扫描的 E2E flake 中约 58% 不能只凭代码和日志解释，需要运行时证据。对应到本仓：失败时只留 Vitest JSON 和最后 40 行 CI annotation 不够，还要保留 CDP 的 DOM diag、失败的 `runtime/e2e/runs` 现场和请求/控制台绊线（本地已有部分，CI 要显式上传 artifact）。
4. **按簇修根因，不逐条打补丁**：外部研究里 75% flake 属于共现簇。本仓的候选簇是五文件的 `sleep 后断言`（57 处）、CDP 条件等待与超时预算、单文件 90.8s 的 `gate-sampling`；先按簇归因，再决定修法。
5. **别把两条轨混在一起**：确定性测试的 flake 是缺陷；`checks/eval` 里模型固有方差是概率评估，应该用独立车道和 `pass@k`/`pass^k` 报。不能用 eval 的重复方差来合理化 PR 门里的随机假红。
6. **LLM 扩写测试会继承 flake 上下文**：外部的 LLM 生成测试研究提示已确认 flaky 的断言会经 prompt 传染。将来若让 agent 扩写测试，不要把 known-flaky 清单喂给扩写 prompt；这条暂不进本仓规则，只留在建议里。

不照搬的：Playwright 的 retry 三态和 `--shard`（本仓不用 Playwright，且 `docs/testing.md` 明禁 retry）；Testcontainers reuse（无容器测试）；PTS/DeFlaker/PFS（需要长期执行历史，本仓只有一次评估）；也不把“flaky 天然存在”当成放宽断言的理由。结论仍是本报告第 6 节的顺序：**先仪表、再条件等待、再预算复测**，quarantine 只有在出现真实 flake 数据后按有期限政策讨论。
