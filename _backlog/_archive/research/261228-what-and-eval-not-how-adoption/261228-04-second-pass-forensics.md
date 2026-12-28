---
topic: 二次深挖勘误：1 改 3 提交放大器、Adversarial-Review 实效、热点顺位修正与可执行前提
intent: 在动工 Wave 1 + Wave 3A 之前用一手源码与提交记录复核首轮研究判断，纠偏两处过度概括并锁死可执行边界
---

# 二次深挖勘误与开工前核验

> 快照基准：HEAD `0255a5b`（2026-12-28）。本篇用于开工前校准首轮判断，避免按粗略印象误删有效护栏或选错试点靶标。

## 一、四项实证发现

### 1. 「1 改 3 提交」仪式放大器的精确机制

逐笔对照近期提交链，证实每笔业务提交几乎都被机械放大成 3 笔（1 业务 + 1 `chore(eval)` 刷 pin + 1 `chore(dist)` 刷安装手册）：

- `7dbd19a`（功能） → `4f59b26`（`chore(eval): refresh suite pins`） → `0255a5b`（`chore(dist): refresh release manual`）
- `24aea79`（卫生） → `3bfce0e`（`chore(eval): refresh suite pins`） → `2a1dfb8`（`chore(dist): refresh release manual`）
- `ead1b92`（重构） → `1fd6f60`（`chore(eval): refresh suite pins`） → `5649055`（`chore(dist): refresh release manual`）

精确根因有两处：

1. [config-audit.ts](../../../../checks/eval/lib/config-audit.ts) 中的 `EVAL_PROMPT_WATCH_PATHS` 保守盯住整棵 `packages/dsh-smart-assistant/src/host/`（连纯路由/网关改动也会把 `pins.prompt_sha` 标为过期），导致开发者频繁用空转的 `chore(eval)` 刷 pin 提交消红，并未实际重跑真模型评测；
2. Gate 11d（[commit-safety.ts](../../../../checks/gates/commit-safety.ts) 中的 `releaseManualProvenanceProblems`）要求任何触及 `packages/dsh-smart-assistant/` 的提交之后必须重新生成 `_dist/安装手册.md` 且落款 commit 须为 HEAD 祖先、工作树 `clean`。

这两处都属既有门禁/评测约束，**未经人类逐项勾选前绝不擅自放宽或拆除**；列为 S4 待人拍板清单。

### 2. 对 `Adversarial-Review:` 价值的纠偏（不误杀有效防线）

首轮研究指出 [commit-evidence.ts](../../../../tools/maintenance/commit-evidence.ts) 的 trailer 理论上可手写伪造，但复盘 `7dbd19a` 的实际提交体可见：

- fresh-context `Adversarial-Review` 在提交前 3 轮内**真实拦下 11 个缺陷（3 P1 + 8 P2）**（延迟 `tool/call` 提交、解耦 `verifierSeatIds`/`receiptStale`、统一 `normalizeReceiptDir`、修正 `cabinet-panel` 状态优先级、收紧 `reader-model` 等）。
- **结论修正**：高危面 `Adversarial-Review:` 保留不撤；`7dbd19a` 暴露的真正缺口是 **`40` 文件 / `+2,322` 行 `Shotgun Surgery` 巨型提交**，以及缺少正交的 **Standards 轴 + 12 条 Fowler 坏味道** 结构审查。

### 3. Wave 4 试点靶标修正（避免重提已完成工作）

`7dbd19a` 已经落地 `deliverable-provenance.json`、`isReliableMatterDispatchDir`（[cabinet-api.ts](../../../../packages/dsh-smart-assistant/src/shared/cabinet-api.ts)）与 `buildRoleEngagements`（[role-projection.ts](../../../../packages/dsh-smart-assistant/src/client/contract/role-projection.ts)），因此首轮提到的“候选 A：`matter`/`dispatch`/`deliverable` 跨层归属单源模型”主体刚完成一轮收敛。

当前最具杠杆的剩余结构靶标顺位更新为：

1. [state-and-seat.ts](../../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts)（近 200 次改频 #1，`47` 次，`1,087` 行）与 [service.ts](../../../../packages/dsh-smart-assistant/src/host/service.ts)（改频 #2，`41` 次，`1,733` 行 / `82` 公共方法）；
2. 两处内联 LLM 调用的宿主模块：[dream-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts)（`1,284` 行，当前 `0` 条 Eval）与 [brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts)（`1,129` 行，仅 `4` 条浅用例）——本批 S3 直接把两处 LLM 调用抽成 SDK 风格具名 Seam 并补齐 DREAM Eval。

### 4. 开工前提与门禁红线核验

- **真模型凭据就绪**：本地 `runtime/harness-home/.credentials.yaml` 存在（不读取内容、只确认布尔存在性），可对新建 `dream_consolidation` 评测集直跑真模型 `--mode live` 验证。
- **Gate 16f（`noteOwnerProblems`）**：[docs/testing.md](../../../../docs/testing.md) `## 九` 承载了多篇 `notes/implemented/` 与 `notes/rejected/` 的唯一活入链，瘦身时必须原样保留全部链接。
- **Gate 16g（`adrDiscoveryGuardProblems`）**：根 [AGENTS.md](../../../../AGENTS.md) 必须继续提及 `notes/rejected/` 与 `.rgignore`。
- **Gate 11c（`rootLayoutProblems`）**：根闭集仅约束入库目录，仓根新增 `GLOSSARY.md` 与 `CODING_STANDARDS.md` 两个文件无需改动 `ROOT_DIRECTORY_OWNERS`。
- **文档体积解剖**：`docs/testing.md`（`44,500 B`）主要膨胀在 `## 一`（`13,057 B`）、`## 五`（`9,118 B`）、`## 二`（`7,188 B`）与 `## 七`（`5,765 B`），删去重复清单、历史 `BUG-NNN` 故事与过时计数后可无损压至 `<= 22 KB`。
