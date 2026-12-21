---
topic: 提交时质量：从四轮 177 张缺陷卡到常驻防线
intent: 用本仓四轮缺陷档案与外部研究证据，回答“如何把质量前移到提交时刻，而不是再来一轮 bug hunter”
---

# 提交时质量：从四轮 177 张缺陷卡到常驻防线

观察对象：`_backlog/_archive/fixed_bugs/` 的 177 张已修卡（`BUG-671`–`BUG-847`）、四轮 audit / remediation 收口卡、[`docs/testing.md`](../../../docs/testing.md)、[`docs/policy.md`](../../../docs/policy.md)、Round-1 复盘研究（`_backlog/_archive/research/261220-round1-remediation-retro/`）与外部文献。

## 一句话结论

四轮抓 bug 之所以「抓个没完」，不是 bug 无限，而是我们的质量产能主要来自**事后合同审计**，不是**提交时可执行的不变量**。四轮 177 张卡里 **174/177 来自 contract + audit**，**gate 来源只有 2 张**；Round-4 的 74 张里 **54 张（73%）正文引用更早轮次的 BUG 号**（同根邻格 / 旧修复回潮）。Round-1 复盘已经落过 S1–S7（三轴修好定义、门禁结构变异负控、check 前移、原子收口、有界并发），Round-4 仍然出 74 张——说明「写进卡里的三轴」是自证散文，不是会自己咬人的测试网。

下一步不该是再来一轮大猎杀，而是三件事一起做：**每次修复必须过 fresh-context 反方复核**、**每个根因必须闭合成类级矩阵 + 单一谓词**、**用变异强度 / 属性测试 / 差分测试给测试网定期打靶**。下面按 ROI 排序。

## 一、事实底账（可复算）

| 轮次 | 卡数 | P0 | P1 | P2 | contract | audit | gate | e2e |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Round-1（BUG-671–713） | 43 | 18 | 25 | 0 | 29 | 14 | 0 | 0 |
| Round-2（BUG-714–740） | 27 | 1 | 20 | 6 | 26 | 1 | 0 | 0 |
| Round-3（BUG-741–773） | 33 | 1 | 21 | 11 | 25 | 6 | 2 | 0 |
| Round-4（BUG-774–847） | 74 | 2 | 16 | 56 | 38 | 35 | 0 | 1 |
| **合计** | **177** | **22** | **82** | **73** | **118** | **56** | **2** | **1** |

- 四轮里「既有测试 / 门禁当场拦住」的只有 **2 张**（都是 Round-3 的 gate 类）；其余 175 张全是人（agent）读合同、写探针抓出来的。
- Round-4：**54/74** 张卡的正文引用了更早的 BUG 号（同根邻格、旧修复回潮、旧测试把错行为写成期望）。例：BUG-766→774、767→777/778、773→776、782→846、802→847。
- Round-4 有 **至少 4 张**卡明确记录「既有测试把错行为写成了期望」（BUG-775、776、795、821）；Round-2 还有 BUG-724（「测试从未点撤销」的假绿）。
- 修复后：**183 个测试文件 / 1197 条测试 / 17 道门禁**（Round-4 前是 112 / 763 / 16），Round-4 新增 29 个回归文件 / 166 个 `it()`。绿测更多了，但这不改变上面的来源结构。
- Round-1 复盘（2026-12-20）落过 S1–S7：三轴修好定义、门禁结构变异负控、共享对抗语料、相反合同搜索、`check:quick`、`backlog:close-bug`、有界并发。**Round-4 仍然出 74 张** —— 把规则写进模板只是「有记录」，没有变成「会被证伪的断言」。

复算：

```sh
python3 - <<'EOF'
import glob,re,collections
for a,b,k in [(671,713,'R1'),(714,740,'R2'),(741,773,'R3'),(774,847,'R4')]:
    c=collections.Counter()
    for f in glob.glob('_backlog/_archive/fixed_bugs/BUG-*.md'):
        n=int(re.search(r'BUG-(\d+)',f).group(1))
        if a<=n<=b:
            s=open(f).read(); c['n']+=1
            c[re.search(r'^severity:\s*(\S+)',s,re.M).group(1)]+=1
            c['src:'+re.search(r'^source:\s*(\S+)',s,re.M).group(1)]+=1
    print(k,dict(c))
EOF
# Round-4 引用更早 BUG 的卡数：
grep -lE 'BUG-[0-9]{3}' _backlog/_archive/fixed_bugs/BUG-7[7-9]*.md _backlog/_archive/fixed_bugs/BUG-8[0-4]*.md | wc -l
```

## 二、为什么现在的「三轴 + 修好定义」还不够

1. **四轴是修完以后的自证散文**：`## 修好定义` 由动手的人写，「不适用 + 理由」随时可写；没有独立的人（或 agent）真的去证伪它。Round-4 的 74 张卡里，多张是「修好定义写了四轴、但同一条谓词在另一条表面没接」（777/778、766→774、782→846、802→847）。
2. **回归测试是「单格」的**：只锁原 PoC 那一个输入/一条路径；没有**类级矩阵**（同一语义的全部表面、全部拼写、全部调用点）。54/74 的邻格率就是证据。
3. **测试是从实现反推的**：LLM/修复者读代码写测试，会把错误行为固化。外部研究给了硬数字：145 个 PR 上 LLM 生成的回归测试 **8%–17% 是 fault-enforcing（把错行为写成期望）**，仅 2.4%–4.8% 是 fault-revealing；83%–91% 的 fault-enforcing 测试会持续存在，开发者测试套件只抓到其中 14%–30%（[arXiv:2610.11835](https://arxiv.org/abs/2610.11835)）。本仓 BUG-775/776/795/821 就是活样本。
4. **覆盖率 / 状态覆盖 ≠ 预言机**：WeChat Pay 的 UAT 达到 100% 状态覆盖，仍被 model-guided PBT 抓出 59 个未知 bug（55 确认、45 已修）（[ASE'26](https://dl.acm.org/doi/10.1145/3832783.3834537)）。我们 1197 条绿测同样不是「对不对」的证明。
5. **门禁守的是结构与文档，不守语义**：四轮 177 张里 gate 来源 2 张。门禁自身也有盲区（Round-3 的 Gate 4 general / Gate 13 CJK；Round-4 的 Gate 15 从不校验 bug `source` 闭集）。而且 `docs/policy.md` 已冻结 Gate 13–16 的词法扩容——不能再靠加文本门禁。

## 三、外部研究怎么说（四条有用的证据）

### 1. Diff-aware 「catching tests」比通用加固强 4–20 倍 —— Meta JiTTests

Meta 在 diff 提交时生成**「在 proposed change 上失败、在父版本上通过」的 catching test**，用 diff + 推断的「改动意图 / 风险」来定向；22,126 条生成测试的统计：diff-aware 方法产生 weak catch 是普通 hardening 的 **4×**、是「偶然失败」baseline 的 **20×**；intent-aware 工作流对 **7.9% 的 diff** 找到 weak catch（普通 hardening 3.6%）。41 次向工程师的 reach out 里 8 个确认真 bug，其中 **4 个原本会造成严重线上故障**；误报的审阅成本只有几分钟。

→ 启示：**把「反方」放到离 diff 最近的地方**。我们的「每轮大审计」就是迟到的 catching；把 fresh-context 复核做成每次修复的收口前置，等价于本仓的 JiTTests。

来源：[Just-in-Time Catching Test Generation at Meta (arXiv 2601.22832)](https://ar5iv.labs.arxiv.org/html/2601.22832) · [ACM DOI](https://dl.acm.org/doi/10.1145/3803437.3805202)

### 2. LLM 生成的回归测试会「固化错误」——必须用合同/预言机把关

上面的 [arXiv:2610.11835](https://arxiv.org/abs/2610.11835) 证明 fault-enforcing 测试会长期累积。→ 启示：**测试先写「合同期望」（Tests-as-Data），再写代码**；「修前红」不是形式主义——红必须是「合同句子要求的断言」红，不是「实现当前输出」红。这也是 RE-51 的「客户契约」与「三域保护」的落点。

### 3. 变异测试是「考测试的考试」，但别把分数挂墙 —— 工业案例的 16 条建议

[Integrating Mutation Testing Into Developer Workflow: An Industrial Case Study (ASE'24)](https://dl.acm.org/doi/10.1145/3691620.3695273) 报告了 5 个技术挑战、9 个发现、16 条落地建议；[Google Testing Blog: Mutation Testing](https://testing.googleblog.com/2021/04/mutation-testing.html) 的实践是**按 diff 报 live mutants（存活变异体）**，而不是算一个全库 mutation score。→ 启示：**diff-scoped 变异探针**，报告「哪些断言没杀死变异」；先夜间/opt-in，不进阻断门，不做全局分数 KPI。

### 4. 属性测试能跨过「状态覆盖 100%」的幻觉

WeChat Pay 的 model-guided PBT 从 UAT 已覆盖的 100% 状态出发，用业务不变量合成 property，找到 59 个未知 bug（[ASE'26](https://dl.acm.org/doi/10.1145/3832783.3834537)）。→ 启示：对我们那些**纯函数**（`verification-trust` 的数字拼写、`ifc/paths` 的围栏、`knowledge/catalog` 的合并、`roster` 的 trim/merge、`routine` 的匹配）写**固定种子的属性测试 + 差分对拍**，比再补 50 条 example 更划算。

## 四、六条建议（按 ROI 排序）

### A. 修复收口前置「反方复核」：fresh-context、必须动手证伪（最便宜、最对症）

- 在 `修复落地` 前，另起一个**没有修者上下文**的 agent（或人）读 diff + 原 bug 卡 + 合同，任务是**证伪** `## 修好定义` 的每一条，并至少写/跑 1 个新探针；可以额外尝试构造「在 fix 上失败、在 parent 上通过」的 catching test。
- 落成 `.agents/skills/fix-adversarial-review/SKILL.md`（可复用现有 `code-review` 的并行双轴骨架）+ 修复卡 `## 修复落地` 必须有一行 `反方复核：agent — 探测了 X/Y/Z，未发现 / 发现 BUG-nnn`。
- 依据：四轮 174/177 来自合同审计（fresh context 有效）；54/74 是邻格（修者会沿自己的思路漏同一格）。Meta 的 diff-aware catching 数字也支持「越靠近 diff 越值钱」。
- 成本：每批 1 个 subagent / 几分钟；不新增门禁。

### B. Bug-class closure：类级矩阵 + 单一谓词 + 表面一致性

- 每张修复卡在 `## 修好定义` 之后加一列「**类**」（例如 `timestamp-equality-merge`、`dispatch-alert-surface-parity`、`numeric-spelling-variants`、`two-readers-same-index`）。
- **一个类一个枚举矩阵测试**：不是再锁原 PoC，而是从一份「单一清单」枚举所有成员（例：`matterAttentionSurfaces` = sidebar dot / board bucket / role-projection / dock / poll / hover），断言同状态同判定。Round-4 的 777/778、767、721 都能被这种表一次抓住。
- **单一谓词 / 单一解析器**：抽出 `matterNeedsAttention` / `isDispatchAlert` / 共享 `parseKnowledgeIndexCollections` 之类的 helper，并用 AST lint（或 `tests/checks` 的调用点 census）禁止别处再手写同义判断。Round-4 的 782→846、802→847、790（两条 parser 判法不一致）都是复制漂移。
- 依据：54/74 邻格；Round-1 复盘也点过「同源语义各自复制」。

### C. Diff-scoped 变异探针：「测试强度」而不是「测试数量」

- 做一个轻量 `probe:mutation`：对**改动的文件**做一小组语义变异（`>`↔`>=`、`===`↔`!==`、去掉一个 guard、枚举分支互换、把默认分支改成宽松），跑覆盖该文件的测试，报告**存活变异体**。
- 先只跑 4 个核心纯模块（`core/verify/verification-trust.ts`、`core/ifc/paths.ts`、`core/knowledge/catalog.ts`、`core/roster/{matters,dispatches}.ts`），夜间/手动，不进 PR 阻断。
- 依据：工业案例的 16 条建议 + Google 的 live-mutants 用法；本仓的「测试把错行为写成期望」正是需要 mutation 来戳穿的。
- 不建议：全库 mutation score、阈值墙、进 CI 阻断。

### D. 合同 → 测试的可追溯 + 差分 / 属性测试

- 给 `docs/contracts/*.md` 的 P0 句子编号（`C-SEC-1` 之类），维护一份**薄的** `tests/data/contract-clauses.yaml`（clause → test id / gate id / 不适用理由），用独立脚本检查引用存在（不动 Gate 13–16）。
- **差分/对拍**：同一语义两条实现必须同判——`evaluateToolPolicy` vs `isToolAllowedInSeatSurface`、`validateKnowledgeCollection` vs `resolveSeatKnowledgeCollections`、`ingest-target` 的 parser vs `catalog` 的 parser、UI 投影 vs 服务端 state。Round-4 的 786/790/825 都是这类分裂。
- **固定种子 PBT**：写一个零依赖的小生成器 helper，先覆盖数字拼写（795/798/799/801/805 一类）、路径别名（783/792）、trim/merge（814/816/817/818）。不装新依赖，PR 车道跑固定种子，夜间跑长种子。
- 依据：WeChat Pay PBT（100% state coverage 下仍 59 个未知 bug）；Round-4 值域/表示类占多数。

### E. 门禁元验证与「覆盖地图」——并让判据派生自单一源

- 维持 `probe:gates`；新增「**门禁变异**」：把某个 gate 的条件翻转，确认它的负控测试会红（Round-3 的 Gate 4 general / Gate 13 CJK 就是「门禁自己漏一格」）。
- 所有清单类判据（tier、forbidden slug、slot、schema 字段）**从单一源派生**，不要手抄；Round-3 的 BUG-770 和 Round-4 的 825 都是手抄表漂移。
- 不做：Gate 13–16 词法扩容（`docs/policy.md` 已冻结）；把探索性探针全量升成阻断门。

### F. 流程与度量：把「再来一轮 bug hunter」换成常驻节奏

- 加一个只读 `pnpm backlog:stats`（或小脚本）：每轮卡数 / 来源 / 严重级 / **邻格率** / 「测试写成期望」计数 / 修复后新增测试数。用**邻格率**当 leading indicator（本轮 73%）。
- 节奏：每个修复都走 A；每月一次「测试资产审计」（C+D+E）；只有在**新面落地**或季度检查时才做一次深度 bug hunt。不要再把「抓到 20+ 个 bug」当成功标准（Round-4 74 张里 56 张是 P2）。
- 规则：**同一个类在两轮里复发 → 必须落机械防线**（类级矩阵 / lint / 单一谓词），不能再只写一页散文。

## 五、最小起步（若拍板，建议先做 2 周试点）

1. **A 试点**：新写 `fix-adversarial-review` skill，在下一批 3–5 个修复上试跑；卡上留「反方复核」行。
2. **B 试点**：挑 3 个类（dispatch surface parity、numeric spelling variants、knowledge collection merge）写类级枚举矩阵。
3. **C 试点**：`probe:mutation` v0 只跑 `verification-trust.ts` + `ifc/paths.ts`，看存活变异体。
4. **D 试点**：给 1 份合同（security.md）的 P0 句子编号，建第一张 clause→test 表。

验收（若落地）：下一轮缺陷的**邻格率**从 73% 明显下降；修复后新增的「测试写成期望」为 0；每个试点类有可复跑矩阵 / 存活变异体报告；`pnpm check` 仍绿。

## 六、不建议做的

- **不要再用「再抓 20+ 个 bug」当成功标准**：Round-4 74 张里 56 张 P2；数量不是质量。
- **不要追覆盖率 / 测试数 / 状态覆盖率**：WeChat Pay 100% state coverage 仍出 59 个未知 bug；LLM 生成的测试 8–17% 把错行为写成期望。
- **不要把 LLM 生成的测试直接当 spec**：先有合同期望（Tests-as-Data），再写测试。
- **不要扩 Gate 13–16 词法门禁**（policy 冻结），也不要把全局 mutation score 挂墙（用 diff-scoped live mutants）。
- **不要全局复制「五把武器」**：先拿 1 个类/1 个模块试跑，看到存活变异体与邻格率下降再加码。

## 七、外部来源

- [Just-in-Time Catching Test Generation at Meta — arXiv:2601.22832](https://ar5iv.labs.arxiv.org/html/2601.22832) · [ACM DOI 10.1145/3803437.3805202](https://dl.acm.org/doi/10.1145/3803437.3805202)
- [On the Risks of using LLM-Generated Tests for Regression Testing — arXiv:2610.11835](https://arxiv.org/abs/2610.11835)
- [Integrating Mutation Testing Into Developer Workflow: An Industrial Case Study — ASE'24](https://dl.acm.org/doi/10.1145/3691620.3695273) · [IEEE](https://ieeexplore.ieee.org/document/10764893)
- [Model-Guided Property-Based Testing of WeChat Pay at Billion-User Scale — ASE'26](https://dl.acm.org/doi/10.1145/3832783.3834537)
- [Google Testing Blog — Mutation Testing (2021)](https://testing.googleblog.com/2021/04/mutation-testing.html)
- 本仓内部：[Round-1 修复复盘](../_archive/research/261220-round1-remediation-retro/README.md) · [docs/testing.md](../../../docs/testing.md) · [docs/policy.md](../../../docs/policy.md)
