---
status: 已结
opened: 2026-12-13
---

# 推敲：Backlog 归档三层物理代谢与自动化 GC（L0 / L1 / L2）

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：[2026-12-13-backlog-archive-metabolism.md](../../../notes/implemented/process/2026-12-13-backlog-archive-metabolism.md) ｜ 类型：Task ｜ 可关闭：是 ｜ 审查：agent — Commit 1/2 全量 `pnpm check` + 首轮真实 GC 与 L2 Git 历史还原实测全绿
> 来源与授权：人类维护者于 2026-12-13 交办消化 `ai_dsh_bsimulation` 的 `2026-12-13-backlog-archive-metabolism` 思路并在本仓作为 Owner 自主推动落地。

## 外部结果三要素

- **触发**：自 2026-11-28 V2 起仅 15 天 / 348 次提交，`_backlog/_archive/` 已膨胀至 **687 个跟踪文件（占全仓 1,207 个跟踪文件的 56.9%、5,068.4 KB / 40.8%）**；其中 `fixed_bugs/` 523 张且 **100% 产自近 16 天**（30 天时间窗完全失效），单张索引表 `fixed_bugs/README.md` 已达 `112.1 KB / 513 行`（还伴随 16 张漏登漂移）并沿斜率逼近 Gate 11 的 1 MiB 上限。
- **用户与维护者得到**：`_backlog/_archive/` 长期收敛至 **≤ 220 个工作树热窗文件（L0）+ 单一 $O(1)$ 机读冷账本 `_backlog/_archive/ledger.json`（L1）+ `pnpm backlog:history <id>` 按需 Git 原文还原（L2）**；Gate 15 守住单调 BUG 编号水位线、盘上/冷账本互斥与触发器活链；日常 `build`/`typecheck`/`test`/`verify` 对浅克隆零依赖；`notes/` 语义体系完全隔离不受自动 GC 影响。
- **完成条件**：S1–S3 全部落地，`pnpm check` 全绿（含新增负控与真实 Git 闭环 E2E + Gate 15 采样探针），完成首轮真实分池 GC 与 L2 还原验证，同步现态文档与 `notes/implemented/process/` 决策 Note，`vendor/dsh` 零改动。

**问题与期望结果：** 在不动 `_backlog/{issues,bugs,research}/` 活跃三池、不豁免 `suspended_*`、不碰 `notes/`、不新增第 17 条门禁与仓根目录的前提下，将 `bsimulation` 的 L0/L1/L2 归档代谢范式按本仓边界裁剪落地，把 `_backlog/_archive/` 跟踪文件从 `687` 长期压定在热窗边界内，且保持 BUG 编号单调永不回退、活引用卡自动置顶不悬空。

**当前情况：** S1–S3 已全部完成，Commit 1（`bc91bc469041aa1f849f2f494eb4a07a153ccb4e`）与首轮真实 GC 均已验证通过，具备结案归档条件。

**下一步：** 已结案归档；后续超过热窗阈值时按例行维护运行 `pnpm backlog:gc`（加 `--apply` 落盘，研究专题需显式 `--include-research`）。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 账本纯核 `checks/gates/backlog-ledger.ts` 与 Gate 15/16 接驳（单调水位线、盘上互斥、`triggers.md` 与归档 README 校核、`OFF_LIMITS_ALLOWED`） | 已落地 | Commit `bc91bc4`：`checks/gates/backlog-ledger.ts` + `checks/gates/docs-collab.ts` + `checks/gates/notes.ts` |
| S2 | `tools/maintenance/backlog-gc.ts`、`tools/maintenance/backlog-history.ts`、`package.json` 脚本、`tests/checks/backlog-metabolism.test.ts` 与 Gate 15 采样探针（Commit 1） | 已落地 | Commit `bc91bc4` 前 `pnpm check` 全绿（`84/84` 测试文件 `682/682` 用例、24 探针、`17/17` 门禁、`0` 克隆、`0` lint 告警） |
| S3 | 首轮 `pnpm backlog:gc -- --apply`、`pnpm backlog:history` L2 实测、文档同步、`notes/implemented/process/` Note 与本卡结案归档（Commit 2） | 已落地 | `epoch-001`（`parentSha=bc91bc469041`），`687 -> 185`（含 `ledger.json` 5.0 KB），L2 还原 + 幂等验证 + 终跑 `pnpm check` 全绿 |

## 落地实测（2026-12-13）

- **Commit 1 锚点**：`bc91bc469041aa1f849f2f494eb4a07a153ccb4e`
- **首轮 GC（`pnpm backlog:gc -- --apply` → `epoch-001`）**：
  - `_backlog/_archive/` 总跟踪文件：**`687 -> 185`**（含 `ledger.json` 5.0 KB，归档本卡后 `186`）
  - `fixed_bugs/`：**`523 -> 62`**（热窗 60 张 + `_backlog/triggers.md` 活引用置顶 2 张 `BUG-101`/`BUG-129`，出树 461 张 `BUG-075..559` 压缩为 4 段区间）；`fixed_bugs/README.md` **`112.1 KB -> 12 KB`**（同步补齐原漏登卡片）
  - `settled_issues/`：**`73 -> 31`**（热窗 30 张 + `_backlog/issues/README.md` 活引用置顶 `261127-v2-cabinet-epoch-cutover-plan.md`，出树 42 张，归档本卡后 `32`）；`settled_issues/README.md` **`54.5 KB -> 26 KB`**，顺手修复既有 `BUG-615` 断链笔误
  - `research/`：`27 -> 27`（均 ≤ 16 天且未传 `--include-research`）；`suspended_bugs/`、`suspended_issues/` 与 `notes/` 零改动
- **幂等与 L2 还原实测**：
  - 二次执行 `pnpm backlog:gc` 输出各池 `出树 0`；
  - `pnpm backlog:history -- --list` 正常读取 L1；`BUG-075`、`BUG-500`、`261128-repo-snr-cleanup-and-git-reshape` 均从 `[L2 epoch-001 @ bc91bc469041]` 精确还原；`BUG-101 --path-only` 命中 `[L0 working-tree]`；`BUG-9999` 正常退出 1。

## 已知与未决

- 历史 ADR 与否决边界核对（ADR 三步找法）：
  1. `docs/policy.md`（§二-5）：冻结纯文档/账本类元门禁扩张，不新增 Gate 17；所有账本校验、单调水位线、互斥与活链检查直接折进现有 Gate 15（`checks/gates/docs-collab.ts`），容量提示仅作为 `pnpm backlog:gc` 软提醒。
  2. `notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`：严禁对 `notes/` 施加按时间或篇数配额的自动归档——本卡 GC 作用域严格限定为 `_backlog/_archive/{fixed_bugs,settled_issues,research}/`，**绝对不碰 `notes/` 或 `notes/archived/`**。
  3. `checks/gates/commit-safety.ts`（Gate 11c `ROOT_DIRECTORY_OWNERS`）：不新增任何仓根目录；纯核放 `checks/gates/`，工具放 `tools/maintenance/`，账本放 `_backlog/_archive/ledger.json`。
  4. `checks/gates/notes.ts`（Gate 16d/e `OFF_LIMITS_ALLOWED`）：`notes/implemented/` 禁止指向会搬家的 `_backlog/_archive/` 具体卡片，已将 `_backlog/_archive/ledger.json` 加入 `OFF_LIMITS_ALLOWED`（与 `notes/archived/manifest.json` 同级）。
  5. `_backlog/triggers.md`（7 行）：其中 4 行指向具体归档文件（`BUG-101`、`BUG-129`、`261210-*`、`261211-*`），`_backlog/issues/README.md` 指向 `261127-v2-cabinet-epoch-cutover-plan.md`——由 `backlog:gc` 活引用置顶守卫自动保留在 L0。

## 方案与取舍

### 架构选型：L0 / L1 / L2（裁剪适配本仓 5 子池）

- **L0（工作树热面）**：`_backlog/{issues,bugs,research}/` 活跃池不动；`_backlog/_archive/{suspended_bugs,suspended_issues}/` 豁免 GC；`fixed_bugs/` 留最近 **60** 张（按 BUG 数字倒序 + 活引用置顶）；`settled_issues/` 留最近 **30** 张（按文件名倒序 + 活引用置顶）；`research/` 留归档后 **30 天内**（仅显式 `--include-research` 时出树）。各子池 `README.md` 只列 L0 盘上文件并附冷史入口。
- **L1（单一机读冷账本 `_backlog/_archive/ledger.json`）**：`version: 1`、`watermark.maxPrunedBugId`、`prunedIds`（`fixed_bugs` 闭区间压缩、`settled_issues` stem、`research` slug）与 `epochs[]`（记录切分前父提交 `parentSha`、各池数量与冷 `researchSummaries`）。不照搬 `escapeStats` 与 `coveredRedirects`（本仓无对应消费方）。
- **L2（Git 历史对象库按需直达）**：`pnpm backlog:history <id>` 先查 L0 工作树，未在盘时查 `ledger.json` 命中 `parentSha`，用 `git ls-tree` + `git show` 还原原文；常规构建/测试/门禁 100% 仅依赖 L0 + L1，对浅克隆零依赖。

### 否决的备选方案

1. **工作树内建 `_cold/` + `.rgignore`**：挡不住 GitHub、IDE、`git ls-files` 与 `fixed_bugs/README.md` 继续膨胀，未来仍需二次迁移。
2. **按月拆 `YYYY-MM/`**：本仓 523 张 bug 全产自 16 天内（跨两自然月），按月无法切分且破坏既有扁平索引结构。
3. **额外 Git Tag / Orphan 分支**：`epochs[].parentSha` 共享 packfile 且零远端 ref 污染。
4. **把 `notes/` 纳入自动 GC**：违反 `notes/` 语义留存原则与已否决禁区。

## 验收标准

- AC1（账本与单调水位线）：`_backlog/_archive/ledger.json` 具备封闭 schema 校验、`epochs` 与 `prunedIds` 一致性校验及盘上互斥校验；`watermark.maxPrunedBugId` 接入 Gate 15 守卫 `Next BUG ID` 永不回退（负测 + 采样探针证明降低或滞后必红） — **已达成**。
- AC2（GC 规则与 Fail-closed 守卫）：`pnpm backlog:gc` 默认 `--dry-run` 不写盘；按 `fixed_bugs <= 60`、`settled_issues <= 30`、`research <= 30d`（需 `--include-research`）规划，`suspended_*` 豁免；存在活文档/触发器/活跃卡相对链或反引号引用时自动置顶并报告来源；`_backlog/_archive/` 脏树时 `--apply` 拒绝执行；重复 `--apply` 幂等；重写的 `README.md` 保留既有摘要、补全漏登项且零断链 — **已达成**。
- AC3（L2 按需还原与浅克隆独立）：`pnpm backlog:history <id>` 可分别命中 L0 工作树与 L2 已出树 BUG / settled_issue / research（含多文件专题 `--file`）；`--list` 仅读 L1；`build`/`typecheck`/`test`/`verify` 零深历史依赖 — **已达成**。
- AC4（首轮落地与文档沉淀）：完成 Commit 1 后执行首轮 `pnpm backlog:gc -- --apply`，`_backlog/_archive/` 跟踪文件从 `687` 降至 `<= 220`（实测 `185`，归档本卡后 `186`），修复既有 `settled_issues/README.md` 错链；`notes/implemented/process/2026-12-13-backlog-archive-metabolism.md` 与现态文档/技能同步完成，`pnpm check` 全绿且 `vendor/dsh` 零改动 — **已达成**。
