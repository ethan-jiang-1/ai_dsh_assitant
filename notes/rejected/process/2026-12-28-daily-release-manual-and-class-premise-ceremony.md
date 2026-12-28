# Agent Note: 日常跟踪安装手册（Gate 11d）、全量 `src/host/` 刷 eval pin 与强制 `Class-Premise:` 样板 trailer

Status: rejected — 三者把普通开发提交放大成 `chore(dist)` / `chore(eval)` 与样板填表仪式，未提升运行态质量；高价值护栏（发布时新鲜度与溯源、精确模型可见面 eval 监控、高危 `Adversarial-Review:` 与棘轮基线单调校验、BUG 关单熔断）全部保留

## Problem

在治理演进过程中，仓库曾把三项表面严谨但高频误伤日常提交的检查绑进了默认开发环：

1. 将 `pnpm export-dist` 按需生成的中文安装手册纳入 git 跟踪，并由日常 Gate 11d 强制校验 `packages/dsh-smart-assistant/` 自该手册提交起零改动，否则阻断 `pnpm verify`；
2. 将 `checks/eval/lib/config-audit.ts` 的 `EVAL_PROMPT_WATCH_PATHS` 笼统设为整棵 `packages/dsh-smart-assistant/src/host/` 与 `src/core/roster/`，导致改动任意纯 HTTP CRUD 或状态投影文件（如 `routes/state-and-seat.ts`）也会让 `pins.prompt_sha` 失鲜，催生未重跑真模型的 `chore(eval)` 刷 pin 提交；
3. 在 `tools/maintenance/commit-evidence.ts` 对全部高危面与门禁自扫描改动强制要求 `Class-Premise: M<n> — ...` 提交尾注。

实际运行显示，这三项叠在一起造成明显的「1 改 3」提交放大与治理仪式税，把工程师注意力从真正可证伪的缺陷与架构边界上引开。

## Proposal

（被否决的做法原样保留。）

1. 继续将生成产物中文安装手册入库并由日常 `pnpm verify` Gate 11d 阻断一切未同步重跑 `pnpm export-dist` 的开发提交；
2. 继续用整棵 `src/host/` 与 `src/core/roster/` 作为 `EVAL_PROMPT_WATCH_PATHS`，并在不重跑真模型 `--mode live` 时顺手刷新 `pins.prompt_sha`；
3. 在 12 类错误全部长期高于熔断阈值 3 的状态下，继续对每一次高危面或门禁脚本改动强制填写 `Class-Premise:` 样板尾注（并为此长期维护 `isPureEvalPinRefresh` 特例分支）。

## 否决理由与一手实证证据

1. **日常跟踪生成物与 Gate 11d 制造高频无收益同步提交**：同目录下的 tarball、校验和、`bootstrap.mjs` 与 `.build.json` 新鲜度侧车早已全部 gitignored，唯独安装手册入库，使其成为全仓高频翻新的纯生成物；而发布时的真实字节新鲜度本就由 `checks/release/dist-freshness.ts` 独立把关。将 `releaseManualProvenanceProblems` 移入 `checks/release/dist-freshness.ts`、忽略安装手册并仅保留静态 `_dist/README.md`，既守住仓根目录闭集（Gate 11c）与发布期溯源能力，又彻底切断日常开发与 `chore(dist)` 的耦合。
2. **笼统盯住整棵 `src/host/` 制造假失鲜与假刷新**：逐文件审计 `src/host/` 与 `src/core/roster/` 后确认，全部 CRUD/投影路由与多份非 prompt 文件均不向模型注入任何系统提示、工具描述或消息；笼统监控反而诱导维护者在不跑真模型的情况下橡皮图章刷 `prompt_sha`，破坏评测证据诚实性。收窄至真实模型可见集合并规定仅在真实 `--mode live` 后刷新 `prompt_sha`，才符合 eval 证据边界。
3. **`Class-Premise:` 沦为样板税，而真正的防线并不靠它**：由于全仓 12 类历史错误均已超过阈值 3，`Class-Premise:` 实际退化成每次提交必抄的一行声明，无法替代真正的 L1 重构判断；真正有效的机械防线已由 `pnpm backlog:close-bug` 关单熔断、高危面 `Adversarial-Review:`（实证在近期提交中拦下真实 P1/P2 缺陷）、`Contract:`、`Card:` 以及独立于尾注的全区间棘轮基线单调校验承担（参见 [`docs/testing.md`](../../../docs/testing.md) 与 [错误类别注册表](../../implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)）。

## Alternatives considered

- **维持现状并靠人工自律忍受 `chore(dist)` / `chore(eval)` / 样板尾注**：未解决 1 改 3 放大器，反而继续鼓励橡皮图章刷 pin 与敷衍填表，被否决。
- **彻底删除 `releaseManualProvenanceProblems` 与所有 `commit-evidence` 检查**：会同时丢掉发布期安装手册溯源、高危面 `Adversarial-Review:`、跨测 `Contract:`、多文件 `Card:` 与全区间棘轮单调校验，防线过软，被否决。
- **采纳方案（分层归位）**：将安装手册溯源迁至 `checks/release/dist-freshness.ts` 并忽略生成产物（保留 `_dist/README.md`）；将 `EVAL_PROMPT_WATCH_PATHS` 精确收窄至审计过的模型可见文件；退役 `Class-Premise:` 及其 `isPureEvalPinRefresh` 特例，同时将 `memory-llm-seams.ts` 纳入 `Adversarial-Review:` 守卫范围，并在 [`docs/policy.md`](../../../docs/policy.md) 同步更新 Gate 11 说明。

## 重启条件

1. 若实际发布交付中出现安装手册与 tarball 脱节的真实事故，则在发布导出入口（`pnpm export-dist` / 发布校验命令）内自动调用 `releaseManualProvenanceProblems` 阻断导出，而不是重新把它放回日常 `pnpm verify`。
2. 若出现未列入 `EVAL_PROMPT_WATCH_PATHS` 的宿主或名册文件实际修改了模型可见提示词、工具描述或消息而未被失鲜检出，则将该具体文件补入精确列表（不退回笼统目录监控）。
3. 若统计显示退役 `Class-Premise:` 后同类高危局部补丁出现可量化回潮且 `backlog:close-bug` 熔断未能拦住，再评估基于实际代码结构变化的阻断手段（不恢复样板文本尾注）。

## Consequences

- **收益**：消除日常开发提交因生成手册、非 prompt 宿主路由和空转尾注触发的无意义同步仪式；eval 失鲜信号更可信，发布期溯源逻辑与高价值 `commit-evidence` 守卫全部留存。
- **代价**：新增向模型注入 prompt/tool/message 的宿主或名册文件时，需同步登记进 `EVAL_PROMPT_WATCH_PATHS`；开发态默认忽略安装手册，仅在按需执行 `pnpm export-dist` 时生成。
