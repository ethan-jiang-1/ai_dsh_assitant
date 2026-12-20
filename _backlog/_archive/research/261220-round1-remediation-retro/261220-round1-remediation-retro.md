---
topic: Round-1 43 项缺陷修复复盘
intent: 用 6bf9f00..HEAD 的修复历史、43 张缺陷卡和本次全量验证的返工记录，筛出下一轮最值得做的测试资产、门禁与流程改进
---

# Round-1 43 项缺陷修复复盘：哪些防线可以提前一步

观察对象：`6bf9f00..0f598a0`（19 commits，131 files，+3762 / −618），`BUG-671`–`BUG-713` 共 43 张 P0/P1 卡。证据来自 Git 历史、43 张已修卡及其 `## 抓法` / `## 修好定义`、[缺陷来源分类](../../../bugs/README.md)、[测试宪法](../../../../docs/testing.md)、[门禁政策](../../../../docs/policy.md) 与本次修复中 4 次失败的全量 `pnpm check`。

## 一句话结论

这一轮真正高效的探针不是某条新断言，而是 **先读合同、再写可执行 PoC、专找“同一语义的第二条路径”的合同定向探索（contract 29 张，audit 14 张，gate 0 张）**。当时全绿的既有测试和 16 项快速门禁没有抓到任何一张卡，主因不是“测试少”，而是三类**结构空白**没有被当成缺陷面：

1. `undefined` / `null` / `[]` / `""` / 解析失败 被默认为“无限制”或“正常”；
2. 同一语义存在别名拼写、旁路入口或包装形式（`~/`、`//`、`download`、全角负号、`<x:row>`……）；
3. 同一状态的第二次进入（cancel / undo / retry / recover）以及失败后的副作用没有守恒。

下一轮若继续只补“本复现的单点断言”，会继续付 43 次补丁的学费。最值得做的是把这三类空白写进**修复出口**，再让门禁的负控从“一条反例”升级为“结构变体矩阵”。

## 事实底账

- 缺陷：43 张，18 P0 / 25 P1；source：contract 29、audit 14、gate 0。
- 修复：10 个切片，19 个 commit，131 文件，新增 15 个回归测试文件、48 个新 `it()`，另修改 12 个既有测试文件。
- 验证：最终 `VITEST_MAX_WORKERS=3 pnpm check` → **945 executed / 945 passed（131 files） + verify 17/17**；`pnpm verify --fast` → 16 passed / 1 skipped（Gate 7 明确跳过）。
- 返工：全量 `pnpm check` 成功前失败了 4 次——5 个 jscpd 克隆；2 个 `tests/checks/*.spec.ts` 车道后缀违规；3 个既有 suite 的语义 fixture 需要随新合同更新；7 个用例在默认高并发下因负载失败（`gate-sampling` 180s 超时、`assembled-web-boot` 1 个 20s 超时 + 5 个等待 DOM 的断言失败）。其中前三次都是无需进入 945 条测试即可发现的静态问题，最后一次是纯并发负载。
- 本次最终新增/改动的测试文件与逐切片证据均可在 `git log 6bf9f00..HEAD` 与归档缺陷卡 `## 修复落地（2026-12-20）` 复算。

## 哪里漏了：五种反复出现的结构缺口

| 缺口 | 本轮的样子 | 典型缺陷 | 既有绿测为什么看不见 |
|---|---|---|---|
| 非法/空值 = 放宽 | 解析失败回到默认档、空 `tiers`/`seats` 变全档位、`verificationTrust === undefined` 仍绿、坏掉 `pack-lock` 先隔离再抛错 | 688、690、695、697、701、706、708、709 | happy path 都绿；没有“显式但非法”与“真正缺省”的区分断言 |
| 同义拼写与旁路入口 | `~/`、双斜杠、代理环境变量、`camelCase`、`download/export`、全角负号、`İ` 大小写、带前缀的 XLSX 行 | 671、672、674、691、704、705、711、712 | 把规范化写在单个入口或单个用例里，未断言“不同拼写同一判定” |
| 同源语义各自复制 | 门禁重写 YAML 解析、客户端的信任推导、上游 proxy 语义、上游新增 preset、手工维护的 redline 清单 | 674、690、691、708、709、711 | 复制出的副本不会一起漂移；缺少“与生产同源/未覆盖即红”的机械约束 |
| 状态第二次进入 | 强制回滚发成正向重放、取消的 staging 复活、undo 变 noop 仍返回 ok、revert 删掉原有规则、catch 路径预算未扣 | 682、683、696、697、698、703、706 | 只断言第一次动作的返回，不断言失败/重试/撤销后的状态与副作用 |
| 不受信任的数据靠类型/过滤收口 | Pack 保留 `authorizedDirs`、导入保留 `canDispatch`/`retiredSessionIds`、路由透传 edits、模型 JSON 省字段、YAML 字符串注入 | 685、687、688、699、710 | 校验只在正常路径；错误输入经 `filter` 后为空反而变成“无限制” |

另外一类是**元层**：`BUG-711`（4 个门禁假绿）和 `BUG-712`（判分器假绿）说明“验证器本身也是代码，也需要同等级负控”。本轮修好它们后，门禁的采样层 `probe-gates` 仍是 26 个单点探针，挡不住“把同一门禁换一种结构形状”的下一次变异。

## 候选改进（按严重性排序）

### S1｜把 `## 修好定义` 扩成三轴证伪清单，并由独立 review 核签

**类别：流程 + 测试资产。**

2026-12-14 已把“矩阵行义务”写进 [docs/testing.md §五](../../../../docs/testing.md)：能力 × 档位 × 能力开关 × 入口 × 内容来源 × 参数拼写。但本轮漏出的最多的是它**没有覆盖**的轴：值域（缺省/空/非法/未知枚举）、表示形式（全角/大小写/别名）、时序（失败后的状态、撤销/重试/取消/恢复）。可量化：43 张已修卡里 `矩阵行` 0 命中、`修复前红` 仅 2 张；`_backlog/methods/adversarial-fence-matrix.md` 早已把矩阵行列成完成条件，但 `_backlog/bugs/README.md` 的模板和 `report-bug` 的填写清单没提它（docs 又受 Gate 14 限制不能回链）。规则不在填写点，于是 43 张卡 0 张照做。**必须改模板与 review 填写点，不是再在 docs 写原则。**

建议把修好定义模板固定为三问，每问要求给出至少一个**修复前会红的断言**（没有就写“不适用 + 理由”，reviewer 可拒绝）：

1. **值域**：`undefined` / `null` / `[]` / `""` / 未知枚举 / 错类型 / 解析失败，各自得到什么结果？
2. **表示**：同一语义的别名、包装、编码、大小写、全半角，是否同一判定？
3. **时序**：失败/取消/撤销/重试/重启后，状态和副作用（预算、staging、锁、文件）还在正确位置吗？

证据：688、695、701、706、709 都属值域轴；671、672、674、691、704、705、711 属表示轴；682、683、696–698、703、706 属时序轴。落点应是 `report-bug` 技能、缺陷卡模板和 review 检查单，**不是再写一篇长规约**。

验收：下一张 P0/P1 卡的 `## 修好定义` 能按三轴逐条指向测试 id；任意一张只有复现断言、没有相邻格的卡不能翻 `修复就绪`。用“复写 43 张卡里任一缺陷的相邻变体”抽查，测试应能抓到而不是只抓原 PoC。

### S2｜给门禁/判分器做“结构变异”负控，并让门禁与生产共享解析器与派生清单

**类别：自动检查。**

证据：BUG-711 的 Gate 3（`!!js` 表达式可藏 `disabled`）、Gate 4（vendor `insert` 行不可见）、Gate 8e（漏 6 条红线 override id）、Gate 9（变量/解构/方括号读 `DSH_HOME` 不可见）；BUG-712 的工具报错记成功、rawArgs 漏检、N≥5 DAG 截断。修 711/712 时也实际踩到清单双写：把 6 条红线常量补进代码和 patch 后，`v2-gates.test.ts` 的 fixture 仍手写旧清单而变红。

建议：

- 在 `tests/checks/` 加一份共享结构变异负控表：`insert` / `group: true + config.plugins` 包装、`!!js` 取值、变量解构、别名 id、引号/大小写变体，逐门禁断言**能**抓到；`probe-gates.ts` 继续保持“每个 probe 可复跑”的格式，但一条门禁的典型形状至少两种。
- 门禁不要另写一套 loader/YAML 语义：优先复用生产同一 helper。S9 把 `collectCordisRows` 抽成共享即此方向；新门禁若必须解析，先找现成 parsed form。
- 对“上游可能新增”的集合，用**未归类即红**代替手工全量维护：所有上游 preset 必须命中禁用清单或显式例外；红线 id 从带标记的单一来源派生，别在常量 + fixture 手抄两份。DSH 0.3.0 的 `preset-chat`（708）和 6 条 recommendation chain 覆盖（711）正是漏在升级期间的。
- 每条门禁新增负控必须先在当前门禁上见红（文档已有这条义务，把它加到 PR 检查单并由 reviewer 看 probe 输出）。

验收：往每道门禁注入结构变体，probe 表单点变红；手写清单删一项时，至少一个测试/门禁而非只有 reviewer 能发现。

### S3｜把本轮的对抗输入抽成共享语料，而不是 43 份私有回归

**类别：测试资产。**

证据：本轮最高产的输入形状高度集中：路径形态（`~/`、`//`、symlink `/var`）、数值（负号/全角负号/货币/亿级舍入）、Unicode（软连字符、土耳其 `İ`）、命名空间 XML 前缀、截断 inflate（683）、空数组/未知枚举。它们分别散在很多新测试文件里；下一次同一族的新函数不会自动补考。更具体的例子：`tests/core/ifc-unkeyed-path-fences.spec.ts` 曾只断言中间谓词 `looksLikeLocalPath('~/secrets.txt') === true`，没有把展开后的最终判定拉进同判表，`~/` 的绕过恰好藏在其间（671）。

建议：在 `tests/core/` 建一个表驱动 `adversarial-input-corpus`（路径形态、数字、Unicode、结构包络），让新解析器/守卫在引入时就能调用统一表；同时把合同探索的“找第二路径”的步骤留在 `## 抓法` 里可复用。不要把全部 43 张卡的 PoC 塞进常规 CI——只固化已确认的断言与共享语料，临时探索仍留脚本世界。

验收：新函数接入语料只需一个枚举；至少让本轮已修的解析器/守卫在表驱动下能复现原先的相邻变体。

### S4｜把“相反合同搜索”放进 `修复就绪`，并把旧测试冲突显性裁决

**类别：流程。**

证据：本轮 7 个既有测试文件里写的是“旧合同/旧实现”，修复时不得不改：`tests/core/brain-and-verify.spec.ts` 与 `tests/core/executive-corpus-invariants.spec.ts`（无 `contradicts` 的 rewrite 以前期望静默覆盖）、`tests/host/headless-overlay-guard.spec.ts`（缺 loader 以前允许通过）、`tests/client/cabinet-ui-slots.spec.ts`（没有 trust 字段仍期望绿色）、`tests/host/companion-and-mcp-containment.spec.ts`（crm 资源读取以前不要审批）、`tests/core/ifc-mcp-classification.spec.ts`（`export/download` 旧动词归类）、`tests/client/dream-tab.spec.ts`（force revert 旧请求）。有些测试不是坏，只能保留差别——`ingest-trust-and-source-seams` 的既有预期逼我们引入 `principalInitiated` 例外，说明“BUG 成立”≠“旧行为全错”。

建议在 `修复就绪` 前加一张必须填的**相反证据**：用 `rg` 找同语义的现有测试/合同句子，逐条写结论（合同赢→同步改测试与 docs；合同有例外→在修好定义里写明；纯旧实现→更新断言并链接合同）。把“改旧测试”视为需要 review 的合同变更，不是妨碍修复的杂音。reviewer 检查：没有相反证据清单就不要把 `修复就绪` 翻成 `修复落地`。

验收：下一次用户或 agent 读到一张“已修”卡，能先看到它改动了哪些旧断言、为何改动；不再靠全量 945 测试偶然撞出。

### S5｜让 `pnpm check` 把便宜的门禁放前面，给测试入口做语法预检

**类别：工具经济。**

证据：4 次全量失败中 3 次是静态问题——Gate 2 的新 `as unknown` cast、Gate 8 的 override ledger/atlas 漂移、`tests/checks/*.spec.ts` 车道后缀（要求 `.test.ts`）、以及 5 个 jscpd 克隆。它们分别被 `verify:fast`、测试跑器与 `dup` 兜住，但当前 `pnpm check` 的顺序是 build → typecheck → lint → dup → test → verify：等发现时，最贵的 945 条测试已经跑完一轮（每轮约 2–5 分钟）。

建议：

- 加 `pnpm check:quick`（build → typecheck → lint → dup → verify:fast），或者直接把 `verify:fast` 提到 `pnpm check` 的 test 之前；完整 `verify` 仍留最后。dev 迭代后先跑 quick 再跑全量。
- 把 `tests/checks/*.test.ts` 这类车道文件名语法校验放到测试跑器 spawn 之前的显式预检，失败立即返回而不是 build/typecheck/lint/dup 之后。
- 在 `docs/reference/commands.md` 的 command 表里写一行“先 quick 后 full”；别把它变成新建文档的负担。

验收：注入一个新 `as unknown` 或错后缀的假改动，`pnpm check:quick` 在进入 945 条测试前就失败；全量首轮失败率下降。

### S6｜用单一收口原子操作翻转缺陷卡状态，别靠手工批量替换

**类别：流程 / 工具。**

证据：收口后 `pnpm verify --fast` 16/16 全绿，但归档的 9 张 S1 卡 frontmatter 仍是 `status: 修复就绪`——当时批量脚本只改了状态行、没改 frontmatter；Gate 15 只核对活跃区，`git mv` 后便脱离视线。9 张错态卡直到收口后人工复扫才修正（`0f598a0`）。

不建议为此扩容 Gate 15 词法检查：[docs/policy.md](../../../../docs/policy.md) 已冻结 Gate 13–16 的文本规则扩容。更便宜的是把收口做成一个**幂等的原子步骤/小脚本**（或至少统一 checklist）：以 frontmatter 为唯一驱动，同一次操作完成 `status` + 状态行 `审查`/`去向` + 索引行 + `git mv`；脚本重跑无副作用。可用 `tests/checks` 给该 helper 单测，而不是再写一个解析归档文字的文本 gate。

验收：拿一张 `修复就绪` 的 fixture 卡运行收口 helper，落盘后只在 `_archive/fixed_bugs/`、frontmatter 为 `已修`、索引到位；两次运行结果相同；不再存在“状态行已改、frontmatter 没改”的第二套字符串写法。

### S7｜全量测试用有界并发，别把超时当产品失败

**类别：工具经济 / 稳定性。**

证据：默认并发下 `gate-sampling.test.ts` 180s 超时、`assembled-web-boot.spec.ts` 1 个 20s 超时 + 5 个等待 DOM 的断言失败，共 7 个红；单独复跑分别 2/2、11/11 全绿；同一棵树用 `VITEST_MAX_WORKERS=3 pnpm check` → 945/945 + 17/17 全绿。该超时不是代码回归，是整套 131 文件同跑时的 CPU 争抢。它吞掉了一整轮 328s 的测试并污染“是否真绿”的判断。

建议：在 `vitest.config.ts` 或 `checks/test/run.ts` 对全量 lane 设默认有界并发（先 A/B 测 3/4/默认并记录墙钟），或在 `docs/testing.md` 写清本机 `VITEST_MAX_WORKERS` 的用法。不要只把 180s/20s 调大掩盖负载问题。验收：同一棵树连续两次全量稳定，且传 `VITEST_MAX_WORKERS=3` 与默认结果一致；超时信息带上机器并发证据。

## 不建议做的（免得再次治理自转）

- **不要只加一条文档规则。** “矩阵行义务”已经写在 docs/testing.md 里，本轮照样漏；必须进模板、review 或门禁，否则只是增加上下文负载。
- **不要用覆盖率、测试数量或更多 gate baseline 证明安全。** 43 张卡中 source=gate 为 0；这轮缺的是值域/表示/时序的证伪视角，不是更多 happy-path 样本。
- **不要把所有超时简单调大。** 7 个 timeout 单独复跑全绿；根因是并发和资源争抢。把超时当成“已处理”会把真正的负载信号抹掉。
- **不要再扩 Gate 13–16 的词法元门禁。** [docs/policy.md](../../../../docs/policy.md) 已冻结这类脱离运行时行为的文本规则；归档卡状态这类账本卫生问题应靠原子化的收口脚本，而不是另一条文本正则 gate。
- **不要把临时 PoC 全量变成 CI 门。** 对抗探索本身有误报和成本，保持合同定向探索的临场性，只把已确认的家庭级语料/断言固化。

## 如果只做三件

1. **S1**：把值域、表示、时序三轴写进 `修好定义`，再补上 S4 的相反合同搜索（决定修复者能否想到并留下相邻格与旧合同）。
2. **S2 + S3**：门禁/判分器结构变异负控、与生产同源与共享对抗语料（否则所有防守都可以被形状绕过）。
3. **S5 + S7**：check 前移与全量有界并发（减少 945 条测试被静态问题和负载浪费的返工）。

## 复算命令

```sh
git rev-list --count 6bf9f00..HEAD     # 19
git diff --shortstat 6bf9f00..HEAD    # 131 files, 3762 insertions, 618 deletions
git log --oneline --reverse 6bf9f00..HEAD
VITEST_MAX_WORKERS=3 pnpm check       # 945/945 + verify 17/17
node checks/verify/run.ts --fast      # 16 passed, 1 skipped
```
