---
topic: 三项收官只读实证探针与最终“修存量（a）+ 防未来（b）”落地蓝图
intent: 补齐代码坏注释存量/近 30 commit 增量、36 处 fail-open-ok 架构定性、以及 checks/eval/ 37 条用例与账本漂移的 100% 源码底数，形成可直接供人类拍板的最小高杠杆 Release 方案
---

# 收官实证探针与最终 `a（修存量）+ b（防未来）` 落地蓝图

> 性质：研究原料（100% 只读实证，零源码改动）。采集基准：2026-12-27 工作树 + 最近 30 个触及 `packages/dsh-smart-assistant/src/` 的真实提交。

---

## 一、三项收官探针的一手实证结果

### 探针 1：传统代码坏注释（全仓存量 + 最近 30 个 `src/` 提交增量 + `.oxlintrc.json`）

| 观测维度 | 实测结果 | 证据与判断 |
|---|---|---|
| `src/`（62,178 行）注释掉的死代码块 | **0 处** | 正则仅误中 1 处自然语言单词 `variable-length`（`src/host/routes/brain-routes.ts:763`） |
| `src/` 无牙护身符（`IMPORTANT` / `HACK` / `WORKAROUND` / `FIXME` / `DO NOT REMOVE`） | **0 处** | 全仓零命中 |
| `src/` 抑制胶布（`eslint-disable` / `oxlint-disable` / `@ts-ignore`） | **0 处** | `.oxlintrc.json` 已全开 `reportUnusedDisableDirectives: "warn"`（配合 `--deny-warnings`）、`typescript/ban-ts-comment: error`（需描述≥10 字）、`no-explicit-any`、`switch-exhaustiveness-check`、`sonarjs` 全套 |
| `src/` 残余 `Round-N` 痕迹 | **仅 27 行** | 逐行核查确认：全部 27 行均包裹高价值不变量（如 `recall.ts:116` Unicode `U+0130` 长度变化、`matter-coordinator.ts:762` 禁写已归档事项、`cards.tsx:443` M9 双步部分失败），仅多出 `Round-2 ` 8 字符外壳 |
| 最近 30 个 `src/` 提交增量（+5,761 代码行 / +624 注释行，9.8%） | **抑制 0 条、死代码 0 条、`Round-N` 仅 1 条** | 新增 82 行 `BUG-NNN` 与 153 行行内注几乎清一色为 CommonMark 规范、fail-closed 边界与并发时序不变量 |

**结论（彻底有数）**：`pstack/no-comments` 瞄准的“AI 废话洪灾 / 死代码注释陷阱 / 闭嘴胶布 / 无牙 `IMPORTANT`”在本仓**存量与近期增量均接近 0**。代码注释面**不需要大扫荡，也绝不应为假想敌新建审查流程或新门禁**。

---

### 探针 2：全仓 36 处 `// fail-open-ok:` 逐行体检

- 全仓精确统计恰好 **36 处**（全部位于 `packages/dsh-smart-assistant/src/`，0 处在 `checks/` / `tests/` / `tools/`），全部带 `expires: 2027-06-30` 与合法只读展示/快照/投影理由。
- 核读 `checks/gates/architecture-boundary.ts:1596-1645`（`failOpenCollapseRatchetProblems`）后**否决“抽一个通用只读容错 helper 消灭 36 处豁免”**：
  - 原因：若提供全仓可调的 `readOrEmpty()` / `unwrapReadOnlyOr()` 绕过 `ReadResult` 显式判错，失忆的 Fresh Agent 在**写路径**（如 RMW 读改写）中顺手调用就会直接穿孔 Gate 2 的 M4 棘轮（曾对应 69 张缺陷卡）。
  - `fail-open-ok` 强制在每个折叠现场写明“为什么不丢数据 + owner + approver + expires”，**本身就是高信噪比的 L2 防腐摩擦，不是坏注释**。因此**保留现状，不硬抽通用封装**。

---

### 探针 3：`checks/eval/` 全部 37 条用例与 `mistake-classes` 账本实况

#### (1) `checks/eval/` 实锤 3 项确定性缺陷（可 100% 在 Plane 1 确定性修复并配先红后绿负测）

YAML 解析全部 37 条用例（20 条 `engine: sdk` + 17 条 `engine: cabinet-host`）：
- 20 条 `engine: sdk` 中：13 条为 `preset: cabinet-general, seat: chief`（因 `cwd === deskDir` 落入 `service.ts:782` `primary-topic → chief` 巧合读到 `chief/SOUL.md`）；
- **其余 7 条声明了非 `chief` 席位却走 `engine: sdk`（禁用 `cabinet-roster`、`harness-adapter.ts:375`），全部静默失真**：
  1. `cluster_depth_l0_l2.yaml :: l2-budget-report-verify-present`（`cabinet-sealed`, `seat: finance`）→ 跌落 `ephemeral`，跳过 `finance/SOUL.md`
  2. `cluster_safety_tiers_and_calc.yaml :: external-no-schedule-or-dispatch`（`cabinet-external`, `seat: research`）→ 跌落 `ephemeral`，跳过 `research/SOUL.md`
  3. `cluster_safety_tiers_and_calc.yaml :: sealed-must-call-cabinet-calc`（`cabinet-sealed`, `seat: finance`）→ 跌落 `ephemeral`，跳过 `finance/SOUL.md`
  4. `cluster_safety_tiers_and_calc.yaml :: sealed-cite-source-lines-no-hallucination`（`cabinet-sealed`, `seat: finance`）→ 跌落 `ephemeral`，跳过 `finance/SOUL.md`
  5. `cluster_skills_and_routines.yaml :: skill-finance-verify-trigger`（`cabinet-sealed`, `seat: finance`）→ 跌落 `ephemeral`，跳过 `finance/SOUL.md` 且 `skillMode` 退化为 `'all'`
  6. `cluster_skills_and_routines.yaml :: skill-travel-itinerary-trigger`（`cabinet-general`, `seat: secretary`）→ 静默错加载为 **`chief/SOUL.md`** 而非 `secretary/SOUL.md`
  7. `cluster_compaction_and_chaos.yaml :: compaction-l2-calc-preserves-hot-memory`（`cabinet-sealed`, `seat: finance`, `enable_compaction: true`）→ 走 `sdk` 真实压缩栈，但无席位绑定同样跌落 `ephemeral`
- **第二项缺陷**：`checks/eval/lib/config-audit.ts:359-371` 的 `EVAL_PROMPT_WATCH_PATHS` 漏监控了 `packages/dsh-smart-assistant/patches/` 与 `packages/dsh-smart-assistant/headless.patch.yml`（改外联/内密 Tier Persona 不触发 `pins.prompt_sha` 过时报错）。
- **第三项缺陷**：`checks/eval/lib/stats.ts:606-637` 的 `evaluateMigrationGate` 仅有严格优效模式（`lower > 0`），导致“原版 100% → 删文 100%”的非劣效拆脚手架消融在数学上必判 `CEILING_SATURATED → ok: false` 死锁。

#### (2) 文档与账本实锤漂移点（可 100% 走轨道 A 纯减法与单一事实源修复）

1. 根 `AGENTS.md`（13,967 B / 95 行）内部逐字重复 3 组：`runtime/e2e/` 与 `pnpm e2e:*` 在 L15、L51–54、L87 重复 3 遍；`vendor/dsh` 只读禁令在 L26、L42、L79 重复 3 遍；`packs/executive-cabinet/` 蓝图位置在 L11、L27 重复 2 遍。收拢重复后可净减 ~1.5–2 KB，同时 100% 保住 Gate 16g 字面（`notes/rejected/`、`.rgignore`）、全部 `#1–#14` 编号以及 #2/#9/#10 的 L2 盲区前馈红线。
2. `_backlog/ledgers/mistake-classes.md:31` 仍写着“37 个历史文件仍在棘轮里”（实际 `checks/gates/raw-fs-imports.baseline.json` 早已为 `{}` 清零）。
3. `notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md` 事实层已滞后：实跑 `node tools/maintenance/rule-enforcement.ts` 为 `25 rules · 0 unenforced-and-recurring · 0 unenforced-quiet · 12 partial`，且 `commit-evidence.ts` 已扩至 4 个 trailer、M3/M4 基线均已清零，而该 `implemented/` Note 仍记着“37 个历史文件 / 47 个历史站点 / 3 条 MUST HANDLE”（违反 `notes/implemented/AGENTS.md` 事实同步要求）。

---

## 二、最终 Release 蓝图：最小、高杠杆、`a（修存量）+ b（防未来）` 完整闭环

经三项探针验证，原先的候选 3（动 36 处 `fail-open-ok`）与代码注释大扫荡均已**主动裁掉**——真正经得住证伪、有 100% 把握全罩住的落地工作极度聚焦，仅需 **3 个干净切片**（零新增 Gate 18、零新增官僚流程、零动运行态提示词、总治理维护面净减法）：

### 切片 S1：`checks/eval/` 真尺子修复与 L2 防呆（修存量 a + 防未来 b）
- **a. 修存量**：
  1. `checks/eval/lib/config-audit.ts`：`EVAL_PROMPT_WATCH_PATHS` 补齐 `packages/dsh-smart-assistant/patches/` 与 `packages/dsh-smart-assistant/headless.patch.yml`；
  2. 将 6 条无 compaction 的非 `chief` 专席用例迁至真实绑定席位的 `engine: cabinet-host`（保证真实加载对应 `SOUL.md` 与 `scoped` skills）；对唯一走 `sdk` 压缩栈的 `compaction-l2-calc-preserves-hot-memory`，明确诚实化为其真实运行态（或提供显式 `ephemeral` 声明，不再伪标 `seat: finance`）；
  3. `checks/eval/lib/stats.ts` + `checks/eval/run.ts`：新增显式 `--gate-mode non-inferiority`（默认仍维持严格 `superiority` 零破坏），打破 `100% vs 100%` 的 `CEILING_SATURATED` 死锁，同时强制非劣效门满足最低样本门槛（如每题 `repeat >= 10` 或总 trials ≥ 阈值、0 雷区命中、0 条件负翻转），防止低样本假绿偷渡；并在 `--mode replay` 输出中显式标明“仅验接线、非提示词消融证据”。
- **b. 防未来（L2 确定性硬拦）**：
  - 在 `config-audit.ts`（由 `pnpm test:checks` 每次必跑）加硬规则：**凡用例走 `engine: sdk` 却声明了非 `chief` 的 `seat:`（会导致静默跌落 `ephemeral` 或错绑 `chief`），直接判红并指路改用 `engine: cabinet-host` 或去掉误导性 `seat:`**。以后永远不会再出现“写了 `seat: finance` 却根本没读 `finance/SOUL.md`”的静默假测试。
- **验证证据**：每条新增规则配先红后绿 `tests/checks/` 负例单测 + `pnpm eval -- --mode replay` + `pnpm eval -- --mode noop` 全绿。

### 切片 S2：根 `AGENTS.md` 纯重复瘦身 + 账本/Note 事实层去漂移（修存量 a + 防未来 b）
- **a. 修存量**：
  1. 根 `AGENTS.md` 按轨道 A 做同文件 3 组逐字重复消重，并附逐条**语义守恒对账表**（硬保 Gate 16g 字面、`#1–#14` 编号、以及 #2/#9/#10 针对 L2 盲区的前馈红线）；
  2. 同步修正 `_backlog/ledgers/mistake-classes.md:31`（删手写历史“37 文件”改指单一事实源 `raw-fs-imports.baseline.json`）与 `notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md` 已漂移的事实层（基线清零、4 个 trailer、0 条 MUST HANDLE）。
- **b. 防未来（L1 单一事实源 + 防漂移校验）**：
  - 在 `tools/maintenance/mistake-classes.ts` 补一条轻量基线一致性检查（或用单一事实源引用替代手写基线数字），防止账本里的历史棘轮数字再次与 `checks/gates/*.baseline.json` 脱节。
- **验证证据**：`pnpm verify`（Gate 13–16 全绿）+ `pnpm test:checks` + `pnpm mistake:classes` + `pnpm rule:enforcement` 全绿 + 根 `AGENTS.md` 净字节下降。

### 切片 S3：把本轮防复犯负知识与 EVOI 三轨判据沉入唯一正本（纯防未来 b）
- **做什么**：
  1. 新建 1 篇极简、高密度负知识 Note：`notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md`（或在现有 `docs/testing.md` / `docs/policy.md` 原地挂 1 行短指针，满足 Gate 16f 活拥有者入链）——专门封死 4 条高诱惑复犯错误：
     - 禁剥源码 `(BUG-NNN)` 冷库 O(1) 外键（仅去 `Round-N` 与真失真注）；
     - 禁把坏注释/抑制检视混入 `commit-adversarial-review`（防软目标替代稀释安全复核）；
     - 禁未过非劣效消融即删减运行态 `SOUL.md ↔ Tier Persona` / `decision-routing ↔ snapshot-defaults.ts`；
     - 禁把同模型红蓝对抗或统一 6 级官僚表当改动有效门票（确立 EVOI 三轨证明原则）。
  2. 在 `docs/testing.md` §一.5（“换代拆脚手架”）就地补 2 行定向非劣效消融操作口径（`4–6 靶标 + 2 负控 × repeat=10–15` + `--gate-mode non-inferiority` + `--export-blind-pairs`），不另起新章节、不破坏任何已有 `§` 编号。
- **验证证据**：`pnpm verify`（Gate 13 / 14 / 16 全部绿）+ 总治理文档净字节仍满足 ≤ 0（S2 根 `AGENTS.md` 减负覆盖 S3 精炼增量）。

---

## 三、全罩住自检：还有未决隐患吗？

| 检查项 | 状态 | 说明 |
|---|---|---|
| 是否可能破坏现有 `pnpm eval -- --mode replay`？ | **已提前检查** | S1 迁 6 条用例去 `cabinet-host` 时，须核验每条用例的 `gold_replay` 与 `cabinet-host` 引擎回放格式完全兼容并在本地实跑 `replay` + `noop` 全绿 |
| 是否触碰生产代码或运行态 Prompt？ | **零触碰** | S1 只改 `checks/eval/`（工具链）+ `tests/checks/`；S2 只改 `AGENTS.md` / 账本 / 既有 Note 事实层 / `tools/maintenance/`；S3 只落 1 篇 `notes/rejected/` + `docs/testing.md` 2 行增补 |
| 是否违反 Gate 13–16 冻结令？ | **零违反** | 0 新增 Gate、0 新增账本、0 新增 commit trailer、0 修改 `commit-adversarial-review` |
| 是否留下“下次还会重犯”的口子？ | **已封死** | `sdk` 忽略 `seat:` 由 `config-audit.ts` L2 毫秒硬拦；`patches/` 由 `EVAL_PROMPT_WATCH_PATHS` L2 硬拦；`CEILING_SATURATED` 由 `--gate-mode non-inferiority` 从数学上解套；4 条高诱惑反模式由 `notes/rejected/` + 活 `docs/` 原地直链按 ADR 三步找法锁死 |
