---
status: 已结
opened: 2026-12-09
---

# 收口：门禁弱化的三条免费通道——探针/门集合地板、`no-deprecated` 棘轮与 Lint 配置指纹

> 立卡：2026-12-09 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — 三片全部先红后绿实测（删探针 / 退役门 15 / 新增弃用抑制 / 改 Lint 规则 / 删 staged `extends` 五处都见过红），`pnpm check` 全绿，`pnpm probe:gates` 23/23
> 结论：三处「门禁变弱免费」通道封死——保护地板（门/探针集合闭集）、`no-deprecated` 抑制指纹棘轮（折进门禁 2）、Lint 规则集指纹；未新增门号、未新开 note，决定就地写进 Anti-drift note。附带否决「测试层拆链」（A/B 证伪）。
> 来源：人类维护者 2026-12-09 要求复核「上游 FAQ 32 的门禁/抑制/绕过经济学能借多少、本仓资产如何、效率对不对」，并在结论后明确「需要显性化到 issue，然后按这个 REPO 的流程来推进」。
> 调研：[261209-gate-asset-audit.md](../research/261209-gate-asset-audit/261209-gate-asset-audit.md)（十条主张逐条对照、抑制账本实测、负控三层、成本三张账、四个缺口与最便宜修法）· [题名页](../research/261209-gate-asset-audit/README.md)。

**问题与期望结果：** 本仓的门禁资产已经过了「有没有」的阶段，但**变弱是免费的**：删一条负控探针、整门退役、把 `.oxlintrc.json` 某条规则改成 `off`、把一条新的 `no-deprecated` 抑制抄进源码——这四种动作今天都不会让任何东西变红。期望：**门禁与其负控的存在本身需要显式删除**（改基线 = 在 diff 里显形），而不是悄悄消失；同时顺手把上游「存量可留、新增禁止」的行为契约变成机械事实。
**当前情况：** 已结。四片全量落地并验收（证据见 `## 切片台账`），2026-12-09 与调研题同变更归档；`pnpm check` 613/613 + 17/17、`probe:gates` 23/23。
**未决问题：** 无产品层未决项。唯一可再拍的是「测试层拆链」（`gate-sampling.test.ts` 占套件 99% 墙钟）要不要并进本卡——本卡按「不做」处理，理由与设计见 `## 仍未取`。
**下一步：** 无。卡片与调研题均已归档；同类需求重启前先读 [`notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) 的重启条件与 [`anti-drift-guardrails`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 的 Decision 表（复发 = 引用本卡开新卡，不重开已结卡）。

## 外部结果三要素

- **触发**：任何人（含 Agent）在后续提交里删一条 `probes`、删一道门、把 Lint 规则调 `off`、或新增一处 `no-deprecated` 抑制。
- **维护者得到**：`pnpm test:checks` 或 `pnpm verify` 当场红，并**点名**被删/被加的探针 id、门号、规则名或抑制位置；要放行就必须在同一次改动里显式修改基线文件，diff 里一眼可见。
- **完成条件**：`## 验收标准` A1–A10 全部满足；`pnpm check` 全绿；`pnpm probe:gates` 仍 23/23；`vendor/dsh` 零改动；Anti-drift note 就地更新并由 `docs/policy.md` 入链。

## 已知与未决

- **现状证据（已证，2026-12-09 实测）**：
  - 负控测试只断言「表内每条探针符合声明」+ `contains('符合预期')`，**无条数下限**（`tests/checks/gate-sampling.test.ts`）——删任意一条探针全套仍绿。
  - `wiring` 元门禁只核「`verify-checks.ts` 导出的核必被 `run.ts` 调用」这一个方向；连核带导出带 check 带文档行一起删，`wiring` 无从发现。
  - `.oxlintrc.json` 无任何指纹或规则集断言（`git grep oxlintrc -- checks tests` 只命中 hook 安装测试）。当前「规格加严」是 `--deny-warnings` 的副产品，`off`/删规则/加 `ignorePatterns`/收窄 `overrides.files` 全部零信号。
  - 15 条 `oxlint-disable-next-line typescript/no-deprecated` 的 `-- 理由` **逐字相同**（`existing reader deferred per 2026-09-09 DSH policy`），而上游同一批符号的 JSDoc 写着 `@deprecated Existing logic may remain unmigrated for now, but new calls are prohibited.`——我们只抄了前半句，后半句没有任何机械手段。
- **历史 ADR 与否决边界核对**：已按三步找法读 `docs/` 合同直链的 [`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（**该 note 已拥有「把漂移根因固化为机械门禁」这个决定**，本卡全部三项均为其 Decision 表的自然延伸，故 `去向：implemented` = 就地更新，不新建 note）、[`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)（否决的是散文数字正则门禁 / PR 存在性门禁 / 配额归档 / 逐文档词数硬门禁，**本卡三项都不碰这四条**）与 [`_backlog/triggers.md`](../../triggers.md)（仅「文档词数预算」一行，重启条件是「同一类腐化再出现」，未触发）。
- **与 `docs/policy.md` §二.5 的关系**：该条要求「新增机械门禁必须直接消灭可复现的产品级缺陷类并配负例红测，不再扩建脱离运行时行为的纯文档/台账元门禁」。本卡三项全部落在既有门禁与测试资产内（**不新增第 17 条门、不新增纯文档门**），符合该条。

## 方案与取舍

三项都遵守既有先例「**折进既有门禁 / 测试资产，不另立脚本、不增门号**」。

**S1 · 保护地板（G1）** — 新增 `tests/checks/protection-floor.test.ts` + 两份基线：

1. `checks/verify/gates.baseline.json`：`{ "gates": [1..16], "meta": ["wiring"], "total": 17 }`。测试从 `checks/verify/run.ts` 抽取 `check('gate NN: …')` 的编号集合，与基线逐项比对；**解析结果为空或少于基线即 fail-closed**（P1 空语料律）。
2. `tools/maintenance/gate-probes.baseline.json`：23 条探针 id 的闭集。测试从 `probe-gates.ts` 抽取 `id: '…'` 集合比对，同样 fail-closed。
3. 判据是**集合相等**，不是数量相等：删一条探针 / 加一条探针都必须同改动改基线；新增探针要显式登记（这正是我们要的「显式一拍」）。
4. **为什么用源文本解析而不是 import**：`run.ts` 与 `probe-gates.ts` 都是直接执行型入口（顶层 `process.exit`），import 会执行；拆表重构会动到本卡要保护的最强资产。解析失败即红，格式漂移同样显形，代价可接受。
5. **不做**：不把基线做成「只增不减」的棘轮——退役是允许的，只是必须显式。

**S2 · `no-deprecated` 抑制棘轮（G3）** — 折进门禁 2：

1. `checks/gates/architecture-boundary.ts` 新增 `deprecatedSuppressionProblems({ sources })`：对每个 `oxlint-disable-next-line <rule>` 且 rule 为 `typescript/no-deprecated` 的位置，取**紧邻的下一条非空非注释代码行**，空白归一化后算 SHA-256（`as unknown` 棘轮同款思路），按 `file → { hash: count }` 与 `checks/gates/deprecated-suppressions.baseline.json` 比对。
2. 未登记指纹 → 红并点名 `文件:行号` + 被抑制的代码行；基线有条目但磁盘已无 → 红并要求删除该条目（强制只减不增）。
3. `checks/verify/verify-checks.ts` 导出该核 + `checks/verify/run.ts` 在门 2 调用（`wiring` 元门禁会要求真实接线）。
4. **为什么指纹而不是行号/计数**：行号会被格式化与挪行打散；全仓总数会被「删两条、加两条」抵消——正是 FAQ 02 第五条账本规则要防的。代价是被抑制行本身改写（极少，都是稳定 DSH API 调用）需同步基线，接受。
5. **不做**：不禁用 `no-deprecated` 抑制本身（15 处是上游明许的存量），也不把理由字符串纳入指纹（理由文字可改，位置才是事实）。

**S3 · Lint 配置指纹（G2）** — 新增 `tests/checks/lint-config-fingerprint.test.ts`：

1. 读 `.oxlintrc.json`：递归规范化（键排序、严重度归一化 `off|warn|error` → `0|1|2`、数组形规则保留选项体）+ 纳入 `options` / `categories` / `plugins` / `ignorePatterns` / `env`，SHA-256 后与测试内常量比对。
2. 同时断言 `.oxlintrc.staged.json` 的 `extends` 仍指向 `./.oxlintrc.json`（本地快检不得换家）。
3. **为什么值得交这笔税**：这是 FAQ 03 里 DSH 唯一真正焊死的地方；本仓规则集体量小，一次覆盖。痛点是「以后调一条规则要同时改常量」——这正是准入成本，接受。
4. **不做**：不加 `.jscpd.json` / `tsconfig` 指纹（前者 0 clone 且无授权压力，后者已有门 6 双向解析校验），避免把「配置指纹」扩成一套新面。

**切片边界**：三项互不依赖，但 S2 动门 2（要跑 `probe:gates` 确认门 2 探针仍 CATCH），S1 动测试基线（要跑 `test:checks`），S3 纯新增 spec。S4 只做文档与 note 收口，不改行为。

## 验收标准

| # | 行为 | 类 | 输入 / 状态 | 通过信号 | 反例 / 互补态 | 证据 owner |
|---|---|---|---|---|---|---|
| A1 | 删探针即红 | 确定性 | 从 `probe-gates.ts` 删掉一条探针 | `test:checks` 红，点名缺失的探针 id | 补齐回基线 → 绿 | `tests/checks/protection-floor.test.ts` |
| A2 | 加探针也要显式 | 确定性 | 新增一条探针但未登记基线 | 红，点名未登记 id | 同改动登记基线 → 绿 | 同上 |
| A3 | 整门退役即红 | 确定性 | 从 `run.ts` 删掉门 15 的 `check(...)` | 红，点名缺失门号 | 同改动改基线 → 绿（退役显式化） | 同上 |
| A4 | 解析漂移 fail-closed | 确定性 | 把 `check('gate …')` 改名成 `check('门 …')` | 红且报「registry unreadable / 抽取到 0 道门」 | — | 同上 |
| A5 | 新增 `no-deprecated` 抑制即红 | 确定性 | 在任一 `packages/*/src/**/*.ts` 新增一处带抑制的弃用调用 | 门 2 红，点名 `文件:行号` 与被抑制代码行 | 移除抑制改走非弃用 API → 绿 | `tests/checks/v2-gates.test.ts` + `pnpm probe:gates` gate 2 |
| A6 | 删除抑制留陈旧条目即红 | 确定性 | 删掉一处旧抑制但不动基线 | 红，要求删除对应基线条目 | 同改动删条目 → 绿 | 同上 |
| A7 | 挪行/改缩进不误报 | 确定性 | 在抑制行上方插入空行与注释 | 绿（指纹与行号脱钩） | — | 同上 |
| A8 | Lint 规则调 `off` 即红 | 确定性 | 把任意 `error` 规则改 `off` | 红并点名规则与 profile | 同改动改指纹常量 → 绿 | `tests/checks/lint-config-fingerprint.test.ts` |
| A9 | staged 配置换家即红 | 确定性 | 删掉 `.oxlintrc.staged.json` 的 `extends` | 红 | — | 同上 |
| A10 | 全量地板不回归 | 编排 | — | `pnpm verify` 仍 17 checks 全绿、门号不增；`pnpm probe:gates` 23/23；`pnpm check` 全绿 | 任一门变红 → 回退该片 | 全量命令输出 |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 保护地板** | [`gates.baseline.json`](../../../checks/verify/gates.baseline.json)、[`gate-probes.baseline.json`](../../../tools/maintenance/gate-probes.baseline.json)、[`protection-floor.test.ts`](../../../tests/checks/protection-floor.test.ts) | 已验收 | 6/6 绿。反向实测：把探针 `gate-09-探针回落日用-dsh` 改名 → 红并点名「缺失 + 未登记」两侧；把门 15 的 `check(...)` 改名 → 红点名 `15`；恢复后全绿。覆盖 A1–A4 |
| **S2 · 弃用抑制棘轮** | [`architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts) 新核 + 共享基线校验、[`deprecated-suppressions.baseline.json`](../../../checks/gates/deprecated-suppressions.baseline.json)（15 处 / 7 文件）、`verify-checks.ts` + `run.ts` 接线、[`v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts) 六类负例、[`policy.md`](../../../docs/policy.md) 门 2 行 | 已验收 | 反向实测：新建 `__probe-deprecated.ts` 注入新抑制 → 门 2 红并点名 `:2: new suppressed deprecated call`，删除后 `verify: 1 checks passed`。负例覆盖新增 / 重复计数 / 迁移留陈旧条目 / 挪行与插入注释不误报 / 他规则不越界 / 非法基线。`pnpm probe:gates` 23/23（门 2 探针仍 CATCH）。覆盖 A5–A7 |
| **S3 · Lint 配置指纹** | [`lint-config-fingerprint.test.ts`](../../../tests/checks/lint-config-fingerprint.test.ts)（指纹 `66fa44cc…` + 两条 options + staged `extends`） | 已验收 | 3/3 绿。反向实测：`no-var` 从 `error` 改 `off` → 指纹红；删 `.oxlintrc.staged.json` 的 `extends` → 红；恢复后绿（配置零残留，`git status` 干净）。覆盖 A8–A9 |
| **S4 · 收口** | 就地更新 [`anti-drift-guardrails` note](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（Decision 三行 + Consequences + Testing）、[`policy.md`](../../../docs/policy.md) 门 2 行、研究题页 `> 产出的卡`、本卡审查记录 | 已验收 | A10：`pnpm check` 全绿（`dup` 首轮抓到新代码克隆 7 行 → 抽共享基线校验后 0 clones）；`pnpm verify` 17/17；`pnpm probe:gates` 23/23；`pnpm typecheck` 干净。附带证据：新测试自身写下的 `as unknown` 被既有棘轮当场抓红（门 2），已改写——棘轮互相咬合成立 |

## 风险

- **基线成为新的「自证循环」**：基线若由被测脚本自动生成，删一条探针就自动删一条基线，等于没装。因此基线**手写维护**，且改动必须出现在 PR diff 里由人过目；测试只读不写。
- **源文本解析的脆性**：`check('gate NN:` 与 `id: '` 两种写法是抽取锚点；格式一改先红再改解析器，属预期（fail-closed）。若后续觉得抖，可升级为把探针表/门注册表提成纯数据模块（届时本测试改 import，基线不变）。
- **S3 的税让「调规则」变重**：预期内。若某轮确实需要频繁调参，可在 same-PR 显式改常量并在说明里写原因，不为此加旁路。
- **门 2 变重**：新增一次全仓 AST/文本扫（15 处量级，毫秒级），不改变门 2 的 `slow` 属性（门 2 本就不是 slow）。

## 仍未取

- **已销项**：2026-12-09 维护者明确「继续推进落地」→ 不再等过目，按流程收口；三项机制一并在同次改动归档。
- **测试层拆链——测量后否决**（[负知识](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)）：A/B 对照证明抽掉该文件后套件反而 30.6s，收益落在负载噪声内；重启条件写在 note 里。留档的原始判据（已被该 A/B 推翻）：当时据一次**冷缓存首跑**认为 `gate-sampling.test.ts` 吃掉套件 58.2s 里的 57.6s、且 CI 另有一条 `pnpm probe:gates` 步骤跑同一份证据，故准备把它移出默认车道或对该文件关并行。

## 关闭条件

A1–A10 全部满足、`## 切片台账` 全行 `已验收`、审查已记（agent 语义自审：门禁与验收合同/跨面 → 必审）、Anti-drift note 就地更新且 `docs/policy.md` 已入链、研究题页 `> 产出的卡` 已指本卡后，翻 `可关闭：是` 并同变更 `git mv` 归档；研究题在最后一个活消费者离开时随迁归档。
