---
status: 已结
opened: 2026-12-23
---

# 收口：把发现机制常驻化、把错误类别变成机械记忆、约束修复切片形状

> 立卡：2026-12-23 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[错误类别注册表与类级棘轮](../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)） ｜ 可关闭：是 ｜ 审查：agent — `pnpm check` 1490/1490（201 文件）+ typecheck 5/5 + lint/dup 绿 + `pnpm verify` 17/17；`pnpm check:ci` 全绿（walk:dirty 6 视口、pack-parity、release-smoke、upgrade-smoke）；三条棘轮与关卡卡口各有先红后绿负例（v2-gates 62/62、test-runner 18/18、backlog-close-bug 8/8、commit-evidence 18/18、rule-enforcement 5/5）
> 授权来源：用户 2026-12-23 明确「你是项目的 Owner，你来拍板需要做的事情，长线做对别短视」并授权 promote 成 issue；随后明示「我们就推进 Issue 落地吧，setup goal 静默自主推进」→ S1–S9 已落地（见切片台账）；同日最后要求「该归档的归档」→ 本卡收口归档。

## 外部结果三要素

- **触发**：七轮对抗审计（12-20 → 12-23，3.4 天）产出 343 张缺陷卡（BUG-671–BUG-1013），而 17 道门禁、约 1450 条测试、12 条冻结浏览器旅程与 5 视口脏态走查**没有抓到其中任何一张产品缺陷**（`source: gate` 16 张全是防线自身的假绿与绕过，`source: e2e` 1 张由 Agent 自建探针触发，`source: runtime` 0 张）。取证全文见 [逃逸率取证与错误类别归并](../research/261223-escape-rate-and-mistake-classes/261223-escape-rate-forensics.md)。
- **用户得到**：一个**不依赖用户点名**也能持续发现缺陷、且**同类问题第 3 次出现时机械阻断局部补丁**的仓库结构；加上一条对这套机制本身的 kill criterion——3 轮后若机械发现率仍为 0，这套机制要撤掉而不是继续叠加。
- **完成条件**：`## 验收标准` 全部达标、`## 切片台账` 各片有真证据、`审查：` 与 `去向：` 已记，且**主指标（机械防线抓到产品缺陷的张数）首次 > 0**。

## B 表中期结算（2026-12-23，S1–S6 落地后）

**本轮只落地了强制器，没有发生新的审计轮次**——因此 B 表四项里只有两项可测，另两项必须等下一轮。
如实记录，不做乐观外推。

| 指标 | 基线 | 现在 | 判定 |
|---|---|---|---|
| **主指标**：`source: gate` + `source: e2e` 抓到**产品**缺陷的张数 | 0 | **未测** | 新一轮审计尚未发生。已落地的六个强制器在下一轮的表现才是真数据 |
| 过程指标：新增 `it()` 以 `BUG-` 开头的比例 | 95%（346/365） | **0%**（AST 权威计数；棘轮基线 `657` 未增长） | **已达标**。那 9 个文本命中是夹具字符串，AST 计数正确地不计入 |
| 回归指标：修复面重叠富集倍数 | 1.4–1.6×（R5/R6/R7） | **未测** | 需要 R8 才能算 |
| 反向指标：九类七轮全勤的类别数 | 9 | **未测** | 需要 R8 才能算 |

**kill criterion 现在不能裁决**：它要求 3 轮后的主指标 > 0，而本轮没有产生新轮次。收口时把这一项移交 `_backlog/triggers.md` 的触发行（等 R8/R9 之后带回结算），而不是把卡留在 `待落地` 上。

已可确证的结构性变化（不依赖新轮次）：

- `src/` 内 `node:fs` 导入被棘轮锁在 38 个历史文件上，新增即红（M3，108 张的增量通道关闭）
- `ReadResult` 失败折叠必须带 `fail-open-ok: 原因｜owner｜expires`，到期即红（M4，69 张的增量通道关闭）
- 缺陷卡关卡必须声明 `classes:`、必须答第五轴、M7/M9 不得豁免时序轴
- 测试资产不得新增 `round*-*` 文件、BUG 标题 `it()` 计数只降不升
- 高危面 commit 必须带 `Adversarial-Review:` trailer，src+tests 同改必须带 `Contract:` trailer
- 规则↔强制器对照表把「无强制且已翻车」的 3 条规则摆成可审计的待办


## 当前情况（已确证）

1. **发现能力 100% 来自「读合同 + 写一次性探针」，触发方式是用户点名开轮。** R5→R6 间隔 66 分钟、R6→R7 间隔 6 小时，节奏完全由外部驱动。若明天不再开轮，发现率归零而缺陷注入率（修复）不变。
2. **修复把缺陷压回自己的表面，稳定 1.4–1.6 倍富集。** 只算生产 src 并与随机基线对比：R5 63%（基线 40%）、R6 63%（基线 43%）、R7 72%（基线 50%）。三轮一致——**没有恶化，但也没有好转，绝对量不下降**。R6 一笔改 168 个文件（其中生产 src 52 个、净增 1575 行），R7 一笔改 163 个（生产 src 51 个、净增 1549 行）。*注：R2/R3/R4 的卡片根因段只有 7%–18% 写了完整路径，跨轮对比只在这三轮成立。*
3. **12 个错误类别里 9 类七轮全勤**（每轮都出现）：M2 机密/污点 148 张、M9 时序/生命周期 82 张、M4 fail-open 静默回落 69 张、M8 双投影/SSOT 漂移 64 张、M6 ParseGap 62 张、M11 UI 错误态 57 张、M7 并发/竞态 52 张、M10 截断/上限 48 张、M5 表示变体 47 张。M3 路径围栏（108 张）不是全勤但量最大——R1 43 张、R6 35 张、R7 16 张，只有 R2/R3 为 0。另有 13 个复发家族有卡内自证的卡序列。
4. **12-05 二阶诊断的四条转向只执行了一条。** 转向 1（拆 `roster-bridge` 消双脑）已执行且有效（3649 → 647 行 + 4 个单责 coordinator）；转向 2（砍假 Mock 压在真接缝）、转向 3（独立证伪嵌进日常节奏）、转向 4（戒治理自转做减法）**完全没执行**——第 2 条的修复面富集正是转向 3 缺席的后果。
5. **12-21「停止写补丁测试」的决定只改了文件名。** 决定后新增 49 个测试文件 / 365 个 `it()`，其中 346 个（95%）标题以 `BUG-NNN` 开头；`ui-risk-and-concurrency-invariants.spec.ts` 换了名字，11 个 `it()` 仍全以 BUG 号开头。
6. **修好定义的四轴，最关键的一轴被大面积豁免。** R6 有 56/73（77%）把「时序」轴答成「不适用」，而并发类缺陷 R6 13 张、R7 9 张照旧出现；12 张卡本身就是并发类却答「不适用」。
7. **约 40% 的规则无机械强制。** 硬规则 6「先立卡」、`docs/testing.md` §五.3「高危面对抗复核」、§七「负控是义务」、`docs/policy.md` §二.5「新增门禁必须消灭产品级缺陷类」全部只有散文守卫；`commit-adversarial-review` 在 `checks/`、`tests/`、`tools/`、`.github/` 零引用。
8. **共享资产没成为默认入口。** `tests/fixtures/adversarial-input-corpus.ts`（47 行）只有 1 个消费者；`tests/host/fence-parameter-inventory.spec.ts`（174 行，专治同义反复）零消费者；同期表示变体类缺陷 R5 12 张、R6 9 张、R7 10 张。
9. **一处文档漂移。** `docs/policy.md:15` 声称 Gate 7b 校验产出 `lib/client/index.js` 的 `new Function`，实测全仓零命中，该子句不存在。

## 未决问题

- **S6（立即项）需要用户拍板**：`master` 领先 `origin/master` **36 个 commit**，R5–R7 的 166 张卡修复从未被 CI 见过。`pnpm check:ci` 是唯一把 `walk:dirty` / `pack-parity` / `release-smoke` / `upgrade-smoke` 变成阻塞的地方；本地 `pnpm check` 不含它们，pre-push hook 只跑 `typecheck && verify:fast`（**不跑任何测试**）。推远程是外向动作，本卡不代做。
- **L1 形式验证（TLA+/Lean4）的重启条件**：`notes/rejected/testing/2026-11-29-...md` 把它与重型 eval 框架一并否决为「L3 重型基础设施」。但并发/竞态（M7，52 张，跨七轮）现在是第一大类之一。本卡**不重提**，但把它作为 trigger 候选留在 `## 仍未取`，等 M7 在 S1–S5 落地后仍不收敛时再评估。
- **eval 是否该拉回主链路**：本卡判断**不该**。343 张几乎全是确定性轨道（「把 LLM 换成一个人按同样接口填参数，这个 bug 还会把系统搞崩吗？」→ 会），`checks/eval/` 修不了这批。`pins.code_sha` 落后 HEAD 346 个提交是独立问题，不在本卡范围。

## 方案与取舍

### 一条否决：M5 表示变体的 L2 规则不做

S7 原计划给 M5（表示变体，47 张）也装一条 L2 规则。实测后**否决**：

「比较扩展名/文件名之前必须 `toLowerCase()`」这条规则在 `src/` + `checks/` + `tools/` + `probes/`
命中 **63 处，逐条看全部是合法用法**——仓内文件按约定小写、构建产物路径比对、以及 BUG-1007
那处已经修成 `lowerName`。真正的 M5 缺陷只在「输入不可信」的面上成立（tarball 内容扫描、
路径白名单），而「这个输入可不可信」是每个面各自的领域判断，机械规则判不了。

按 12-05 Owner 二阶诊断给过的判据——**「它能不能在物理上让一整类产品级 Bug 再也写不出来？
否则一律不做」**——以及 `notes/rejected/testing/2026-11-29-…` 已否决「高误报检查直入 PR 阻断门」
的先例，这条规则不做。M5 的杠杆在 L3：`tests/fixtures/adversarial-input-corpus.ts` 只有 1 个
消费者、`tests/host/fence-parameter-inventory.spec.ts` 零消费者——那是资产采用问题，不是缺规则。

### 核心判断（拍板）

问题不是「防线不够」，而是**防线和缺陷不在同一条轨道上**。16 道门 + 1 道元门全部是静态文本/AST/YAML/git/构建产物比对，零运行态行为；缺陷是表示变体、fail-open 与并发。门禁是「按已知形状写死」的，缺陷是「换形状」来的——BUG-1011 的顶层裸 `- id:` 覆盖、BUG-1013 的反引号动态导入与 `.endsWith()` 后缀白名单都是形状绕过。

所以**不加第 18 道门禁**（数据：门禁七轮恒为 17，对产品缺陷发现率 0%）。钱花在另外三件事上：让发现机制常驻、让类别记忆变成机械事实、约束修复切片的形状。

### 明确不做（防重提）

| 不做 | 理由 |
|---|---|
| 第 18 道机械门禁 | 门禁七轮恒 17，产品缺陷发现率 0%；R7 给 `checks/` 加 772 行，同轮 7 张卡落在这些门禁里 |
| L4 eval 投入 | 343 张几乎全是确定性轨道；`checks/eval/` 不在 `check`/`check:ci`/CI 是设计选择不是缺口 |
| 覆盖率 KPI / CI retry / 重型 eval 框架 / VLM·Browser-Agent 进 PR 门 | `notes/rejected/testing/2026-11-29-...md` 已否决 |
| 自研 `probe:mutation` / `contract-clauses.yaml` / 门禁变异引擎 / `backlog:stats` / 「抓 ≥20 个 bug」KPI | `261221-quality-at-commit` 已否决 |
| 测试车道拆分 | `notes/rejected/testing/2026-12-09-...md` 已否决（A/B 证明收益落在负载噪声内） |
| note 存在性 / 词数门禁 | `notes/rejected/process/2026-11-30-...md` 已否决 |
| 形式验证 TLA+/Lean4 | 11-29 已否决；本卡不重提，留 trigger |

### 一个必须区分的判据：两类门禁

- **指望它发现新缺陷的门禁**：0% 贡献，数据证明，不要加。
- **锁死已有决定不被静默绕过的守卫**：有贡献。仓里少见的真起作用的两例是 `protection-floor`（锁门与探针集合）与 `lint-config-fingerprint`（焊死 `.oxlintrc.json` 规范化 SHA-256）。

本卡要加的只允许是**第二类**。任何新增守卫必须先答：它锁的是哪条已有决定？

### 切片设计（小步，每片独立可证伪）

不采用「一次铺开」。这个仓被一次铺开坑过（`0696533` 单提交 +3913 行 → 33 个 UI bug；R4 Wave A 一笔修 38 张、Wave B 一笔修 35 张）。每片独立可验收、独立可回退。

## 验收标准

**A. 机制验收（每片可独立判定）**

| 片 | 行为 | 类 | 通过/失败信号 | 反例/互补态 | 证据归属 |
|---|---|---|---|---|---|
| S1 | 错误类别注册表存在，12 类各有代表卡、已出现次数、当前最高强制层、已知缺口 | 确定性 | 注册表逐类可点开代表卡；新卡建卡时能机械判定属哪一类 | 29 张未归类卡须显式记为「未归类」而非强行归类 | `_backlog/ledgers/mistake-classes.md` + `pnpm verify` |
| S2 | `## 修好定义` 增加第五轴「为什么更高一层行不通」；并发类缺陷不得把时序轴答「不适用」 | 确定性 | 模板含第五轴；并发类卡片的时序轴豁免被机械拦截 | 非并发类卡片的时序轴豁免仍允许（防误伤） | `_backlog/bugs/README.md` 模板 + `pnpm verify` |
| S3 | 新增测试的 `it()` 标题以 `BUG-` 开头的比例 < 30%（现 95%） | 确定性 | 统计脚本可复算；`ui-risk-and-concurrency-invariants.spec.ts` 11 个 `it()` 改为类别级不变量命名 | 纯复现型测试允许保留 BUG 号作注释而非标题 | 统计脚本 + `pnpm test:spec` |
| S4 | 高危面提交前必须存在 fresh-context 复核证据；一个 commit 不得同时修缺陷与改旧断言 | 编排 | pre-push `SURFACE_RULES` 含高危面；改旧断言的 commit 必须引用合同条款 | 纯文档/样式/文案改动豁免 | `tools/maintenance/install-hooks.ts` + `tests/checks/` |
| S5 | 规则↔强制器对照表存在；强制手段为「无」且已翻车的规则要么升维要么删除 | 确定性 | 表逐条可判；删除动作有 commit 证据 | 不得只加粗语气重写（那是 pstack 明确禁止的失败模式） | 对照表 + `pnpm verify` |

**B. 效果验收（这套机制本身的 kill criterion）**

| 指标 | 基线 | 3 轮后目标 | 判据 |
|---|---|---|---|
| **主指标**：`source: gate` + `source: e2e` 抓到**产品**缺陷的张数 | **0** | **> 0** | 若仍为 0，这套机制要撤掉或换方向，**不得继续叠加** |
| 反向指标：九类七轮全勤的类别数 | 9 | 下降 | 类别不再全勤 = 类别级记忆起作用 |
| 过程指标：新 `it()` 以 `BUG-` 开头的比例 | 95% | < 30% | 直接对应 12-21 决定被静默绕过 |
| 回归指标：修复面重叠富集倍数（R(n) 卡点 R(n-1) 生产 src 修复面 ÷ 随机基线） | 1.4–1.6×（R5/R6/R7） | < 1.2× | 对应转向 3 缺席；**随机基线已扣除**（上一轮 src 修复面占 137 个生产 src 文件的比例），否则会得到 89%/71%/88% 的虚高数字 |

**C. 人工判断**

- 「哪些规则该升维、哪些该删」是产品/架构取舍，不机械判定——对照表建立后逐条过一遍人。
- kill criterion 的裁决由用户做，不由 Agent 自判。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S0 | 立卡 + 取证落盘（本卡 + 研究题） | 已完成 | `_backlog/_archive/research/261223-escape-rate-and-mistake-classes/` + `pnpm verify` |
| S7a | **M3 路径围栏 L2 封死**：Gate 2 新增 `rawFsImportRatchetProblems`——`src/` 内 `node:fs` 导入须在 6 个边界拥有者之内，38 个历史文件进只降不升棘轮 | 已完成 | `37718cd`；先红后绿 3 模式（新增绑定 / 全新文件 / 边界拥有者豁免）；`tests/checks/v2-gates.test.ts` 61/61 |
| S7b | **M4 fail-open 静默回落 L2 封死**：Gate 2 新增 `failOpenCollapseRatchetProblems`——`ReadResult` 失败分支折叠为空必须带 `fail-open-ok: 原因 \| owner \| expires`，过期即红；49 个历史站点进棘轮 | 已完成 | `f3b1462`；先红后绿 4 模式（无豁免 / 缺字段 / 已过期 / 完整未过期）；`tests/checks/v2-gates.test.ts` 62/62；`pnpm verify` 17/17 |
| S1 | **错误类别注册表**（`_backlog/ledgers/mistake-classes.md`，M1–M12）+ `pnpm mistake:classes` 审计（不进 `pnpm verify`，守住 Gate 13–16 冻结） | 已完成 | `b14f715` + `1878349`；`--recount` 逐项复现取证表（M2 148 / M3 108 / M9 82 / M4 69 / M8 64 / M6 62 / M11 57 / M7 52 / M10 48 / M5 47 / M1 37 / M12 30） |
| S2 | **修好定义第五轴 + 时序轴豁免收紧**：`pnpm backlog:close-bug` 机械拦三项（无 `classes:` / 缺 `升维` 轴 / M7·M9 的 `时序` 答不适用） | 已完成 | `b14f715`；`tests/checks/backlog-close-bug.test.ts` 8/8（覆盖 `未归类` 逃生口、长写法、同 commit 混合） |
| S3 | **给 12-21 决定装机械守卫**：`checks/test/lanes.ts` `assetDisciplineProblems` AST 棘轮（禁新 `round*-*` 文件、BUG 标题 `it()` 计数只降不升） | 已完成 | `36925b0`；先红后绿 2 模式；`tests/checks/test-runner.test.ts` 18/18；基线 74 文件 + 657 标题 |
| S4 | **高危面对抗复核 + contract 依据进 pre-push**：`Adversarial-Review:` / `Contract:` trailer，2026-12-24 起的新 commit 强制 | 已完成 | `03c8794`；临时仓端到端红证 exit=1 / 补 trailer 后 exit=0；`tests/checks/commit-evidence.test.ts` 18/18 |
| S5 | **规则↔强制器对照表 + 减法**：29 条规则，3 条「无强制且已翻车」；修正 `docs/policy.md` 声称存在实则不存在的 `new Function` 检查 | 已完成 | `72f2747`；`tests/checks/rule-enforcement.test.ts` 5/5 |
| S6 | **立即项**：本地跑 `pnpm check:ci` 取回 CI 地板对 R5–R7 树的信号（**不推远程**） | 已完成 | `pnpm check:ci` exit 0：`walk:dirty` 全 6 视口 + 英文暗色叠加 green、`pack-parity` 55 文件一致、`release-smoke` 干净 profile 装/卸/覆盖全绿、`upgrade-smoke` 数据存活全绿 |
| S7c | **M5 表示变体：L2 形态经实测否决**（不建规则） | 已完成（否决） | 「扩展名比较前必须 `toLowerCase()`」命中 63 处，逐条看全部合法；真缺陷只在输入不可信面上成立，机械判不了。记入 `_backlog/ledgers/mistake-classes.md` M5 行的已知缺口 |
| S8 | B 表结算：可测部分已记；剩余项（主指标、回归指标、类全勤数、kill criterion 裁决）移交 `_backlog/triggers.md` 触发行 | 已完成（移交 trigger） | 见 `## B 表中期结算` 与 `## 收口结论（2026-12-23）` |
| S9 | 两份活账本从 `_backlog/` 根迁入 `_backlog/ledgers/`：目录接缝归位（账本 ≠ 卡 ≠ 方法），工具路径×2、close-bug 报错、bugs/README 链接、本卡三处路径与三处入口链声明（根 AGENTS.md / _backlog 门牌与 README）同步 | 已完成 | `mistake:classes --recount` 绿（注册表一致，取证计数 M1–M12 逐项复现）；`rule:enforcement` 三条 MUST HANDLE 与 HEAD 旧内容对拍逐字相同（存量发现，非搬迁回归）；`tests/checks/rule-enforcement.test.ts` 5/5；Gate 15 绿 |

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/policy.md`、`docs/testing.md`、`notes/rejected/{testing,process,architecture,feature}/`、`_backlog/triggers.md` 与活跃 `notes/`。相关现行决定：Gate 13–16 词法扩容冻结（`docs/policy.md` §二.5）、门禁正规退役三处同步规程（§二.6）、提交时构造防错四条铁律与分级对抗复核（`docs/testing.md` §五）、测试与评测决策正本 `notes/implemented/testing/2026-12-21-...md`、薄宿主单责协调与真接缝验证转向 `notes/implemented/architecture/2026-12-05-...md`。已满足的重启条件：无。未满足：TLA+/Lean4（见 `## 未决问题`）。
- 本卡不改变任何现行合同；S1–S5 的落点若触及 `docs/policy.md` / `docs/testing.md` / `_backlog/bugs/README.md`，按硬规则 6 与 P0 例外面走 `等人拍板`。

## 关闭条件

原定：`## 验收标准` A 全部达标、B 表结算完成、`## 切片台账` 各片有真证据、`审查：` 与 `去向：` 已记后归档。

**收口（2026-12-23）**：A 五项全部达标，S0–S9 有真证据，`审查：` 与 `去向：` 已记。B 表的可测部分记在 `## B 表中期结算`；剩余项（主指标、回归指标、九类全勤数、kill criterion 裁决）移交 `_backlog/triggers.md` 的触发行，不在本卡上挂着。去向载体 = [错误类别注册表与类级棘轮](../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)。

## 收口结论（2026-12-23）

- **已交付**：错误类别注册表（`_backlog/ledgers/mistake-classes.md`，M1–M12）与 `pnpm mistake:classes`；Gate 2 两条类级棘轮（M3 raw `node:fs` 导入、M4 fail-open 折叠 + 到期豁免）与测试跑器的 `assetDisciplineProblems`（M12）；`backlog:close-bug` 三项前置（`classes:` / 第五轴 / M7·M9 时序轴）；pre-push 的 `Adversarial-Review:` / `Contract:` trailer；规则↔强制器对照表（`_backlog/ledgers/rule-enforcement.md`）与 `pnpm rule:enforcement`。
- **审查**：`pnpm check` 1490/1490（201 文件）+ `pnpm verify` 17/17 + `pnpm check:ci` 全绿。三条棘轮各自先红后绿；基线数量只降不升（raw-fs 38 文件、fail-open 49 站点、asset discipline 74 文件 / 657 标题）。
- **去向**：[错误类别注册表与类级棘轮](../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)（`notes/implemented/testing/`，已由 `docs/testing.md` §九 与 `docs/policy.md` §三 入链）。
- **验收**：A 表全部达标；B 表可测项见 `## B 表中期结算`（新增 `it()` 以 `BUG-` 开头 95% → 0%）。主指标 / 回归指标 / 类全勤数 / kill criterion 未测，已移交 `_backlog/triggers.md` 的触发行。
- **顺带修**：`docs/policy.md` Gate 7 行那句「Gate 7b 校验产出 `lib/client/index.js` 的 `new Function`」实测全仓无此检查，已改为如实说明该检查不存在。
- **未做（明确否决）**：第 18 道门禁、M5 的 L2 规则（实测 63 处命中全合法）、eval 回主链路、TLA+/Lean4 重提。

## 仍未取

- **推不推这 46 个未推 commit**（`pnpm check:ci` 已在本地全绿，但推远程是外向动作，本卡不代做——仍是用户的选择）。
- **已移交 trigger**：R8/R9 之后结算 B 表并裁决 kill criterion → 见 `_backlog/triggers.md`。
- **已移交 trigger**：TLA+/Lean4 的重启条件（M7 并发/竞态在机制落地后仍不收敛）→ 见 `_backlog/triggers.md`。
- 真实逃逸率：`source: runtime` 为 0 说明整个缺陷池是 Agent 自查产生的，**「逃到用户手里的缺陷」数量未知**。本卡的主指标只能衡量「机械发现率」，不能衡量「用户面逃逸率」——后者需要独立的口径（用户报障登记），不在本卡范围。
