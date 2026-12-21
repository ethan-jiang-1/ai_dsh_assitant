# Agent Note: 提交时质量前移：构造性防错、域内不变量套件与分级对抗复核

Status: implemented

## Problem

四轮对抗审计共登记 177 张缺陷卡（`BUG-671` 至 `BUG-847`），其中 174 张来自合同定向探索与读码审计，既有门禁仅拦住 2 张。剔除标题自引用后，第四轮 74 张卡里有 27 张引用前三轮的近期邻格或回潮（另有 5 张在发现段引用同批邻卡），27 张仅引用更早的建功能卡，20 张无更早引用；严重级则从首轮的 18 P0 / 25 P1 / 0 P2 收敛到第四轮的 2 P0 / 16 P1 / 56 P2。

复盘暴露的核心缺口不在测试数量（当时已有 183 个测试文件 / 1197 条用例 / 17 道门禁），而在两处结构性失配：

1. **实现结构批量生产同类缺陷**：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 通过正向拼字符串变体正则匹配正文，单个 233 行文件反复滋生空格、精度、舍入与括号负数漏洞；能力变更检测与例行日程比对依赖手抄字段列表而无编译期穷尽约束；客户端侧栏、看板与停靠栏各自过滤派单状态且存在 `fromSessionId` 遗漏与终态渲染偏差；多轮修复中形成的 35–38 bug 大提交与按轮次命名的补丁测试文件削弱了模块契约可读性与审查精度。
2. **自证测试难以捕获规格错误与同上下文盲区**：同上下文作者编写的断言容易把错实现写成期望，全量套件也存在因过紧 `streamIdleTimeoutMs` 触发的 429 负载超时抖动，而纯文档门禁在 `docs/policy.md` 中已明确冻结词法扩容。

## Decision

本仓放弃追加六套重型质量工具，改为固化三道直接作用在写代码与提交时刻的轻量防线，并以四个热点重构作为现行样板：

1. **四条构造性防错纪律（写代码前）**：高危面遵循单一事实源（SSOT）、编译期穷尽检查（`Record<keyof T, ...>` 与 `never` 分支）、fail-closed 与单遍解析归一化比对、以及不变量优先于叠加 `if` 特判。对应落地四个样板：
   - `packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 采用单遍 `extractDocumentNumbers` 与 `numbersMatchWithinTolerance` 解析归一化比对，拒绝 ISO 日期/时间戳、多点版本号、非法千分位、间隔科学计数法、大写 `K`/`M`/`B` 后缀与复合中文量词，同时保持区间连字符（如 `$100-$500`）隔离与括号负数（含 `(500e3)`）语义；
   - `packages/dsh-smart-assistant/src/core/roster/capabilities.ts` 导出编译期穷尽的 `EFFECTIVE_CAPABILITY_ROTATION_POLICY` 与 `effectiveCapabilityRotationSignature`（使用码位序键排序），由 `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts` 直接调用；
   - `packages/dsh-smart-assistant/src/core/roster/routines.ts` 持有 `sameTimeZone` 与编译期穷尽的 `routineScheduleMatchesSpec`（`weekdays` 去重归一化），由 `packages/dsh-smart-assistant/src/host/routine-coordinator.ts` 直接调用；
   - `packages/dsh-smart-assistant/src/client/contract/api.ts` 导出 `isDispatchActive`、`activeDispatchesForMatter` 与 `getMatterDispatchAttention`，统一驱动 `packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx`、`packages/dsh-smart-assistant/src/client/board/action-board.tsx` 与 `packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx`（告警优先于进行中，非专事与专事分支均过滤终态派单）。
2. **永久域内不变量套件直进 `spec` 车道**：停止新增按轮次命名的补丁测试文件，改为常驻域内不变量与差分对拍测试，随 `pnpm test:spec` 秒级拦截：
   - `tests/core/verify-invariants.spec.ts`：基于零依赖 `tests/core/helpers/seeded-prng.ts` 执行 200 次确定性 `Mulberry32` 随机表示不变性测试，并做 `checkCitations` 与 `readCitedSource` 双路差分对拍；
   - `tests/core/knowledge-and-policy-invariants.spec.ts`：100 棵随机嵌套知识树验证密级地板、排除集覆盖与跨席挂载隔离，`resolveKnowledgeIngestTarget` 与 `discoverKnowledgeDirectory` 差分对拍，`evaluateToolPolicy` 与 `TOOL_CATALOG` 档位上限对拍，持久化往返/损坏 fail-closed/上限保留校验，以及穷尽签名契约；
   - `tests/client/matter-attention-parity.spec.ts`：单源派单状态矩阵同步核验 `getMatterDispatchAttention`、`classifyMatterForBoard`、`createSeatLeading` 与 `createAmbientDock`（含 `fromSessionId` 响应式跃迁与 `waiting` 优先于 `unread`）。
3. **分级触发的提交前 fresh-context 对抗复核与止血纪律**：新增 `.agents/skills/commit-adversarial-review/SKILL.md` 并在 `docs/testing.md` 与 `.agents/skills/pre-push-evidence/SKILL.md` 中确立入口。仅对高危运行时/安全/状态面或 P0/P1 修复触发独立只读 subagent，只提供 `git diff`、合同与调用方，执行 4 枪证伪（正常路径回归 / 同源漏改表面 / 边界与嵌套反例 / fault-enforcing 断言审计）。同时执行小提交与「同类二犯必重构」纪律，并将 `tests/host/real-loop-replay-and-chaos.spec.ts` 的 `MockLlmServer` `streamIdleTimeoutMs` 放宽至 `1000` 消除 429 负载超时抖动。

顺带修复 `probes/cdp/geometry-invariants.ts` 中 `findZhLeakTokens` 的既有限定缺陷：上游只读 `vendor/dsh/packages/client/ui-primitives/src/client/CodeToolbar.tsx` 会在 `.md` `DiffBlock` 上独占一行渲染小写语法标签 `markdown`，现行正则仅放行该独占行标签，继续拦截正文中任意 `markdown` 与全部大写 `Markdown`。

## Alternatives considered

- **自研 diff 变异探针（`probe:mutation`）**：否决。变异测试擅长暴露弱断言与漏测分支，但无法识别实现与测试共同固化错误规格的 fault-enforcing 测试，且自研变异算子容易产生高噪声等价变异体。重启条件：存在可零重依赖接入、实测误报率低且能显著减少真实漏网弱断言的成熟工具。
- **手工维护 `contract-clauses.yaml` 映射表**：否决。当前 `docs/contracts/` 合计仅 212 行，再抄一份 clause 到测试 ID 的 YAML 表会制造易漂移的第二事实源，且违背 `docs/policy.md` 冻结纯文档元门禁的立场。重启条件：合同篇幅膨胀到无法直接通读审阅且需要机器生成外部合规追踪报告。
- **自动翻转门禁源码的「门禁变异引擎」**：否决。本仓已具备在一次性克隆中注入真实缺陷的 `tools/maintenance/probe-gates.ts`（`pnpm probe:gates`）与 `tests/checks/` 负控单测，二阶翻转引擎属于重复投入。重启条件：`pnpm probe:gates` 无法覆盖新类别的结构性门禁失效。
- **新增 `pnpm backlog:stats` 统计脚本与月度测试资产审计仪式**：否决。邻格率等指标可由简短脚本按需复算，不值得长期维护额外 CLI。重启条件：常规研发周期中需要自动化跨仓或周度质量看板。
- **继续以「单轮抓出 20+ 个 bug」为成功标准的审计 KPI**：否决。该指标会诱导审计向低价值 P2 长尾倾斜，弱化提交时刻的第一道防线。重启条件：仅在大型新子系统上线前或季度专项评估时开展定向探索。

## Consequences

- **获得**：数字核验、能力变更签名、日程比对与客户端派单关注度四处热点均消除了结构性漂移源；新增的 3 套域内不变量测试常驻 `spec` 车道，在提交时刻即可拦截跨实现分叉与边界回归；本次落地过程中真实执行的独立 4 枪对抗复核当场抓出并闭环了 6 项问题（2 个 P1：`$100-$500` 区间负号回归与 `As of 2026-12-03.` 日期泄漏；4 个 P2：`(500e3)` 括号科学计数法符号翻转、固化时间戳泄漏的测试断言、`ambient-dock` 非专事分支漏滤终态派单、以及码位序排序与 `weekdays` 去重）。
- **代价与约束**：触及高危面的提交增加一次独立只读 subagent 复核开销（数十秒到约 2 分钟）；`verification-trust.ts`、`capabilities.ts`、`routines.ts` 与客户端派单关注度变更后须同步维护对应永久不变量测试；`tests/core/verify-invariants.spec.ts` 等常驻套件增加了少量确定性随机计算耗时（约 1.5 秒）。

## Testing

- 永久域内不变量与负控：`tests/core/verify-invariants.spec.ts`（禁用 `SI_FINANCE_SUFFIX_RE` 见红，复核补齐 `$100-$500` / `As of 2026-12-03.` / `2026-12-03T01:00:00Z` / `(500e3)` 先红后绿）、`tests/core/knowledge-and-policy-invariants.spec.ts`（`maxTokens` 改 `rotationBound: false` 与 `weekdays: [1, 1, 3]` 去重均先红后绿）、`tests/client/matter-attention-parity.spec.ts`（终态 `done`/`error` 在专事与主厅 `ambient-dock` 均先红后绿）与 `tests/checks/round3-r6-zh-leak-tokens.test.ts`（独占行 `markdown` 先红后绿）。
- 真实浏览器与全量地板：`pnpm check`（5 套 tsconfig、lint 零告警、dup 零克隆、186 个测试文件 / 1210 条用例全绿、verify 17/17 门禁全绿）、`pnpm cdp:journeys` 12/12 全绿与 `pnpm walk:dirty` 全绿（含 `390x844` 移动端记忆面板与深色英文走查）。
