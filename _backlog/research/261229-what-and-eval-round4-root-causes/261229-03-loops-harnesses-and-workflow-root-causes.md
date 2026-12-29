---
topic: 反馈环、测试底座与编码工作流根因——52 秒假快道、三套漂移假桩与 46.4K 行元系统失血
intent: 剖析为何既有测试与 17 道门禁未能在写码当下拦住产品缺陷，并按 06-what-and-eval-not-how 与 FAQ 13 重塑秒级背压与事前 What 协议
---

# 03 · 反馈环、测试底座与工作流根因

> 对应思想：`mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how/what-to-evaluate.md`（2 秒必红反馈环、公开 Seam 行为测试、fresh-context 双轴隔离审查）与 `_faq_on_digest/13_source-file-length-in-ai-coding/agent-first-best-practices.md`（亚 5 秒本地背压）。

`M1`（26/108，24.1%，#3）与 `M12`（18/108，16.7%，#5）在 12-23 棘轮后占比双双翻倍，背后是**测试反馈太慢、替身漂移失真、元系统自噬、下笔前缺 What 与 Seam 锁定**四股力量叠加。

## 病灶 1 · 紧反馈环断裂：`pnpm tdd` 名为 `<2s`，实测 6s / 52s / >40s

2026-12-29 本机实测单文件运行：

| 层级 | 测试文件 | 实际配置 | 实测墙钟 | 瓶颈拆解 |
|---|---|---|---|---|
| **core** | `tests/core/citations-heading.spec.ts` | `core-fast` | **6.17s** | vitest 报告 `2.84s`（`transform 1.23s` / `import 1.79s` / **测试本体仅 `44ms`**）+ 外壳启动 `~3.3s` |
| **host** | `tests/host/serial-queue-and-cas.spec.ts` | `full`（`vitest.config.ts`） | **52.65s** | `transform 36.96s` + `import 42.19s` + 测试本体 `8.30s`——每次现场重编全量 `vendor/dsh/*/src/` |
| **client** | `tests/client/dream-tab.spec.ts` | `full`（`vitest.config.ts`） | **>40s（本轮实测超 40s 未完并中止）** | `checks/test/tdd.ts` 的 `CORE_DISALLOWED_RE` 把含 `tests/client/` 与 `@vitest-environment` 的全部用例踢回重型 `full` 配置 |

### 为何这是缺陷放大器

- 在 `52s` 反馈环下，coding agent 无法执行 `what-to-evaluate.md` 的「先建 2 秒必红信号 → 最小改动 → 立刻变绿」，本能会退化为**一次性凭脑补改 6 个文件，最后跑一遍慢套件赌运气**。
- 根因在 [`vitest.config.ts`](../../../vitest.config.ts) 无差别把所有 `@deepseek-ai/*` 别名指向 `vendor/dsh/*/src/` 现场编译，而 [`checks/test/tdd.ts`](../../../checks/test/tdd.ts) 只有 `core-fast` 与 `full` 两档（零 `client-fast`、零 `host-fast`）。

### 解法（零碰 `vendor/dsh/`、不拆 `pnpm test` 车道）

- 守住 [`notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) 边界：不拆 `pnpm test` 主车道，仅扩展 `pnpm tdd` 开发快道路由：
  1. `client-fast`（零 `@deepseek-ai/*` 依赖的 `tests/client/**` 独立轻配置 + happy-dom）→ 目标 `<4s`；
  2. `host-fast`（复用 `bash tools/dev/prepare.sh` 已产出的 `vendor/dsh/packages/*/lib/` 而非重编源码，仅在产物缺失或显式 `--from-source` 时回退 `full`）→ 目标 `<6s`（较 52.65s 提速 ~9×）；
  3. 保留 `core-fast` 并核查冷启动开销，压回 `~2–3s`。
- 注意：`host-fast` 仅用于本地红绿开发快道，全量 `pnpm test` / `pnpm check` 仍跑现行 `vitest.config.ts` 保持源码等价与防假绿。

## 病灶 2 · 三套测试替身失真与漂移（直击 M12=18 与 M2/M5）

### 一手证据

1. **`tests/host/*.spec.ts` 共 68 份 spec**：
   - **50/68** 导入 stub 了 `sessionController` / `sessionQuery` 的 `createRealCabinetHarness`；
   - 仅 **1/68**（[`tests/host/cabinet-real-controller-seams.spec.ts`](../../../tests/host/cabinet-real-controller-seams.spec.ts)）走零 stub 真栈 `bootRealWebStack`；
   - **37/68** 直接深插 `src/host/*` 内部实现文件（如 `routes/state-route.ts`、`routes/brain-routes.ts`、`host-fs-gateway.ts`、`service.ts`、`roster-bridge.ts`）。
2. **`checks/eval/lib/harness-adapter.ts:830-831` 存在第二套独立复制且已漂移的假桩**：
   ```ts
   // Retained for `routes/state-and-seat.ts` topic preset filtering until it reads from `sessionQuery`.
   ...(a.session.header.agentPreset !== undefined ? { agentPreset: a.session.header.agentPreset } : {}),
   ```
   Round 2 的 `160276f` 早已把 `routes/state-route.ts` 改为读取真实 `projections.values.agentPreset`，并在 [`CODING_STANDARDS.md`](../../../CODING_STANDARDS.md) §5 明令禁止伪造顶层 `SessionSummary.agentPreset`！但 eval 侧这份复制桩不仅**残留假顶层字段**，还同时缺 `projections.values.agentPreset`、缺 `resolveAgent` 冷唤醒、用 `{ policy: 'never' }` 审批且未挂载 3 道 DSH base guards（`timeout-policy` / `session-checkpoint-policy` / `repeat-tool-reminder`）。
3. **M5 共享对抗语料孤立**：[`tests/fixtures/adversarial-input-corpus.ts`](../../../tests/fixtures/adversarial-input-corpus.ts)（47 行）全仓仍只有 **1** 个消费者（`tests/core/retro-adversarial-corpus.spec.ts`），导致 13 张 M5 新卡仍在各自面反复漏掉大小写/全半角/别名变体。

### 解法

- 删除 `eval` 内重复复制的 `evalSessionController` / `evalSessionQuery`，统一复用同源真契约 helper（`tests/host/helpers/real-cabinet-harness.ts` 抽出的共享契约层或同步 `projections.values.agentPreset` + 冷唤醒 + 3 道 base guards），消除顶层假字段。
- 将最易失真的 2–3 条宿主高频接缝（话题预设过滤、跨席召回污点、审批/归档）迁入零 stub 真栈 `bootRealWebStack`；把 `adversarial-input-corpus.ts` 接入所有边界解析与路径/数字比对单测（至少 4 个消费者）。

## 病灶 3 · 46,380 行元系统自噬（直击 M1=26）

- `checks/` + `tools/` + `probes/` 共 **46,380 行**，达到生产 `src/` 的 **65.6%**；
- [`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts) 单文件 **2,897 行**、导出 **23** 个检查函数；
- 近期 `fix`/`BUG-` 提交前 25 热点中 **`checks/` 占了 7 席**（`suite.yaml` 30、`architecture-boundary.ts` 19、`checks/verify/run.ts` 14、`harness-adapter.ts` 14、`grader.ts` 12、`config-audit.ts` 12、`checks/eval/run.ts` 11）。
- 根因：大量手工影子常量表（`SDK_ROOT_PLANE_DISABLED_IDS`、`EVAL_PROMPT_WATCH_PATHS` 48 文件表、重复 harness）迫使维护者改一次生产代码就得同步修三份检查器，检查器本身成为 bug 源头。
- 原则：严守 [`docs/policy.md`](../../../docs/policy.md) §二.5（**零新增 Gate 1–4 / 13–16 词法门禁**）；通过淘汰冗余 `engine: sdk` 评测轨道、用产物内容哈希替代 48 文件清单、合并双份 harness 来**净减元系统代码量与热点频次**。

## 病灶 4 · 下笔改代码思路缺口（事前 What/Seam 锁定 + 常规双轴审查）

- 历史模式是「先写码 → 靠 R1–R8 大审计集中报 30–70 张卡 → 集中补丁」。真正把质量拉上去的不是更长的事后清单，而是 `06-what-and-eval-not-how` 的左端与右端：
  1. **左端（[`_backlog/issues/README.md`](../../issues/README.md) 模板升级）**：强制 `待落地` 卡具备四块——Behavioral What（`Current -> Desired` + 失败路径）、公开 Schema 与硬不变量、预约定公开 Seam（附 1 行权衡：抓什么 / 漏什么 / 耗时）、显式 `Out of Scope`；不写易过期的内部行号或逐层施工清单。
  2. **右端（常规变更标配 fresh-context 双轴审查）**：Round 3 末一次 fresh-context Spec × Standards 双轴审查在 `0cc0776` 一次性抓出标题未清洗、grader fail-open、前缀未锚定与 AB-16 缺口。将双轴审查作为跨切片收口常规动作（不新增 commit trailer 或门禁仪式，避免重蹈 `Class-Premise:` 覆辙）。
