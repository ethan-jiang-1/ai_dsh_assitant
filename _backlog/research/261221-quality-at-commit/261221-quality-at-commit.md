---
topic: 提交时质量：从四轮 177 张缺陷卡到常驻防线
intent: 用本仓四轮缺陷档案与外部研究证据，回答“如何把质量前移到提交时刻，而不是再来一轮 bug hunter”
---

# 提交时质量：从四轮 177 张缺陷卡到常驻防线

观察对象：`_backlog/_archive/fixed_bugs/` 的 177 张已修卡（`BUG-671`–`BUG-847`）、四轮 audit / remediation 收口卡、[`docs/testing.md`](../../../docs/testing.md)、[`docs/policy.md`](../../../docs/policy.md)、Round-1 复盘研究（`_backlog/_archive/research/261220-round1-remediation-retro/`）与外部文献。

## 一句话结论

四轮抓 bug 之所以「抓个没完」，核心原因不只是测试缺口，而是两件事叠加：**① 实现结构在批量生产缺陷**（反向字符串变体枚举、双实现/手抄字段比对、fail-open 静默降级、35–38 bug 大提交与按轮次命名的补丁测试文件）；**② 质量产能几乎全靠事后合同审计**（174/177 来自 contract + audit，gate 仅 2 张），缺乏在提交前真动手的构造性防错与分级对抗复核。

经复核与取舍后，**不造六套重型工具**，只落地四件高杠杆措施：**① 构造性防错（SSOT、编译期穷尽、解析归一化比对、fail-closed）**、**② 永久域内不变量套件直进 `pnpm test:spec`**（差分对拍 + 持久化往返/损坏/上限 + 复用 `createMulberry32` 的固定种子属性测试 + 单源 UI 矩阵）、**③ 分级触发的提交前 fresh-context 对抗复核（4 枪证伪）**、**④ 小提交 + 二犯必重构 + 清理 429 负载 flake**。

## 一、事实底账（已修正自引用复算）

| 轮次 | 卡数 | P0 | P1 | P2 | contract | audit | gate | e2e |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Round-1（BUG-671–713） | 43 | 18 | 25 | 0 | 29 | 14 | 0 | 0 |
| Round-2（BUG-714–740） | 27 | 1 | 20 | 6 | 26 | 1 | 0 | 0 |
| Round-3（BUG-741–773） | 33 | 1 | 21 | 11 | 25 | 6 | 2 | 0 |
| Round-4（BUG-774–847） | 74 | 2 | 16 | 56 | 38 | 35 | 0 | 1 |
| **合计** | **177** | **22** | **82** | **73** | **118** | **56** | **2** | **1** |

- **来源结构**：四轮里「既有测试 / 门禁当场拦住」的只有 **2 张**（都是 Round-3 的 gate 类）；其余 175 张均由审计阅读合同与写探针抓出。
- **修正后的 Round-4 引用拆解**（原稿 `grep -lE 'BUG-[0-9]{3}'` 会命中标题自身的 `BUG-7xx`，实跑得到 `74/74` 而非 `54/74`）：剔除自引用后，确实有 **54/74（73.0%）** 引用 `<774` 旧卡，但必须拆成两类完全不同的问题：
  - **27/74（36.5%）引用 Round 1–3（`BUG-671..773`）**（加上 `## 修复落地` 之前引用 Round-4 同批邻卡共 **32/74**）——这才是真正的近期修复邻格 / 回潮；
  - **27/74（36.5%）仅引用 `<671` 早期建功能卡**（如 `BUG-443` 知识索引、`BUG-379/380` routine）——属于存量代码第一次被深翻；
  - **20/74（27.0%）未引用任何 `<774` 卡**。
- **严重级收敛**：Round-1 为 `18 P0 / 25 P1 / 0 P2`，Round-4 为 `2 P0 / 16 P1 / 56 P2`（**76% 是 P2**，与「目标至少抓 20+ 个」的审计 KPI 有关）。
- Round-4 有 **至少 4 张**卡明确记录「既有测试把错行为写成了期望」（BUG-775、776、795、821）；Round-2 另有 BUG-724（「测试从未点撤销」的假绿）。
- 修复后规模：**183 个测试文件 / 1197 条测试 / 17 道门禁**（其中 Round-4 产了 29 个 `tests/*/round4-*.spec.ts` 补丁文件 / 166 个 `it()`）。
- 已知基线隐患：全量 `pnpm check` 曾因 `tests/host/real-loop-replay-and-chaos.spec.ts` 的 429 用例 `streamIdleTimeoutMs: 300/400` 过紧而在高负载下报 `TIMEOUT` 而非 `RATE_LIMIT`。

复算（剔除自引用、区分 R1–R3 近期邻格与 `<671` 存量旧卡）：

```sh
python3 - <<'EOF'
import glob, re, os, collections
for a, b, k in [(671, 713, 'R1'), (714, 740, 'R2'), (741, 773, 'R3'), (774, 847, 'R4')]:
    c = collections.Counter()
    for f in sorted(glob.glob('_backlog/_archive/fixed_bugs/BUG-*.md')):
        n = int(re.search(r'BUG-(\d+)', os.path.basename(f)).group(1))
        if a <= n <= b:
            s = open(f).read()
            c['n'] += 1
            c[re.search(r'^severity:\s*(\S+)', s, re.M).group(1)] += 1
            c['src:' + re.search(r'^source:\s*(\S+)', s, re.M).group(1)] += 1
    print(k, dict(c))

recent = old_only = none_earlier = disc_recent_or_peer = 0
for f in sorted(glob.glob('_backlog/_archive/fixed_bugs/BUG-*.md')):
    n = int(re.search(r'BUG-(\d+)', os.path.basename(f)).group(1))
    if not (774 <= n <= 847):
        continue
    s = open(f).read()
    refs = {int(x) for x in re.findall(r'BUG-(\d+)', s)} - {n}
    disc_refs = {int(x) for x in re.findall(r'BUG-(\d+)', s.split('## 修复落地')[0])} - {n}
    if any(671 <= r <= 773 for r in refs):
        recent += 1
    elif any(r < 671 for r in refs):
        old_only += 1
    else:
        none_earlier += 1
    if any(671 <= r <= 847 for r in disc_refs):
        disc_recent_or_peer += 1
print(f'R4 refs: r1_r3={recent}, old_only={old_only}, no_earlier={none_earlier}, disc_recent_or_peer={disc_recent_or_peer}')
EOF
```

## 二、根因诊断：为什么旧规则拦不住，以及本仓已有哪些资产

1. **构造性防错缺位（最大杠杆）**：
   - **反向拼字符串变体代替解析归一化**：`core/verify/verification-trust.ts` 通过 `numberVariants` 正向枚举 `toFixed(6)` / `万` / `亿` / 空格变体再正则匹配正文，单个 233 行文件贡献了 `BUG-795/798/799/801/805`；改成「单遍解析提取数字 → 归一化 → 容差比对」即可整类消解。
   - **双实现与手抄字段表（Split Truth）**：搜索提示写死 `Alt+K` 而监听判 `Ctrl/Cmd`（BUG-776）；派单告警在侧栏/signal 派生键/看板各写一套（BUG-777/778）；`ingest-target.ts` 与 `catalog.ts` 各写校验（BUG-790）；`checkCitations` 与 `readCitedSource` 各解 `%`（BUG-797/804）；`capsChanged` 漏 `maxTokens`（BUG-828）、`scheduleMatchesSpec` 漏 `timeZone`（BUG-840）——缺少编译期穷尽签名。
   - **fail-open 静默回落与下游 `if` 过滤**：损坏 `routines.json` 回落 `[]` 删除所有原生日程（BUG-837）；未知枚举静默回落宽松默认（BUG-786）；敏感信息裸传给下游指望记得过滤（BUG-806/807/808）；祖先密级未统一按覆盖路径取最大（BUG-782/783/846）。
2. **四轴自证散文 + 单格补丁测试 + 超大提交**：`## 修好定义` 由作者自填自审；Wave A（`b25bfd7`）一笔修 38 张、Wave B（`eb2c61c`）一笔修 35 张，同时生成 29 个 `tests/*/round4-*.spec.ts` 补丁文件，既难以有效审查，也让模块契约分散在轮次碎片里。
3. **测试从实现反推（fault-enforcing）**：[arXiv:2610.11835](https://arxiv.org/abs/2610.11835) 在 145 个 PR 上实测 LLM 生成回归测试 **8%–17% 把错行为写成期望**，83%–91% 长期存留，开发者套件仅抓 14%–30%。本仓 BUG-775/776/795/821 就是活样本。
4. **不可忽视的本仓既有资产（避免重复造轮子）**：
   - `probes/diagnose/nightly-invariants.ts` 已有零依赖 `createMulberry32` 随机属性检验 + 离线 JSONL 时序不变量扫描器；
   - `tools/maintenance/probe-gates.ts`（`pnpm probe:gates`）已有真克隆注入的门禁负控探针；
   - `docs/policy.md` 已冻结 Gate 13–16 的词法扩容。

## 三、外部研究证据（保留有效部分，修正对变异测试的误推）

- **Diff-aware catching tests（Meta JiTTests）**：[arXiv:2601.22832](https://arxiv.org/abs/2601.22832) / [ACM DOI](https://dl.acm.org/doi/10.1145/3803437.3805202) —— 面向 proposed diff 生成失败测试（而非通用 hardening）有效捕获率高 4×–20×；证明**把 fresh-context 反方放到提交 diff 旁边**价值最高。
- **LLM 回归测试固化错误**：[arXiv:2610.11835](https://arxiv.org/abs/2610.11835) —— 必须用合同/不变量做预言机，并对新增断言做对抗核查。
- **状态覆盖 100% ≠ 预言机（WeChat Pay PBT）**：[ASE'26](https://dl.acm.org/doi/10.1145/3832783.3834537) —— 100% state coverage 下仍被 model-guided PBT 抓出 59 个未知 bug。
- **关于变异测试的纠偏**：[ASE'24 工业案例](https://dl.acm.org/doi/10.1145/3691620.3695273) 与 [Google Testing Blog](https://testing.googleblog.com/2021/04/mutation-testing.html) 的 diff-scoped live mutants 擅长暴露**弱断言/漏测分支**，但**抓不住 fault-enforcing 测试**——当实现与测试共同编码了错误规格时，变异翻掉该分支仍会被错测试精准杀死。因此不应为自证“测试写成期望”而自造变异引擎。

## 四、定性裁决：采纳什么、否决什么

### 采纳（直接落地）

1. **构造性防错（第一优先级）**：高危面动手前过四条铁律——**SSOT 单一真相**、**编译期穷尽签名（`Record<keyof T, ...>` / `never`）**、**fail-closed 与解析归一化比对**、**不变量优先于叠加 `if`**。样板改造落在 `core/verify/verification-trust.ts`（parse-and-compare）、`core/roster/capabilities.ts`（`effectiveCapabilityRotationSignature`）、`core/roster/routines.ts`（`routineScheduleMatchesSpec`）与 `client/contract/api.ts`（`getMatterDispatchAttention` 三表面收束）。
2. **永久域内不变量套件直进 `pnpm test:spec`**：停止新建 `roundN-*` 补丁测试文件，改为在 `tests/core/`、`tests/client/` 常驻域内契约/不变量测试——双路差分对拍（`checkCitations` vs `readCitedSource`、`resolveKnowledgeIngestTarget` vs `discoverKnowledgeCollections`、`evaluateToolPolicy` vs `TOOL_CATALOG`）、持久化往返/损坏 fail-closed/上限边界、确定性 `Mulberry32` 随机属性检验、以及单源客户端派单关注度矩阵。
3. **分级触发的提交前 Fresh-Context 对抗复核**：落成 `.agents/skills/commit-adversarial-review/SKILL.md` 并写入 `docs/testing.md` §五。仅对高危面或 P0/P1 修复触发，给独立 subagent **仅喂 `git diff` + 合同 + 调用方（不喂作者自述）**，执行 4 枪证伪：① 正常路径回归、② 同源漏改表面、③ 边界与嵌套反例、④ fault-enforcing 断言审计。不做缺陷卡打卡字段。
4. **止血纪律**：小提交粒度、同类根因二犯必须做结构重构（禁叠 `if`）、修掉 `real-loop-replay-and-chaos.spec.ts` 的 429 负载超时 flake。

### 明确否决（防止重提）

- **自研 `probe:mutation` 变异探针**：逻辑上抓不到 fault-enforcing 测试，且自研变异算子极易产生大量等价变异体噪声，维护性价比低。
- **手工 `tests/data/contract-clauses.yaml`**：4 份合同合计仅 212 行（`security.md` 43 行），再抄一份 clause→test id 映射只会制造易漂移的第二事实源，亦违背 `docs/policy.md` 冻结纯文档元门禁的取向。
- **自动翻转门禁源码的「门禁变异引擎」**：现有 `pnpm probe:gates` 真克隆注入 + `tests/checks/` 负控单测已覆盖，无需再造二阶工具。
- **`pnpm backlog:stats` 脚本与月度审计仪式**：10 行 Python 即可按需复算，不值得长期维护额外 CLI。
- **以「再抓 20+ 个 bug」为成功标准的审计 KPI**：容易放大 P2 长尾噪声，替代为每次高危提交自带上述防线。

## 五、外部来源

- [Just-in-Time Catching Test Generation at Meta — arXiv:2601.22832](https://arxiv.org/abs/2601.22832) · [ACM DOI 10.1145/3803437.3805202](https://dl.acm.org/doi/10.1145/3803437.3805202)
- [On the Risks of using LLM-Generated Tests for Regression Testing — arXiv:2610.11835](https://arxiv.org/abs/2610.11835)
- [Integrating Mutation Testing Into Developer Workflow: An Industrial Case Study — ASE'24](https://dl.acm.org/doi/10.1145/3691620.3695273)
- [Model-Guided Property-Based Testing of WeChat Pay at Billion-User Scale — ASE'26](https://dl.acm.org/doi/10.1145/3832783.3834537)
- [Google Testing Blog — Mutation Testing (2021)](https://testing.googleblog.com/2021/04/mutation-testing.html)
- 本仓内部：[Round-1 修复复盘](../_archive/research/261220-round1-remediation-retro/README.md) · [docs/testing.md](../../../docs/testing.md) · [docs/policy.md](../../../docs/policy.md)
