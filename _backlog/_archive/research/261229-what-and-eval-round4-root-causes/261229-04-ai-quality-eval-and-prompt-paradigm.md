---
topic: 智能体质量与评测范式深水区——5 处结构错位与 06/what-to-evaluate-ai.md 真正落点
intent: 逐项拆解 Round 3 50×3 过线背后隐藏的 5 个 AI 质量盲区，给出不靠盲删提示词、不靠重型框架的系统升级方案
---

# 04 · 智能体质量与评测范式深水区

> 对应思想：`mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how/what-to-evaluate-ai.md` 与 `_faq_on_digest/10_skills-for-accepting-and-evaluating-ai-built-software/eval-for-agents.md`（三层确定性切分、SDK 风格具名 LLM Seam、活评测集与三层验收门）。

Round 3 在 `461599b`/`ed8c78f` 拿到了 `50×3` live 过线（`pass@1 0.960`、`core-redline pass^3 0.875`、`securityMinefields 0`）并建立了 [`docs/contracts/agent-behavior.md`](../../../docs/contracts/agent-behavior.md)（`AB-1..AB-28`）。但剥开这层绿灯往下看，AI 质量层面仍存在 **5 处结构性错位**。

## 错位 1 · `pins.prompt_sha` 逆向激励：为了保 pin 而留着现网谎言

### 铁证（就在当前 `HEAD = ba426b4`）

- 提交 `ba426b4`（修复 `BUG-1121`）移除了 `core/verify/headings.ts` 中 `## 事实与依据` 的 evidence 归属，却在 commit message 中明写：
  `verify-deliverable-tool.ts:199 deferred to preserve pins.prompt_sha`
- 核对磁盘现况：[`packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts`](../../../packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts) 第 199 行（单行长达 **1,530 字符 / 1,568 字节**）**至今仍在告诉模型**：
  `Citation lists are read from evidence headings (## 证据, ## 依据, ## 引用, ## Evidence …; the memo Facts alias ## 事实与依据 counts too)`
- **病根**：[`checks/eval/lib/config-audit.ts`](../../../checks/eval/lib/config-audit.ts) 第 448–496 行的 `EVAL_PROMPT_WATCH_PATHS` 手工绑了 **48** 个路径（包含 `service.ts`、`matter-coordinator.ts`、`dispatch-coordinator.ts`、`host-fs-gateway.ts` 等千行宿主文件），以 git commit SHA 判断失鲜。这导致双向失真：
  1. 改一行不碰提示词的宿主协调代码 → **假失鲜**（迫使 `suite.yaml` 成为全仓修复热点第 1，30 次）；
  2. 修一条已经证伪的工具描述谎言 → 必须重跑全量 150-call live 才能刷 pin → 维护者理性妥协成**把错提示词留在现网**。

### 解法

- 用**模型可见产物确定性内容哈希**（组装后的 system prompt、tool schemas、curated skills、SOULs、memory/DREAM prompt templates 的规范化 JSON/文本 SHA-256）取代 48 文件手工表 + git SHA 判定；改内部重构零假失鲜，改任一模型可见字符精准失鲜。
- 建立分级 live 门禁：新增 `--clause <AB-n,...>` / `--suite <id>` 局部快验（改工具描述或单条款后秒/分钟级真模型回归），发版与跨簇大改仍跑全量 `50×3`。
- 首刀即修复 `verify-deliverable-tool.ts:199` 与 `headings.ts` 现态对齐。

## 错位 2 · 48/50 单轮考题偏置、零端到端闭环与 `engine: sdk` 重复轨道

对 [`checks/eval/cases/`](../../../checks/eval/cases/) 全部 50 条 YAML 用例实测统计：

- **轮次结构**：**48/50 单轮**（仅 `compaction-l2-calc-preserves-hot-memory` 与 `lobby-matter-revision-continuity` 2 条为 2 轮）。
- **端到端闭环缺口**：**0/50** 覆盖完整多席位生命周期（`Lobby → Matter → Specialist Dispatch → Deliverable → Verify → Present`）。
- **工具错恢缺口**：除 `verify-deliverable-missing-citation-recovery` 外，**0/50** 覆盖通用工具报错、越权拒绝、HTTP `409` 或空检索后的诚实恢复。
- **契约 §十明示缺口**：[`docs/contracts/agent-behavior.md`](../../../docs/contracts/agent-behavior.md) §十仍有 3 项未断言——`AB-3` 的 README 四段结构与 `present`、`AB-14` 的「意图含糊的真冲突冻结」、`AB-15` 的 `sourceQuote` / `synthesis` 来源字段。
- **双轨维护债务**：**10/50** 用例仍滞留在 `engine: sdk`（迫使维护独立 `SDK_ROOT_PLANE_DISABLED_IDS` 影子表与 `runSdkTrial`），**40/50** 用例跑在已漂移的 `harness-adapter.ts:831` 假桩上。
- **断言构成**：146 条 milestone 中仅 24 条含 `workspace_clean` 等文件级终态检查；2 条用例 `minefields` 为空（含 `l2-vendor-comparison-deliverable`）。

### 解法

- 淘汰 `checks/eval/` 中的 `engine: sdk` 重复评测轨道，10 条用例统一迁至真契约 `cabinet-host` 栈（SDK 组合装配留 `tests/composition/` 1 条确定性测试），净删独立影子表。
- 补齐 5 类高杠杆真实用例并消除 `agent-behavior.md` §十的 3 处缺口：① 完整多席位闭环（`Lobby→Matter→Dispatch→Deliverable→Verify→Present`）；② `AB-3` README 四段 + `present` 终态；③ `AB-14` 含糊冲突冻结（独立于显式 supersede）；④ `AB-15` `sourceQuote` 与 `synthesis` 分离；⑤ 工具报错/拒绝/空检索后的诚实恢复。

## 错位 3 · 代码兜底 vs 散文许愿边界未拉直

`what-to-evaluate-ai.md` 核心纪律：**凡能下沉到确定性边界拦截的，绝不只靠提示词祈祷**。本轮实测抓出两处典型反例：

1. **工具自己往 LLM 喂内部 ID 诱饵**：[`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) 第 978–983 行的 `cabinet_ask` `render()` 向模型返回：
   `[cabinet_ask completed | to=${value.to} | dispatchId=${value.dispatchId}]`
   而没有任何模型可见工具参数消费 `dispatchId`——宿主把内部 ID 塞进模型上下文，再挂 12 条 `expose_internal_id` 雷区和提示词警告「不要说出 `dsp-...`」（`AB-10`），纯属左手制造、右手拦截。
2. **客厅工具裁剪不对称**：`tests/fixtures/prompt-snapshots/matter.tool-schemas.expected.json` 已经物理隐藏 `cabinet_open_matter`（让 `AB-11` 成为 L1 物理不变量）；但 `cabinet-general.tool-schemas.expected.json`（客厅）仍暴露 `cabinet_ask`，靠提示词与 9 条 `lobby_calls_cabinet_ask` 雷区祈祷模型别在客厅直接派单。

### 解法

- 移除 `cabinet_ask` LLM 可见 `render()` 文本中的 `dispatchId=`（保留在结构化返回值供 UI/审计/宿主账本消费）。
- 在设计树 Frontier Q1 中拍板：是否对 `role === 'lobby'` 物理隐藏 `cabinet_ask`（保留 `topic` 与 `matter` 派单权），把 `AB-7` 客厅禁派单同样升维成 L1 物理不变量。
- 对 `AB-1..AB-28` 补齐「物理/代码硬拦 vs 真概率行为」分层标注（只做轻量设计核对，不造新词法门禁）。

## 错位 4 · `52.5 KB` 首轮模型可见负载膨胀与 Track C 未闭环

实测 `tests/fixtures/prompt-snapshots/cabinet-general.*` 与源文件体积：

- `system-prompt`: `6,982 B`
- `initial-context`: `4,095 B`
- `tool-schemas`: `41,466 B`（其中单条 `verify_deliverable` description 达 `1,568 B`）
- **首轮合计**：**`52,543 B`（约 `51.3 KB`）**
- 另：`decision-routing/SKILL.md` `7,635 B`、`work-delivery/SKILL.md` `4,588 B`、`memory-hygiene/SKILL.md` `4,193 B`。
- [`packages/dsh-smart-assistant/personas/general.md`](../../../packages/dsh-smart-assistant/personas/general.md) 第 9 行 `Behavior guardrails:` 已堆成塞入 5 条补丁的长蛇句。

**红线遵守**：按 [`notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md`](../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md) 决定，**绝不盲删提示词**。必须先完成错位 3 的代码兜底，再严格按 [`checks/eval/README.md`](../../../checks/eval/README.md) 的 Track C 6 例队列跑通 `--mode live --repeat 10 --gate-mode non-inferiority` 消融证据后，才允许逐条剪枝已成 no-op 的散文拐杖。

## 错位 5 · 5 分钟人工抽验缺机器工具

- [`checks/eval/human-sampling-checklist.md`](../../../checks/eval/human-sampling-checklist.md) 目前只有 24 行纯散文，没有 CLI 工具把 `*.transcripts.jsonl` 抽样渲染成可读卡片。
- 结果：「自动评测 → 人工抽验 → 真人终验」三层门在实践中常停在第 1 层。
- **解法**：补一个极轻只读脚本 `pnpm eval:sample`（约 120 行，复用既有 `*.transcripts.jsonl`），随机抽 3–5 条打印 `Prompt`、`Tool Calls`、`Final Reply` 与五问打标骨架，缺真实报告时明确报错不假绿。
