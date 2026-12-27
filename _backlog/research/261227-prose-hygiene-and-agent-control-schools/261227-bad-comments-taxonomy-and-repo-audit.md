---
topic: AI Coding 时代坏注释实证分类与本仓源码注释审计
intent: 结合学术实证与 pstack/DSH 两种工程哲学，建立坏注释分类学，并对本仓 src/、checks/、tests/ 的真实注释与抑制指令做定量+分层抽样基线
---

# AI Coding 时代“坏注释”实证分类与本仓源码审计

> 性质：研究原料（只读审计，不改源码）。数据采集基准：2026-12-27 仓库 `git ls-files` 工作树快照。
> **对抗勘误锚点（必读）**：本稿为蓝方初稿，经独立红队 A 源码复核发现 4 处重要勘误与反转（① `src/` 含 `BUG-NNN` 实为 **746 行**而非 639 行；② `fixed_bugs/` 按最新 60 张入 L2 冷库，**`BUG-NNN` 是 `pnpm backlog:history` 的 O(1) 唯一外键，不可剥除**；③ `cards.tsx:443-453` 实为高价值 M9 双步部分失败契约；④ `exportJsdocProblems` 实际仅守 11 文件 / 769 行公开导出而非 4,661 行）。请以 [材料 4：红蓝对抗裁决](261227-red-blue-adversarial-review.md) 中的修正结论为准。

## 一、为什么 AI Coding 时代重新定义了“坏注释”？

传统软件工程（《代码大全》、Ousterhout *A Philosophy of Software Design*）面对的是**注释供给不足**的人类时代；Coding Agent 彻底反转了供需曲线：大模型产出文字的边际成本接近零，而高速改码使注释与代码脱节（Comment-Code Inconsistency, CCI）的速率放大 5–10 倍。更关键的是**读者变了**：人类老兵读到可疑注释会怀疑，LLM 对自然语言指令有极强的顺从惯性。

### 1.1 实证研究证据（2024–2026）

| 研究 / 来源 | 核心发现 | 对本仓的直接含义 |
|---|---|---|
| *Comment Traps: How Defective Commented-Out Code Augment Defects in AI-Assisted Code Generation*（arXiv, Feb 2026） | 上下文存在有缺陷的注释掉代码时，Copilot / Cursor 生成缺陷代码的比例高达 **58.17%**；即使在 prompt 中明确指令“忽略注释块”，缺陷降幅也不到 **22%** | 死代码注释与过时示例对 Agent 不是中性噪声，而是高概率**主动致错源** |
| *Do LLMs and Coding Agents Know What to Ignore? An Empirical Study of Restricted and Outdated Information*（arXiv, Dec 2026） | Coding Agent 在高达 **33%** 的运行中会主动读取过时制品并拉低通过率；文本级负向警示无法可靠阻止模型采信过时内容 | “留着旧注释并在旁边加警告”挡不住 Agent；过时陈述必须清理或升维为可执行约束 |
| *How Coding Agents Fail Their Users*（arXiv, May 2026，20,574 次真实会话）与 2026 工程实践讨论（Comment Hysteresis） | 41% 的真实会话需要开发者纠偏；多轮 Agent 调试易留下路径依赖的“注释滞后症”（记录当初如何绕路而非当前状态），持续污染后续会话上下文 | 多轮审计修 bug 后留下的 `Round-N BUG-NNN` 叙事外壳属于典型滞后痕迹 |
| `pstack` `08_why-no-comments`（Poteto `no-comments` / `comment-sicko`） | 把传统“注释 Why”按可控边界劈为两半：**外部世界怪癖**放行，**自家代码意外**判死并作为坏设计探针逼出重构或类型/Lint 升维 | 把写长解释注释变成“先问能不能重命名、改类型、加断言”的反射动作 |
| 上游 `vendor/dsh` `dsh-prose-standard`（`vendor/dsh/.agents/skills/dsh-prose-standard/SKILL.md`） | 不追求一味缩短字数，强调**保留完整契约命题**（行为、失败、所有权、时序、负向保证），删除控制流旁白、代码复述、评审历史与 CoT 推理流水账 | 明确区分“高密度契约注释”与“低质量叙事噪音”，防止误杀公开 API 与安全不变量 |

### 1.2 AI 时代 5 类真正有毒的“坏注释” vs 4 类不可误杀的“好注释”

**5 类坏注释（应清、应改写或应升维）**：
1. **失真 / 过时注释与注释掉的死代码（Comment Traps / CCI）**：直接毒化 Agent 推理，按毒害程度排第 1。
2. **考古疤痕 / 评审历史叙事（Comment Hysteresis）**：例如 `// Round-2 BUG-715:`、`// Preserve BUG-399's catch-up...`。它们把现态契约绑死在随时可能经 `pnpm backlog:gc` 出树的临时工单号上，且诱导后来的 Agent 以为必须去翻旧卡才能懂当前代码。
3. **替自家坏设计开脱的“供词”注释（Alibi / Confession）**：用 3–5 行散文解释一个命名晦涩、传 `null` 触发隐式副作用的自家函数，而不是重构函数签名或收紧类型。
4. **无牙护身符与“闭嘴胶布”（Unenforced Talismans & Silencing Directives）**：纯文字的 `// IMPORTANT: do not remove`（跳过不报错）以及压制真实正确性/安全报警的 `@ts-ignore` / `eslint-disable`。
5. **旁白解说与复述签名（Play-by-Play Narration & Echo JSDoc）**：复述下一行代码字面意思（如 `/** Read and parse a JSON file. */ readJson(...)`）或把实现步骤写成散文流水账。

**4 类黄金好注释（绝不可被教条误杀）**：
1. **外部不可控怪癖（Foreign Quirk）**：OS、上游 `vendor/dsh` / Cordis、SQLite、浏览器 DOM/CSP、UTF-16 代理对、CommonMark 规范等我们重塑不了的外部约束。
2. **负空间决策（Negative Knowledge）**：代码只能展示“现在做了什么”，无法自证“为什么故意不做看似更聪明的优化或捷径”（没有 1–2 行现场警示，勤快的 Fresh Agent 极易把它“优化”坏）。
3. **安全 / 并发 / 时序 / 算术不变量**：跨多行或跨文件的先后顺序要求、fail-closed 原因、锁所有权与污点边界（如“必须先过密级门禁再走子会话捷径”）。
4. **公开 API 与结构化机器豁免**：面向外部调用方的完整 JSDoc 契约（含失败模式与副作用），以及带过期日和审批人的结构化豁免（如本仓 `// fail-open-ok: <reason> | owner | approver | expires`）。

---

## 二、本仓源码注释与抑制指令全量实测（一手基线）

### 2.1 宏观分布

| 范围 | 文件数 | 总行数 | 注释行（占比） | 其中 JSDoc 行（占比） | 非 JSDoc 行内注（`//`） |
|---|---:|---:|---:|---:|---:|
| `packages/dsh-smart-assistant/src/`（TS/TSX） | 139 | 62,178 | 5,965（9.6%） | 4,661（7.5%） | 1,304（2.1%） |

细拆 1,304 行 `//` 行内注释与全仓抑制指令：
- **普通 lint / TS 抑制指令在 `src/` 中为 `0` 条**：`eslint-disable`、`oxlint-disable`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck` 全部为 0；`checks/gates/{unknown-casts,deprecated-suppressions,raw-fs-imports,fail-open-collapses}.baseline.json` 存量基线全部为 **0**（仅 `as-never-casts.baseline.json` 在测试/探针夹具中保留 53 个文件的历史基线，生产源码 0）。
- **结构化到期豁免 `fail-open-ok`**：`src/` 共 **36 处**（全部经 Gate 2 校验带 `reason | owner | approver | expires`，目前集中于只读 prompt snapshot / listing 辅助函数，过期即红）。
- **`checks/` 与 `tests/` 里的抑制扫描结果**：逐条核查全部 15 条命中后，**几乎全部是门禁/测试自身的正负例夹具字符串**（例如 `checks/test/lanes.ts:452` 正则规则、`tests/checks/test-runner.test.ts:94` 负例断言字符串），唯有 2 处真实 `@ts-expect-error` 是合法的编译期负向类型测试（`tests/core/safety-fs.spec.ts:74` 验证 branded path 拒绝混用工作区根与 home 根、`tests/checks/test-runner.test.ts:88`）——这恰恰是 `pstack` 最推崇的“把约束注释升维成负向编译断言”典范。

### 2.2 重点发现 1：639 行 `BUG-NNN` 注释的真实成分（打脸“全删直觉”）

全量扫描 `src/` 得到 **639 行**含 `BUG-NNN` 的注释（447 行 `//` 占行内注 **34.3%** + 192 行 `*` 在块注释/JSDoc 中），另在 `tests/` 注释中存在 **615 行** `BUG-NNN`（虽然 `it()` 标题里的 `BUG-` 已被 `asset-discipline` 棘轮清零）。

热点高度集中在安全与协调核心：
- `src/core/ifc/`（94 行，其中 `guard.ts` 独占 25 行）
- `src/core/roster/`（71 行）、`src/core/verify/`（52 行）、`src/core/knowledge/`（50 行）
- `src/host/routes/`（48 行）、`host-fs-gateway.ts`（22 行）、`ifc-hooks.ts`（22 行）、`growth-coordinator.ts`（20 行）、`routine-coordinator.ts`（20 行）、`brain-hooks.ts`（19 行）、`verify-tool.ts`（19 行）

**关键反转（逐条抽样 `guard.ts` 25 条 + `ifc-hooks.ts` 25 条 + 全仓 20 条分层抽样）**：
这 639 行里 **0 条是裸 `BUG-ID`**，且至少 **219 行明确带有强不变量情态词**（`never` / `must` / `refuse` / `fail-closed` / `BEFORE`）。抽样显示它们明显分化为 3 种成分：

| 成分类别 | 真实源码示例（`packages/dsh-smart-assistant/` 下） | 真实价值与处置判据 |
|---|---|---|
| **A. 披着 `BUG-NNN` 外壳的高价值负空间/时序/安全不变量**（抽样占大头） | `src/core/ifc/guard.ts:728`: `// BUG-673: a not-yet-existing write target must not switch off the positive allowlist`<br>`src/host/ifc-hooks.ts:140`: `// BUG-695: the Headless fail-closed gate must run before any exec.agent === undefined escape.`<br>`src/host/ifc-hooks.ts:1104`: `// BUG-747: the clearance gate must run BEFORE the direct-child shortcut`<br>`src/host/service.ts:704`: `// NEVER treat matter.originSessionId as a parentSession or single-matter taint leaks back to the Lobby` | **正文命题极有价值，绝不能删！** 真正多余/会腐化的只是 `BUG-NNN:` 与 `Round-2` 历史标签（卡片归档满 30 天后 `pnpm backlog:gc` 出树，旧号在热窗不可直查）。只应在触及该文件做实质修改时顺手剥掉历史编号、保留精炼现态不变量（必要时核实对应测试是否锁死该顺序），绝不做大水漫灌的纯删号 PR |
| **B. 外部平台/协议怪癖 + `BUG-NNN` 引文** | `src/core/ifc/guard.ts:145`: `// BUG-1023: ftps/sftp are non-special schemes. Rewriting them to https: changes the ...`<br>`src/core/brain/snapshot.ts:80`: `// BUG-978: never slice through the middle of a UTF-16 surrogate pair`<br>`patches/cabinet-core.patch.yml:360`: DSH 0.3.0 `action-cards` 默认开启绕过技能围栏（`BUG-667`） | **两派 100% 共识保留**。同样只需避免把原因依赖在外部 BUG 号上，确保单句注释本身自洽 |
| **C. 纯审查历史壳子 / 过时过程叙事** | `src/client/contract/cards.tsx:443,450,451,507`: 连续出现 `// Round-2 BUG-715:`、`// BUG-518 contract: ... (Round-2 BUG-715)`<br>`src/core/growth/lifecycle.ts:26`: `* kind !== 'knowledge' — the same drift that produced BUG-651/662.`<br>`src/core/roster/scaffold.ts:101`: `* Used by BUG-871 to refuse creating a second primary.` | **典型 Comment Hysteresis**（明确违背上游 `dsh-prose-standard` “不保留评审历史”）。`Round-N` 标号和“used by BUG-871”没有任何运行态契约信息，应在自然触碰时改写成自明契约或删除 |

### 2.3 重点发现 2：4,661 行 JSDoc 的双面性

全仓 `src/` 共有独立 JSDoc 块（统计显示约千余处，占源码 7.5% 行数），背后有 Gate 6 `exportJsdocProblems`（`checks/gates/resolution.ts:784`，继承自上游 `verify-export-jsdoc`）强制要求包对外公开导出与公开类成员带 JSDoc。抽样可见两极分化：
- **高信号契约型 JSDoc**：如 `src/core/types.ts:584` 标明持久化路径 `shared/dream/applies/<opId>.json`、`src/core/roster/scaffold.ts:50` 标明 `#RRGGBB` 默认值、`src/host/observability.ts:35` 说明环形缓冲服务于 `/cabinet-diagnostics`；
- **复述签名型低信号 JSDoc**：如 `src/core/safety/fs.ts:298` `/** Read and parse a JSON file. */ readJson<T>(...)`、`src/core/verify/memo-gate.ts:34` `/** One refused placeholder found in the text. */ export interface Placeholder`——仅复述标识符字面意思，未补充失败语义、返回变体或边界。

**关键约束**：不能为迎合 `no-comments` 去拆除 Gate 6 `exportJsdocProblems`（它是 DSH 发包生态契约）；真正要提升的是**契约信息密度**（没额外信息就写清失败/所有权/边界，而非复述函数名），并且只对新改代码施加要求，不为改写旧 JSDoc 制造全仓无意义 diff 噪音。

### 2.4 重点发现 3：高密度 `fail-open-ok` 豁免的长期健康度

`src/` 中 36 处 `fail-open-ok` 全部合法带过期日（如 `2027-06-30`），但需警惕“集中续期陷阱”：当某个只读 snapshot 读失败逻辑在 2027 年批量到期时，如果只靠批量延后 `expires`，就会演变成变相永久豁免。更深层的是检查能否把“只读容错读取（`readOptionalForDisplay`）”抽象为单一明确类型/语义 API，从 L1 消除重复的 `fail-open-ok` 站点（呼应 `pstack` 的架构升维原则）。

---

## 三、阶段性结论（供红蓝对抗攻击）

1. **本仓代码面并不存在“AI 废话注释泛滥”或“抑制胶布失控”问题**（`src/` 零 `eslint-disable`/`@ts-ignore`，非 JSDoc 行内注仅 2.1%）；真正突出的代码注释病灶是**多轮审计留下的 639 行 `BUG-NNN` / `Round-N` 历史滞后壳子**与**部分复述签名式 JSDoc**。
2. **严禁直接套用 `no-comments` 批量扫荡 `src/`**：因为 639 行 `BUG-NNN` 注释里包裹着全仓最核心的安全/Lite-IFC/并发负空间不变量，盲删将制造严重回归与冷启动失明。
3. **严禁新增“禁 `BUG-NNN` 注释”的第 18 道正则门禁**：既违背 `docs/policy.md` §二.5，也无法分辨哪条是必须保留的负空间契约；唯一合适的是**增量 diff 级语义审查**（见材料 2 与材料 4 的验证评估）。
