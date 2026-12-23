---
topic: 七轮 343 张缺陷卡的逃逸率、错误类别归并与防线投入方向取证
intent: 用本仓七轮缺陷档案、git 历史与门禁/测试资产实测，回答「机械防线拦住了几张、同类问题为什么跨轮复发、修复为什么制造新缺陷、下一笔防线预算该花在哪」
---

# 逃逸率取证：343 张缺陷卡里，机械防线抓到了几张

观察对象：`_backlog/_archive/fixed_bugs/` 的 BUG-671–BUG-1013（343 张，七轮连续无缺口）、`_backlog/_archive/settled_issues/` 的七轮收口卡、`checks/gates/*`、`checks/verify/*`、`checks/eval/*`、`tests/**`、`probes/cdp/*`、`.agents/skills/*`、`tools/maintenance/install-hooks.ts` 与 git 历史。基线 `cb1ebc5`（2026-12-23）。

## 一句话结论

**机械防线对产品缺陷的发现率是 0%**：343 张卡里 `source: gate` 16 张且全部是「门禁/评测/发布扫描自身的假绿与绕过」，`source: e2e` 1 张且由 Agent 自建探针触发，`source: runtime` 0 张；自动地板历史上只产出过 5 张卡，全部是测试基础设施自身的缺陷。发现能力 100% 来自「读合同 + 写一次性探针」，而它的触发方式是用户点名开轮。同时**修复本身是最大的缺陷来源**：R7 的 58 张卡有 30 张（52%）在根因段点了 R6 修复刚改过的文件。

---

## 一、事实底账

### 1.1 七轮盘点

| 轮 | 立卡 commit | 收口 commit | 卡数 | P0/P1/P2 | contract | audit | gate | toolchain | e2e | runtime |
|---|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| R1 | `6bf9f00` 12-20 00:08 | `d154cb2` 12-20 03:38 | 43 | 18/25/0 | 29 | 14 | 0 | 0 | 0 | 0 |
| R2 | `cde12b6` 12-21 06:53 | `0b91188` 12-21 07:31 | 27 | 1/20/6 | 26 | 1 | 0 | 0 | 0 | 0 |
| R3 | `b47914b` 12-21 12:17 | `f89e9a7` 12-21 14:08 | 33 | 1/21/11 | 25 | 6 | 2 | 0 | 0 | 0 |
| R4 | `cca02a1` 12-21 14:47 | `ed0220f` 12-21 17:11 | 74 | 2/16/56 | 38 | 35 | 0 | 0 | 1 | 0 |
| R5 | `bc23a12` 12-22 12:30 | `89d329a` 12-23 00:37 | 35 | 0/4/31 | 3 | 21 | 5 | 6 | 0 | 0 |
| R6 | `bfb16a8` 12-23 01:43 | `be9839e` 12-23 03:06 | 73 | 8/65/0 | 28 | 38 | 2 | 5 | 0 | 0 |
| R7 | `0c6376e` 12-23 09:02 | `cb1ebc5` 12-23 09:43 | 58 | 4/54/0 | 21 | 28 | 7 | 2 | 0 | 0 |
| **合计** | — | — | **343** | **34/205/104** | **170** | **143** | **16** | **13** | **1** | **0** |

七轮挤在 **3.4 天**（12-20 00:08 → 12-23 09:43）；R5–R7 的 166 张挤在 **21 小时**内。R6 立卡距 R5 收口 66 分钟，R7 立卡距 R6 收口 6 小时。

### 1.2 16 张 `source: gate` 全部是防线自身的缺陷

| 卡 | 标题要点 |
|---|---|
| BUG-770 | Gate 4 物理隔离扫描漏 `cabinet-general` 预设 |
| BUG-771 | Gate 13 `REPO_PATH_RE` 只认 ASCII，中文路径永不被校验 |
| BUG-862 | `nodeRuntimeProblems` 只比首个 major.minor |
| BUG-863 | `pnpm verify --fast` 整条跳过 Gate 07 |
| BUG-864 | `deprecatedSuppressionProblems` 漏文件级 `oxlint-disable` |
| BUG-865 | Gate 7 构建新鲜度只比 scratch→lib，`lib/` 多余陈旧文件随包发布 |
| BUG-866 | `installOfficialListingGuard` 只按字面 URL 相等拦截 |
| BUG-953 | Gate 8 漏检 `headless.patch.yml` 的工具集 |
| BUG-955 | `TIER_FORBIDDEN_PLUGIN_SLUGS` 漏列 5 个插件 |
| BUG-1006 | `handoff-scan.ts` 静默跳过 `package/` 之外全部条目 |
| BUG-1007 | `handoff-core.ts` 凭据文件名检查区分大小写 |
| BUG-1009 | `evaluateMigrationGate` 空基线/重复 `caseId` 误判 `PROMOTE` |
| BUG-1010 | `evaluateJudgeCalibration` 接受负数混淆矩阵 |
| BUG-1011 | Gate 4 忽略 `insert:` 之外的 preset 定义与顶层覆盖 |
| BUG-1012 | Gate 5a `git status` 失败时 fail-open 视作干净 |
| BUG-1013 | Gate 1/9/10 反引号动态导入、裸 `'/tmp'`、别名 `env`、`.endsWith()` 白名单绕过 |

**这 16 张的抓法都是「Agent 写变异/绕过探针打门禁」**，不是门禁自己红的。自动地板历史上只产出过 5 张卡（BUG-615 J9 flake、BUG-616 `walk:dirty` 误报、BUG-617 E2E 缺 secret、BUG-665 J9 复发、BUG-670 e2e 成功后挂住），全部是测试基础设施自身的缺陷。

团队自己的两次复盘已写过同一结论：[Round-1 复盘](../../_archive/research/261220-round1-remediation-retro/261220-round1-remediation-retro.md)「43 张 source=gate 为 0」、[quality-at-commit](../../_archive/research/261221-quality-at-commit/261221-quality-at-commit.md)「174/177 来自 contract+audit，gate 仅 2 张」。**结论被写过两次，防线预算没有跟着改。**

### 1.3 修复面本身就是下一轮的审计面

**口径先说清**：只有 R5/R6/R7 可比。R2/R3/R4 的卡片根因段只有 7%–18% 写了完整仓库路径（R1 100%、R5 91%、R6 79%、R7 97%），所以「往前几轮接近 0」是**测量假象，不是真信号**。

重叠率必须**只算生产 src**（测试文件几乎必然被上一轮改过，不构成信号），并与「上一轮 src 修复面占生产 src 总数」这条随机基线对比：

| 轮 | 卡数 | 根因段写 src 路径 | 命中上一轮 src 修复面 | 重叠率 | 随机基线（上一轮 src 修复面 / 137 个生产 src 文件） | 富集倍数 |
|---|---:|---:|---:|---:|---:|---:|
| R5 | 35 | 23 | 22 | 63% | 55/137 = 40% | 1.6× |
| R6 | 73 | 52 | 46 | 63% | 59/137 = 43% | 1.5× |
| R7 | 58 | 46 | 42 | 72% | 69/137 = 50% | 1.4× |

**结论是「稳定 1.4–1.6 倍富集」，不是「R7 首次出现」。** 修复确实把缺陷压回自己的表面，但这个效应三轮一致，没有恶化也没有好转——真正的坏消息是绝对量不下降。

各轮修复面与生产代码净增行：

| 轮 | 全仓改动文件 | 其中生产 src | 生产 src 净增行 |
|---|---:|---:|---:|
| R1 | 131 | 47 | +1165/−409 |
| R2 | 60 | 13 | +240/−94 |
| R3 | 89 | 25 | +284/−82 |
| R4 | 206 | 49 | +1362/−358 |
| R5 | 93 | 23 | +654/−139 |
| R6 | 168 | 52 | +2201/−626 |
| R7 | 163 | 51 | +2219/−670 |

### 1.4 修好定义的四轴，最关键的一轴被大面积豁免

R2–R7 每张卡都写了值域/表示/时序/相反证据（343/343，模板自 12-20 生效），但把「时序」轴答成「不适用」的比例：

| 轮 | 时序轴「不适用」 | 并发/二次进入类缺陷 |
|---|---:|---:|
| R2 | 11/27 | 4 |
| R3 | 4/33 | 5 |
| R4 | 25/74 | 11 |
| R5 | 5/35 | 3 |
| R6 | **56/73（77%）** | 13 |
| R7 | 18/58 | 9 |

有 12 张卡本身就是并发类、却把时序轴答成「不适用」：BUG-723（R2）、781/828/832（R4）、897/908/912/935/940/942（R6）、996/1004（R7）。写「不适用」在流程上完全合规，却恰好关掉了唯一能提前发现竞态/撤销/重试副作用的那一轴。

### 1.5 12-21「停止写补丁测试」的决定只改了文件名

12-21 决定（`993e1d3`）写明「停止按轮次堆叠 `roundN-*` 补丁测试文件，改为常驻域内不变量套件」。决定之后新增的测试文件：

```
49 个文件 / 365 个 it() / 其中 346 个（95%）标题以 BUG-NNN 开头
```

`tests/client/ui-risk-and-concurrency-invariants.spec.ts`（899 行 / 11 个 `it()`）名字是新的，11 个 `it()` 全部以 BUG 号开头——锁的是复现实例，不是错误类别。

### 1.6 12-05 二阶诊断的四条转向，执行了两条

| 转向 | 状态 | 证据 |
|---|---|---|
| 1 拆 `roster-bridge` 消双脑 | **已执行** | `8664dd4` 把 3649 行拆成 647 行 + 4 个单责 coordinator（现共 6204 行） |
| 2 砍假 Mock、压在真接缝 | **未执行** | 46/59 个 host spec 共用 `real-cabinet-harness`，其中 `sessionQuery`/`sessionController` 是手写 stub；全仓 `tests/` 对 `@deepseek-ai/dsh-session-query` 零引用 |
| 3 独立证伪嵌进日常节奏 | **未执行** | `commit-adversarial-review` 在 `checks/`、`tests/`、`tools/`、`.github/` 零引用；pre-push `SURFACE_RULES` 只有 4 类，不含高危面；`CABINET_HOOK_STRICT` 默认 0 |
| 4 戒治理自转、减法 | **未执行** | 门禁总数自 `a4f1757`（12-09）恒为 17；Gate 13–16 文档/台账类占门禁实现体 2038/7095 = 29% |

---

## 二、错误类别归并（Mistake Class）

判据只扫「标题 + 抓法 + 现象 + 根因」段（截到 `## 修好定义` / `## 修复方案` 之前），避免修复方案里的词污染；非互斥，一张卡可命中多类。

| 编号 | 类别 | 总 | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R7 代表卡 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| M2 | 机密/污点/隔离/越权/SSRF | 148 | 22 | 5 | 13 | 20 | 5 | 59 | 24 | 956, 957, 958, 959 |
| M3 | 路径围栏：软链/包含校验/穿越/逃逸 | 108 | 43 | 0 | 0 | 8 | 6 | 35 | 16 | 957, 958, 960, 961 |
| M9 | 时序/生命周期/撤销/重试副作用 | 82 | 3 | 10 | 7 | 12 | 3 | 36 | 11 | 972, 976, 990, 991 |
| M4 | 损坏账本/解析失败 fail-open 静默回落 | 69 | 12 | 3 | 7 | 7 | 5 | 22 | 13 | 958, 959, 966, 968 |
| M8 | 双投影/双实现/SSOT 漂移 | 64 | 4 | 2 | 3 | 15 | 7 | 21 | 12 | 959, 961, 962, 966 |
| M6 | ParseGap：解析分歧/正则不全/围栏 | 62 | 10 | 1 | 9 | 7 | 7 | 15 | 13 | 959, 960, 961, 962 |
| M11 | UI 错误态/可访问性/本地化 | 57 | 3 | 4 | 13 | 8 | 1 | 23 | 5 | 956, 997, 1001, 1002 |
| M7 | 并发/竞态/乱序/二次进入/乐观锁 | 52 | 2 | 7 | 7 | 11 | 3 | 13 | 9 | 956, 964, 989, 996 |
| M10 | 截断/上限/预算/无界读 | 48 | 4 | 6 | 6 | 13 | 4 | 10 | 5 | 960, 961, 978, 981 |
| M5 | 表示变体：大小写/编码/别名/全半角/归一化 | 47 | 6 | 2 | 4 | 4 | 12 | 9 | 10 | 958, 960, 961, 962 |
| M1 | 门禁/评测/发布扫描自身假绿·绕过 | 37 | 3 | 0 | 5 | 5 | 5 | 11 | 8 | 956, 1006, 1007, 1009 |
| M12 | 测试自身：断言锁错行为/夹具漂移/跳过 | 30 | 2 | 2 | 3 | 2 | 0 | 21 | 0 | — |

**九类七轮全勤**（每轮都出现）：M2、M9、M4、M8、M6、M11、M7、M10、M5。命中任一类别的卡 300/343，未归类 29 张；每张卡平均命中 2.2 类。

### 2.1 卡内自证的复发家族

| 家族 | 卡序列 |
|---|---|
| 损坏账本 fail-open → 下次 save 覆盖活文件 | 702 → 742 → 786/787/837 → 852/869/880 → 896/907/920/926/927/928/929 → 957/968/973/985 |
| 软链 / 包含校验 | 633, 664 → 701 → 743/744 → 870 → 884/925/948/949 → 965/969/975/979/988 |
| 机密/污点跨表面奇偶 | 903（R6）→ 956、993（R7） |
| `exportSeatPackage` 同一函数 | 924（R6）→ 958、979（R7） |
| `verification-trust` 数字解析 | 848/849/850（R5）→ 915/916/917（R6）→ 981（R7） |
| UTF-16 码元截断 | 167 → 881（R5）→ 978（R7） |
| 提示注入/隐形字符/URL scheme 影子正则 | 158, 700 → 885（R6）→ 970、1004（R7） |
| Markdown/CommonMark 解析分叉 | 716/717（R2）→ 890/891/922/931/932（R6）→ 972/980/987/996/1004（R7） |
| 门禁自身假绿 | 711/712（R1）→ 770/771（R3）→ 862–866（R5）→ 953/955（R6）→ 1006/1007/1009–1013（R7） |
| 客户端乐观锁/409/假成功 | 938–943（R6）→ 997/998/999/1001/1002/1003（R7） |
| 派单与协调器状态二次进入 | 906/910/911/913（R6）→ 990/991/994/1000（R7） |
| 席位导入导出（portability） | 632 → 860/868/869（R5）→ 924/925（R6）→ 958/979/983/985（R7） |
| DREAM/记忆无损清理与 undo 往返 | 699（R1）→ 877/878（R5）→ 931/932/933（R6）→ 971/972/973（R7） |

### 2.2 「修过又犯」的热点文件

R1–R5 点名过的文件，R6+R7 继续被点名：

| 文件 | R1–R5 卡数 | R6+R7 卡数 |
|---|---:|---:|
| `core/knowledge/catalog.ts` | 12 | 3 |
| `core/verify/verification-trust.ts` | 8 | 4 |
| `host/growth-coordinator.ts` | 7 | 3 |
| `host/routine-coordinator.ts` | 7 | 3 |
| `core/ifc/paths.ts` | 5 | 5 |
| `host/ifc-hooks.ts` | 5 | 5 |
| `core/roster/portability.ts` | 5 | 4 |
| `core/growth/proposals.ts` | 4 | 4 |

12-05 拆出的 5 个 coordinator（6204 行）合计 35 张卡：`growth` 14、`dispatch` 7、`matter` 6、`dream` 5、`routine` 3。**拆分消掉了双脑状态，但没有消掉缺陷密度**——它把一个 3649 行的热点换成了五个 741–1758 行的热点。

---

## 三、防线资产盘点（机械保证 vs 已知盲区）

### 3.1 门禁实现体分布

| 组 | 行数 |
|---|---:|
| Gate 1–4 架构边界 | 1466 |
| Gate 5–8 宿主构建/组合 | 2339 |
| Gate 9–12 安全隔离/发布自闭 | 1008 |
| Gate 13–16 文档协作/台账 | 2038 |
| wiring 元门 | 244 |
| **合计** | **7095** |

**16 道门 + 1 道元门全部是静态文本/AST/YAML/git/构建产物比对，零运行态行为。** 门禁总数自 `a4f1757`（12-09）恒为 17；取样层探针 29 条，只覆盖 12/16 道门（Gate 5/6/7/12 无探针）。

### 3.2 防线层 × 机械保证 × 已知盲区

| 层 | 载体 | 机械保证 | 已知盲区 |
|---|---|---|---|
| 机械门禁 | `pnpm verify` | 全仓工作树扫描；`wiring` 元门保证 barrel 导出的核都被调用 | 全静态；`--fast` 跳过 Gate 7 构建新鲜度与 Gate 12 NodeNext tsc，而 `check:quick` / `check:ui` / pre-push 全走 fast；取样层可静默变窄（Gate 9 只喂 `tools/`+`probes/` 的 `.mjs/.ts`，Gate 13 是硬编码入口清单）；只有 5 道门有 `nonEmptyCorpusProblems` 空语料自保 |
| 测试车道 | `pnpm test` | 车道语法强校验；0 用例空跑判红；快照 refresh 环境变量默认阻断；非 `live` 车道 skipped/todo 即 fail | 46/59 host spec 共用 stub 掉 `sessionQuery`/`sessionController` 的 harness；5 个 legacy 文件被永久白名单保留手搓 `ctx.provide`；无覆盖率阈值 → 未覆盖代码可静默发版 |
| 门禁负控 | `pnpm probe:gates`（29 探针） | 真克隆注入 + 要求「目标门 FAIL + 专属文件名」双条件；`protection-floor` 双向锁死门与探针集合 | 只覆盖 12/16 道门；只证「这道门还能红」，不证「新缺陷类会被抓」；不锁取样范围、不要求新门必须有负例 |
| 端到端 | `cdp:journeys`（J1–J12）+ `walk:dirty`（5 视口） | 真 `bin` + 真 profile + `/dsh/` 反代 + 回放；DOM + 磁盘 + 会话 JSONL 三重核验；零 `approval/asked` 断言 | 回放非真模型；只覆盖 12 条被脚本化的旅程；`pnpm e2e:ui` / `e2e:dsh` 不在 CI 也不在 `pnpm check` |
| 发布面 | `checks/release/*`（12 脚本） | `pack-parity` / `release-smoke` / `upgrade-smoke` 进 CI | 8/12 不在 CI（`dist-freshness`、`install-parity`、`standalone-smoke`、`web-install-smoke`、`install-resilience-smoke`、`bootstrap-guards-smoke`、`pnpm-matrix`、`compat-matrix`） |
| Agent 评测 | `pnpm eval`（9 簇 35 题） | 上岗前自检（No-op 必 FAIL / 金解必 PASS）；`suite.yaml` 审计；确定性 Rubric + Milestone DAG + 雷区一票清零 | **完全不在 `check`/`check:ci`/CI**；`judge.enabled: false`；`pins.code_sha` 钉在 `e84b4ac`，落后 HEAD 346 个提交且只校验「是 40 位 hex」不校验「等于 HEAD」；`--metamorphic` 只对 6/35 题生效；`workspace-diff` 只快照 `trialDesk` |
| 流程/skill | `.agents/skills/*`（11 个）+ 12 条硬规则 | **零机械强制**。Gate 16 只校验 skill frontmatter 与策展技能纯英文 | 没有任何门禁检查「某个 skill 被跑过」「对抗复核做过」「动源码前先立了卡」 |
| 本地 hooks | `pnpm install-hooks` | 本机已装；pre-commit = vendor 只读 + whitespace + staged oxlint；pre-push = `pnpm typecheck && pnpm verify:fast` | 可选、per-clone、不入库；`tests/checks/install-hooks.test.ts` 允许 `absent`；`CABINET_SKIP_PRE_*_HOOK=1` 显式 bypass；高爆炸面补充命令默认只打印；pre-push **不跑任何测试** |
| CI | `.github/workflows/ci.yml` | `pnpm check:ci` = prepare → vendor-artifacts → check → `cdp:journeys` → `walk:dirty` → `pack-parity` → `release-smoke` → `upgrade-smoke` | push 只触发 `master`/`main`/`feat/**`；`master` 领先 `origin/master` **36 个 commit**，R5–R7 的 166 张卡修复从未被 CI 见过 |

### 3.3 共享资产没有成为默认入口

| 资产 | 行数 | 消费者数 |
|---|---:|---:|
| `tests/fixtures/adversarial-input-corpus.ts` | 47 | **1**（`tests/core/round1-retro-adversarial-corpus.spec.ts`） |
| `tests/host/fence-parameter-inventory.spec.ts`（专治同义反复） | 174 | **0** |
| `tests/` 中 import `tests/fixtures/` 的文件 | — | **2** |

同期表示变体类（M5）缺陷 R5 12 张、R6 9 张、R7 10 张。

### 3.4 「只靠自觉、无机械强制」的规则（抽样）

| 规则 | 守卫 |
|---|---|
| 硬规则 6「跨面/≥3 文件先立卡」 | ❌ 无（Gate 15 只在卡已标 `可关闭：是` 时校验台账无未竟项） |
| `docs/testing.md` §五.3「高危面提交前 fresh-context 对抗复核」 | ❌ 无（skill + 散文；`checks/`/`tests/`/`tools/`/`.github/` 零引用） |
| `docs/testing.md` §五「矩阵行义务」 | ❌ 无（409 张在盘卡里只有 7 张命中） |
| `docs/testing.md` §七「负控是义务，新门禁必配红测」 | ❌ 无（`protection-floor` 只锁集合，不锁「每门有负例」） |
| `docs/policy.md` §二.5「新增门禁必须消灭可复现的产品级缺陷类」 | ❌ 无（改 `gates.baseline.json` 即可全绿） |
| `docs/testing.md` §三「client 改动最小证据 = `pnpm check:ui`」 | ❌ 无（`pnpm check` 不按改动面强制附加） |
| `docs/testing.md` §八「全层禁 retry」 | ❌ 无 |
| `docs/contracts/security.md`「核验全程无 `eval`/`Function`」 | ❌ 无门禁也无 lint 规则 |

### 3.5 一处文档漂移

`docs/policy.md:15` 声称 Gate 7b 校验产出 `lib/client/index.js` 的 `new Function` / `__ModuleLoader__.load`。实测 `checks/gates/build-freshness.ts` 与 `tests/` 全仓 `grep new Function` **零命中**——该子句不存在。

---

## 四、四条从数据里读出的判断

1. **门禁与测试这条路径对产品缺陷发现的贡献率是 0%，而预算仍主要投向它。** 每轮 tests +1000~6000 行、gates +10~772 行，门禁总数七轮未变。门禁是「按已知形状写死」的，缺陷是「换形状」来的——BUG-1011 的顶层裸 `- id:` 覆盖、BUG-1013 的反引号动态导入与 `.endsWith()` 后缀白名单都是形状绕过。

2. **防线加得最狠的地方，正是下一轮缺陷最密的地方。** R7 给 `checks/` 加了 772 行（`safety-isolation` +368、`architecture-boundary` +218、eval `stats`/`judge-calibration` +218、handoff），同轮就有 7 张卡落在这些门禁/评测/发布扫描里（BUG-1006/1007/1009–1013）。R1/R3/R5/R6/R7 五轮都在修「门禁自身」。

3. **修复把缺陷压回自己的表面（稳定 1.4–1.6 倍富集），且每轮生产代码净增 500–1500 行。** 这个效应 R5/R6/R7 三轮一致，既没恶化也没好转——**真正的坏消息是绝对量不下降**。12-05 诊断的转向 1（拆上帝对象）执行了且有效，但转向 3（独立证伪嵌进日常节奏）完全没执行；R6 一笔改 168 个文件（其中生产 src 52 个、净增 1575 行），这种切片形状让「独立证伪」在切片内部根本无处落脚。

4. **「每轮修复都在改上一轮的测试期望」说明测试不是独立判据。** `033b4ae` 对齐 6 处旧断言、`69fc494` 对齐 3 处旧断言 + J3 选择器；R7 收口卡自述「若个别既有测试断言锁死了 Round-7 判为缺陷的旧行为，按合同赢原则对齐旧断言」。合同赢是对的，但**同 commit 里既修缺陷又改断言**，会让「测试是独立判据」这件事失效——`033b4ae` 里 `round5-s3-pending-supersede.spec.ts` 的三处断言为了通过加了 `{ confirmUntrusted: true }`，这既可能是合同赢、也可能是断言被削弱，没有独立证据可分。

---

## 五、复算命令

```sh
# 1.1 七轮盘点与来源分布
python3 - <<'EOF'
import glob, re, collections
for a, b, k in [(671,713,'R1'),(714,740,'R2'),(741,773,'R3'),(774,847,'R4'),
                (848,882,'R5'),(883,955,'R6'),(956,1013,'R7')]:
    c = collections.Counter()
    for f in glob.glob('_backlog/_archive/fixed_bugs/BUG-*.md'):
        n = int(re.search(r'BUG-(\d+)', f).group(1))
        if a <= n <= b:
            s = open(f).read(); c['n'] += 1
            c[re.search(r'^severity:\s*(\S+)', s, re.M).group(1)] += 1
            c['src:' + re.search(r'^source:\s*(\S+)', s, re.M).group(1)] += 1
    print(k, dict(c))
EOF

# 1.3 各轮根因段写完整路径的比例（决定跨轮可比性）
python3 - <<'EOF'
import glob, re, collections
def rnd(n):
    for a, b, k in [(671,713,'R1'),(714,740,'R2'),(741,773,'R3'),(774,847,'R4'),
                    (848,882,'R5'),(883,955,'R6'),(956,1013,'R7')]:
        if a <= n <= b: return k
    return 'R0'
tot = collections.Counter(); has = collections.Counter()
for n in range(671, 1014):
    fs = glob.glob(f'_backlog/_archive/fixed_bugs/BUG-{n}-*.md')
    if not fs: continue
    root = open(fs[0]).read().split('## 修好定义')[0]
    k = rnd(n); tot[k] += 1
    if re.search(r'(packages/dsh-smart-assistant/src|checks|tools|probes)/[\w./-]+\.(?:ts|tsx)', root):
        has[k] += 1
for k in ['R1','R2','R3','R4','R5','R6','R7']:
    print(k, f'{has[k]}/{tot[k]} = {has[k]/tot[k]*100:.0f}%')
EOF

# 1.3 修复面重叠率（只算生产 src，与随机基线对比）
python3 - <<'EOF'
import glob, re, subprocess
NSRC = 137
for k, a, b, base, head in [('R5',848,882,'cca02a1','89d329a'),
                            ('R6',883,955,'bc23a12','be9839e'),
                            ('R7',956,1013,'bfb16a8','cb1ebc5')]:
    prev = {p for p in subprocess.run(['git','diff','--name-only',base,head],
           capture_output=True, text=True).stdout.split()
           if p.startswith('packages/dsh-smart-assistant/src/')}
    tot = hit = 0
    for n in range(a, b+1):
        fs = glob.glob(f'_backlog/_archive/fixed_bugs/BUG-{n}-*.md')
        if not fs: continue
        tot += 1
        root = open(fs[0]).read().split('## 修好定义')[0]
        paths = set(re.findall(r'packages/dsh-smart-assistant/src/[\w./-]+\.(?:ts|tsx)', root))
        if paths & prev: hit += 1
    print(f'{k}: 重叠 {hit}/{tot} = {hit/tot*100:.0f}%  随机基线 {len(prev)}/{NSRC} = {len(prev)/NSRC*100:.0f}%')
EOF

# 1.4 时序轴「不适用」比例
python3 - <<'EOF'
import glob, re
for a, b, k in [(671,713,'R1'),(714,740,'R2'),(741,773,'R3'),(774,847,'R4'),
                (848,882,'R5'),(883,955,'R6'),(956,1013,'R7')]:
    tot = na = 0
    for n in range(a, b+1):
        fs = glob.glob(f'_backlog/_archive/fixed_bugs/BUG-{n}-*.md')
        if not fs: continue
        s = open(fs[0]).read()
        if '## 修好定义' not in s: continue
        tot += 1
        seg = s.split('## 修好定义')[1][:1200]
        if re.search(r'时序[^。\n]{0,40}(不适用|无|N/A|不涉及)', seg): na += 1
    print(k, f'{na}/{tot}')
EOF

# 1.5 12-21 决定后新增测试的 BUG- 标题占比
python3 - <<'EOF'
import subprocess, re, os
files = subprocess.run(['git','log','--since=2026-12-21','--diff-filter=A','--name-only',
        '--format=','--','tests/'], capture_output=True, text=True).stdout.split()
files = sorted({f for f in files if f.endswith(('.spec.ts','.test.ts')) and os.path.exists(f)})
tot = bug = 0
for f in files:
    s = open(f).read()
    tot += len(re.findall(r'^\s*it\(', s, re.M)); bug += len(re.findall(r"it\(['\"\`]BUG-", s))
print(f'{len(files)} 文件 / {tot} it() / {bug} ({bug/tot*100:.0f}%) 以 BUG- 开头')
EOF

# 1.6 12-05 四条转向的执行证据
git show 8664dd4^:packages/dsh-smart-assistant/src/host/roster-bridge.ts | wc -l   # 3649
git show 8664dd4:packages/dsh-smart-assistant/src/host/roster-bridge.ts | wc -l    # 647
grep -rl 'dsh-session-query' tests/ | wc -l                                        # 0
grep -rn 'commit-adversarial-review' checks/ tests/ tools/ .github/ | wc -l        # 0
wc -l checks/gates/*.ts | tail -1                                                  # 7095

# 三、门禁实现体分布与探针覆盖
wc -l checks/gates/{docs-collab,backlog-ledger,notes,markdown}.ts   # Gate 13-16
python3 -c "import json;print(len(json.load(open('tools/maintenance/gate-probes.baseline.json'))['probes']))"
git log --format='%h %ad %s' --date=short -- checks/verify/gates.baseline.json | tail -1

# 3.3 共享资产消费者
grep -rl 'adversarial-input-corpus' tests/ checks/
grep -rn 'fence-parameter-inventory' tests/ checks/

# CI 是否见过 R5-R7
git log --oneline origin/master..master | wc -l    # 36
git log -1 --format='%h %ad %s' --date=short origin/master
```

## 六、方法与口径提醒

- 类别打标是关键词规则、非互斥，只扫「标题 + 抓法 + 现象 + 根因」段；29 张卡未命中任何类别，R5/R6/R7 各有若干。M1（门禁自身）用标题级判据，避免「对抗复核」「门禁」等流程词污染——37 张与 `source: gate` 的 16 张是两个口径，前者含「门禁相关但来源标为 audit/contract」的卡。
- 「修复面重叠」只在 R5/R6/R7 可比：R2/R3/R4 的 `## 根因` 只有 7%–18% 写了完整路径（见 1.3）。**只算生产 src 并与随机基线对比后，重叠率是 63%/63%/72%、富集 1.4–1.6×，三轮稳定**——早期把整仓修复面（含测试）当分母会得到 89%/71%/88% 的虚高数字，不应采用。
- 卡片数严重低估真实缺陷量：R6/R7 的修复在提交前被 fresh-context 复核抓出约 68 / 45 项并当场修绿，按「当场修掉的不建卡」规矩不建卡。
- `source: runtime` 为 0 说明整个缺陷池是 Agent 自查产生的，**这批数据无法反映「逃到用户手里的缺陷」**——真实逃逸率未知。
