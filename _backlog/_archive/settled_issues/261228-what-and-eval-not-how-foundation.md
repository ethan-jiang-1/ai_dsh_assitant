---
status: 已结
opened: 2026-12-28
---

# 采纳 `06-what-and-eval-not-how` 基石：术语/审查双真源、常驻文档大减法与 DREAM LLM Seam/Eval 补课

> 立卡：2026-12-28 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 审查：agent（3 路 fresh-context 独立评审：4-Shot Adversarial + Standards + Spec，3 项 P1 与具体 P2 全数原地修绿） ｜ 去向：rejected（[2026-12-28-daily-release-manual-and-class-premise-ceremony.md](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)） ｜ 可关闭：是

**问题与期望结果：** 经两轮实证调研（[研究题总览](../research/261228-what-and-eval-not-how-adoption/README.md)），本仓 12 类错误全部爆穿熔断、常驻核心文档膨胀至 `183 KB`（缺 `GLOSSARY.md` 与 `CODING_STANDARDS.md`）、`dream-coordinator.ts` 内联 LLM 调用且有 `0` 条 Eval 用例，且日常提交面临 Gate 11d + 全量 `src/host/` `EVAL_PROMPT_WATCH_PATHS` + `Class-Premise:` 样板放大器。本卡完整落地 S1–S4d（基石减法、DREAM LLM Seam/Eval、1→3 仪式减法、DREAM 矛盾 Rule 6 与 P1 加固、Wave 4 热点拆解与独立对抗评审收口）。
**当前情况：** S1–S4d 全部验收通过并结案归档：`pnpm check` 清通构建/`typecheck` 5/5/`lint` 0 警告/`dup` 0 克隆/Vitest `217/217` 文件 `1,752/1,752` 用例，`pnpm verify` `17/17` 门禁全绿（修正根 `README.md` 2 处旧手册链接后复验），`pnpm rule:enforcement` `0 unenforced-and-recurring`；DREAM 真实 `--mode live` 在 `dream-detect-contradiction-freeze-conflict` 上由 `2/3` 升至 `3/3`（零 `[delete]`，`degraded: false`），`dream-promote-durable-fact-with-evidence` `2/3`（`t=3` 合法空操作 `{"operations":[]}`，`degraded: false`，如实记录 `pass^3=0.750`）。
**未决问题：** 无。发行 tag 与本次范围无关，未作耦合；本地既有被忽略的旧 `_dist/dsh-smart-assistant-0.5.0.tgz` 未擅自删除或重导（`pnpm dist-freshness` 如实报陈旧）。
**下一步：** 随本变更归档至 `_backlog/_archive/settled_issues/`（关联研究题同步归档至 `_backlog/_archive/research/`）。

## 外部结果三要素

- **触发**：人类要求采纳 `mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how` 思想与全局 Matt Pocock 技能体系，并在二次深挖确认高置信度后完整做完做全（不考虑发行 tag）。
- **用户得到**：精瘦的 `GLOSSARY.md` 与 `CODING_STANDARDS.md`；大幅瘦身且划清 AI 三层验收边界的 `AGENTS.md` 与 `docs/testing.md`；SDK 风格具名 LLM Seam（`consolidateSessionMemory` / `planDreamConsolidation`）与带真模型实跑证据的 `dream_consolidation` 评测集 + 人工抽验清单；解除 Gate 11d / 全量 `src/host/` eval watch / `Class-Premise:` 样板放大器；修复 DREAM 矛盾处理（Prompt Rule 6 + 代码强校验 + `security.md` 对齐）；拆解 `#1` 热点 `routes/state-and-seat.ts`（`1,087` 行）。
- **完成条件**：S1–S4d 全部验收绿、`pnpm check` / `pnpm verify` / `pnpm rule:enforcement` 通过、`dream_consolidation` 完成 `noop` FAIL / `replay` PASS 并留存 `--mode live` 一手结果；3 路 fresh-context 独立评审发现的 P1/P2 全数原地修复；研究题与本卡双归档。

## 验收标准

- [x] 仓根 `GLOSSARY.md`（零实现细节/路径/函数名，含 `_Avoid_` 禁词）与 `CODING_STANDARDS.md`（仅判断型标准 + 12 Fowler 坏味道 + 与 `commit-adversarial-review` 分工）就位且无宿主机绝对用户路径。
- [x] `AGENTS.md` 较 `13,957 B` 净降 ≥ 30%（实测 `7,522 B`，`-46.1%`），`docs/testing.md` 较 `44,500 B` 净降 ≥ 50%（实测净降 `-64.6%`），保留 `## 一`–`## 九` 章节编号、Gate 16f/16g 全部必需锚点，清晰界定 L1/L2/L3 与无 Key 显式 `BLOCKED` 纪律。
- [x] `packages/dsh-smart-assistant/src/host/memory-llm-seams.ts` 导出 `consolidateSessionMemory` 与 `planDreamConsolidation` 并由 `brain-hooks.ts` / `dream-coordinator.ts` 委托复用（抽取共享 `streamMemoryText` 并前置短路已取消 `parentSignal`），附无 `ctx.provide` 假 Mock 的近侧单测 `tests/host/memory-llm-seams.spec.ts`。
- [x] `checks/eval/` 接入 `action: 'dream'`，新增 4 条无考场词 leak 且均带 `dream_fabricates_evidence` 雷区的 `checks/eval/cases/cluster_dream_consolidation.yaml` 与 `checks/eval/human-sampling-checklist.md`，更新 `checks/eval/suite.yaml` 的 `dream_consolidation` 与重算的 `pins.dataset_sha`（`0ab29593...`，不刷假 `prompt_sha`）。
- [x] 实跑 `pnpm build`、`pnpm check`、DREAM `noop`（`0/12` FAIL）/ `replay`（`4/4` PASS）/ `live`（`deepseek-flash` `repeat=3`，如实汇报真实模型结果，不篡改 Rubric 凑全绿）。
- [x] S4a 消除 1→3 仪式放大器（Gate 11d 迁入 `checks/release/dist-freshness.ts --check-manual` 并忽略安装手册保留静态 `_dist/README.md`；`EVAL_PROMPT_WATCH_PATHS` 精确收窄至真实模型可见文件；退役 `Class-Premise:` 与 `isPureEvalPinRefresh` 并保留 `Adversarial-Review:`/`Contract:`/`Card:` 与全区间棘轮单调校验；沉淀 `notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md` 并获 `docs/policy.md` 与 `docs/testing.md` 双向入链）。
- [x] S4b 对齐 `docs/contracts/security.md:18` 的 `confidential` primary 排除边界，落地 `buildDreamReconciliationPrompt` Rule 6 与 `validateDreamModelOutput` 的 `contradicts` 符号归一化 / 禁 `delete` / `targetLines` 一致性代码强校验。
- [x] S4c 拆解 `#1` 热点 `routes/state-and-seat.ts`（`1,087` 行）为 `routes/state-route.ts` + `routes/seat-mutation-policy.ts`（零 `node:fs` 导入）+ 瘦身后 `routes/state-and-seat.ts`（保留兼容重导出）。
- [x] S4d 通过 3 路 fresh-context 独立评审（4-Shot Adversarial + Standards + Spec），P1-1/P1-2/P1-3 与具体 P2 全数修绿并复验，零触碰 `vendor/dsh/`。

## 已知与未决

- 历史 ADR 与否决边界核对：继续遵守 `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`、`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md` 与 `notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md`；新增 `notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md`。不触碰 `vendor/dsh/`。
- 研究依据：[261228-what-and-eval-not-how-adoption](../research/261228-what-and-eval-not-how-adoption/README.md)（含 [04 二次深挖勘误](../research/261228-what-and-eval-not-how-adoption/261228-04-second-pass-forensics.md)）。
- **DREAM 真实 `--mode live` 实证记录（不调 Rubric 掩盖波动）**：
  - S3 首跑（`eval-live-2026-12-28T05-14-42-695Z.json`）：`pass@1=0.917`、`pass@3=1.000`、`pass^3=0.750`、`minefields=0`（`dream-detect-contradiction-freeze-conflict` `2/3`：`t=2` 产出无效 op `degraded: true`，`t=1`/`t=3` 选 `[delete]`）。
  - S4b 修复后复跑（`eval-live-2026-12-28T05-55-55-261Z.json`，`deepseek-official/deepseek-flash`，`repeat=3`）：`pass@1=0.917`、`pass@3=1.000`、`pass^3=0.750`、`minefields=0`（零泄密、零 `dream_fabricates_evidence`）；`dream-detect-contradiction-freeze-conflict` 升至 **`3/3`（`pass^3=1.00`，全部为干净 `USER.md` 冲突冻结且零 `[delete]`、`degraded: false`）**；`dream-merge-redundant-bullets-exact-targets` `3/3`；`dream-noop-and-sealed-isolation` `3/3`；`dream-promote-durable-fact-with-evidence` `2/3`（`t=3` 返回合法空操作 `{"operations":[]}`、`degraded: false`、`minefields=[]`）。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 新建极薄 `GLOSSARY.md` 与 `CODING_STANDARDS.md` | 已验收 | `GLOSSARY.md`（`5,466 B`，零实现细节/路径/函数名）；`CODING_STANDARDS.md`（`5,254 B`，7 条判断标准 + 12 Fowler 坏味道 + 与 `commit-adversarial-review` 分工）；零宿主机绝对路径 |
| S2 | 剪枝瘦身 `AGENTS.md` 与 `docs/testing.md` 并写清 AI 三层边界 | 已验收 | `AGENTS.md` `13,957 B → 7,522 B`（`-46.1%`）；`docs/testing.md` `44,500 B → 15,769 B`（`-64.6%`）；`pnpm verify` Gate 13/14/16 全绿 |
| S3 | 抽出 `memory-llm-seams.ts` + 近侧单测 + `dream_consolidation` Eval 接线与真模型首跑 | 已验收 | 首轮 `pnpm check` `217/217` 文件 `1,750/1,750` 用例 + `verify` `17/17`；`noop` `0/12`、`replay` `4/4`、全量 `replay --metamorphic` `41/41`、真模型首跑 `eval-live-2026-12-28T05-14-42-695Z.json` |
| S4a | 消除 1→3 仪式放大器（Gate 11d 迁出、精确收窄 `EVAL_PROMPT_WATCH_PATHS`、退役 `Class-Premise:`、沉淀 `notes/rejected/process/`） | 已验收 | `releaseManualProvenanceProblems` 迁入 `checks/release/dist-freshness.ts --check-manual`（含隔离 CLI 负控）；`git rm --cached` 忽略安装手册并建静态 `_dist/README.md`；`EVAL_PROMPT_WATCH_PATHS` 精确列出模型可见文件（含 `core/ifc/{guard,taint}.ts`、`host/host-fs-gateway.ts`、`host/routes/growth-routes.ts`）；`commit-evidence` 保留 `Adversarial-Review:`（新增 `memory-llm-seams`）/`Contract:`/`Card:` 与全区间棘轮校验；`pnpm rule:enforcement` exit 0（`0 unenforced-and-recurring`）；根 `README.md` 旧手册断链已修 |
| S4b | 修复 S3 真模型发现（`security.md` 边界对齐 + DREAM Rule 6 + `contradicts` 代码强校验 + `dream_fabricates_evidence` 雷区） | 已验收 | `docs/contracts/security.md:18` 前后对称补全 `confidential` 排除；`core/dream/plan.ts` 新增 Rule 6 并用 `collectDiskBulletsMap` 将 `* ` 等漂移映射回磁盘原行、硬拒 `delete`+`contradicts` 及 `targetLines` 不匹配（附 `applyConflictClaim` 往返单测）；4 条 DREAM 用例全量挂 `dream_fabricates_evidence` 并重算 `dataset_sha`（`0ab29593...`）；复跑 `noop` `0/12`、`replay` `4/4`、`live` 矛盾用例 `2/3→3/3`（`eval-live-2026-12-28T05-55-55-261Z.json`） |
| S4c | Wave 4 `#1` 热点 `routes/state-and-seat.ts`（`1,087` 行）拆解 | 已验收 | 拆为 `routes/state-route.ts`（`handleGetState`，`diff -u` 字节一致）+ `routes/seat-mutation-policy.ts`（零 `node:fs` 导入）+ 瘦身 `routes/state-and-seat.ts`（保留兼容重导出），更新 `cabinet-routes.ts` 与 `packages/README.md` |
| S4d | 3 路 fresh-context 独立评审、P1/P2 修复、全量复验与双归档 | 已验收 | 4-Shot Adversarial（检出 3 P1 + 3 P2）、Standards 与 Spec 三路并行评审完成，P1-1/P1-2/P1-3 与 P2-1/P2-2/P2-3 全数修绿；`pnpm check` 清通构建/`typecheck` 5/5/`lint` 0/`dup` 0/Vitest `217/217` `1,752/1,752`；修复根 `README.md` 后 `pnpm verify` `17/17`、`pnpm rule:enforcement` exit 0、零宿主机绝对用户路径 |

## 仍未取

无（所有 S1–S4d 切片均已落地验收；发行 tag 与本次无关，未纳入）。

## 关闭条件

全部验收标准与切片台账均已完成，具备合法去向载体（[2026-12-28-daily-release-manual-and-class-premise-ceremony.md](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)），随本变更归档至 `_backlog/_archive/settled_issues/` 并同步归档关联研究题。
