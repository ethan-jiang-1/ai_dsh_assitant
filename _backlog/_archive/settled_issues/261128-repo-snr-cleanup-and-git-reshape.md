---
status: 已结
opened: 2026-11-28
---

# 计划卡：全仓高信噪比清洗与 Git 历史 16 步模块重塑

> 立卡：2026-11-28 ｜ 结案：2026-11-28 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 全仓 112 份 Markdown 相对断链扫描（78 → 0）+ 244 份活跃文件过期引用扫描（0 命中）+ 密码学树等值校验（`05655905`）+ 重塑后 `master` 全量 `pnpm check`（53/53 测试、17/17 门禁）全绿

**问题与期望结果：** 经全仓逐文件盘点（115 份 Markdown 断链扫描 + 全部脚本/技能/Git 引用普查），仓库在完成 V2 架构定案后仍存在两类信噪比（SNR）退化：① 跟踪树残留 78 处相对断链与陈旧 V1 引用/空壳目录；② 本地 Git 历史堆积 1,612 个碎片提交、5 条废弃分支与 14 个未发布旧标签。
**核心原则（保骨架、留示范、保探针、净断链、清僵尸）**：完整保留并修净 `_backlog/` 治理框架、261127/261128 V2 示范、`notes/AGENTS.md` + `notes/README.md §〇`、`.agents/skills/` 全部 6 份工程技能以及 `probes/cdp/` 全部 6 个探针脚本（含自托管服务起停辅助 `probe-service.mjs`）；原地清洗 2 篇现行 V2 笔记（零入链扰动）；仅清除 2 篇满篇断链的 V1 废稿与 0 夹具顶层空壳 `snapshots/`；并通过零工作区触碰的纯 Git Plumbing 将本地历史安全重塑为 **15 条纯净模块提交 + 本结案提交（共 16 条）**。
**最终结论：** 全部 S0–S3 切片验收通过并归档；离线冷备 `runtime/tmp/git-backup/pre-squash-2026-11-28.bundle`（14 MB）完好保留；远端 `origin` 未被擅自改写。

---

## 一、范围与红线（保什么 / 修什么 / 删什么 / 绝不碰什么）

### 已完成范围

1. **S1 · 内容高信噪比清洗**：
   - **`_backlog/`**：完整保留 [`_backlog/AGENTS.md`](../../AGENTS.md)、[`_backlog/README.md`](../../README.md)、[`issues/`](../../issues/README.md) / [`bugs/`](../../bugs/README.md) / [`research/`](../../research/README.md) 规范、[`_backlog/methods/`](../../methods/README.md) 全部 10 份方法卡、[`_backlog/triggers.md`](../../triggers.md) 机制及 V2 示范 [`261127-v2-cabinet-epoch-cutover-plan.md`](261127-v2-cabinet-epoch-cutover-plan.md) / [`261127-personal-agent-ecosystem-diagnosis/`](../research/261127-personal-agent-ecosystem-diagnosis/README.md) / [`261128-v2-cabinet-ui-ux-evaluation/`](../../research/261128-v2-cabinet-ui-ux-evaluation/README.md)；清理 `triggers.md` 17 条死行（留 2 条现行有效触发器）；补齐 `_archive/{suspended_issues,fixed_bugs,suspended_bugs}/README.md` 消除 10 处断链；修复 `issues/README.md` 2 处死范例链与 `261127` 归档调研 14 处目录位移断链；校准 `methods/` 全部 5 处 V1 命令/合同漂移。
   - **`notes/`**：删除 2 篇满篇断链的 V1 废稿（`2026-10-01-real-use-first.md`、`2026-11-01-startup-paths.md`）；在 `notes/README.md` 补齐 `§〇 留存四判据` 与 `§一/§二` 结构（对齐全仓 5 处 `§〇` 引用）；保留 `notes/AGENTS.md` 与四目录结构；原地清洗 `2026-11-28-v2-cabinet-epoch-cutover.md` 与 `2026-11-27-v1-pivot.md`（去除失效 Tag 考古口令，完整保留架构依据、4 条 DSH 跨版本护栏、`tsdown` OOM 负知识与 5 条防复犯反模式）。
   - **`.agents/skills/`**：全部 6 份工程技能完整保留并逐篇校准至 V2 现状（零死路径、零旧命令）。
   - **`probes/cdp/`**：全部 6 个探针脚本完整保留（含 `probe-service.mjs` 自托管隔离 Web 服务起停辅助），刷新其中旧 V1 探针名与陈旧注释。
   - **`docs/`、入口文档、脚本注释与空壳 `snapshots/`**：`docs/decisions.md` 收敛为现行 `V2-D1..V2-D7`；修净 `docs/architecture.md`、`docs/contracts/security.md`、`docs/policy.md`、`AGENTS.md`、`README.md`、`vendor/README.md` 及 `tools/` / `checks/release/` / `.gitignore` 陈旧注释；移除 0 夹具顶层空壳 `snapshots/` 并清理全部 4 处入链。

2. **S2 · 本地 Git 历史纯 Plumbing 15 步模块重塑**：
   - 使用临时 `GIT_INDEX_FILE` + `git update-index --index-info` + `git write-tree` + `git commit-tree`（零工作区触碰）构造 15 条纯净活子系统提交（`452ff016` → `a230a16a`），密码学断言 `newTip^{tree} === CLEAN_HEAD^{tree}`（`05655905947ecd2540dc445975865672ed7b0cc4`）、`git diff` 为 0 字节、`vendor/dsh` gitlink（`160000 b830ec950faba0a46dda564be3e2d854afed94f1`）与符号链接（`120000`）原样保留；
   - 清理 5 条废弃本地分支、14 个未发布本地旧标签与临时 refs，执行 `git reflog expire` + `git gc --prune=now`（`.git/objects` 净降至 `14M`，未触碰 `.git/modules/` 与 `.git/cursor/`）。

3. **S3 · 终态全量复核与本卡归档（Commit #16）**：
   - 重塑后的 15-commit `master`（`a230a16a`）全量重跑 `pnpm check` 全绿，随后本卡带真实证据归档为第 16 条诚实结案提交。

### 遵守的红线
- 未删减 `_backlog/` 治理框架、261127/261128 V2 示范、6 份 `.agents/skills/` 或 `probes/cdp/` 6 脚本；
- 未改动 `packages/cabinet-core/src/**`、`packages/dsh-smart-assistant/src/**` 业务逻辑与 `tests/**` 断言；
- 未触碰 `vendor/dsh/`、`.git/modules/`、`.git/cursor/`、`runtime/harness-home/` 或远端 `origin`。

---

## 二、安全护栏与一键回滚命令

- 离线冷备：`runtime/tmp/git-backup/pre-squash-2026-11-28.bundle`（14 MB，含手术前全部 1,612 提交、6 分支、14 标签，已实测还原至 `d0917ee7`）。
- 随时回滚命令：
  ```sh
  git fetch runtime/tmp/git-backup/pre-squash-2026-11-28.bundle 'refs/heads/*:refs/tmp-restore/heads/*' 'refs/tags/*:refs/tags/*' --force
  git checkout -B master refs/tmp-restore/heads/master
  ```

---

## 三、验收标准与最终实证

| # | 验收项 | 实测结果 | 判定 |
|---|---|---|---|
| A1 | 全仓相对链接 **0 断链** | 脚本扫描全部 112 份 Markdown（含 `_backlog/`、`notes/`、`.agents/skills/`、`docs/`）：**78 → 0 断链** | 通过 |
| A2 | 活跃面零陈旧 V1 引用与空壳清理 | 扫描 244 份活跃文件对失效命令/路径/Tag 口令返回 **0 命中**；2 篇 V1 废稿与空壳 `snapshots/` 已移除 | 通过 |
| A3 | 框架、V2 示范与探针底座完整保留 | `_backlog/` 治理框架、261127/261128 V2 示范、`notes/AGENTS.md`、6 份 `.agents/skills/`、6 份 `probes/cdp/` 脚本全部保留且 0 断链 | 通过 |
| A4 | Git 历史结构与密码学树等值 | S2 落点 `a230a16a`（15 提交）`tree = 05655905947ecd2540dc445975865672ed7b0cc4` 与 S1 `CLEAN_HEAD` 完全相等；本卡结案后总计 **16 提交**；本地仅留 `master` 与 0 旧标签；`vendor/dsh` 干净钉在 `dsh-v0.2.1-rc.5` | 通过 |
| A5 | 全量门禁与测试绿灯 | 重塑后 `master`（`a230a16a`）实跑 `pnpm check`：**4/4 `tsconfig` 0 错、14/14 套件（53/53 用例）全过、17/17 门禁全过**；本卡归档后复跑 `pnpm verify` **17/17 过** | 通过 |
| A6 | 安全兜底有效 | 14 MB `.bundle` 冷备完好留存，远端 `origin` 未被改写 | 通过 |

---

## 四、切片台账

| 切片 | 内容 | 状态 | 验证证据 |
|---|---|---|---|
| **S0** | 冷备验证 + 基线回正至 `d0917ee7` + 立本计划卡 | 已完成 | `pre-squash-2026-11-28.bundle`（14 MB）实测还原 `d0917ee7`（1,612 commits, 14 tags） |
| **S1** | 全仓高信噪比清洗（保框架/示范/探针 + 修 78 处断链 + 清 V1 废稿/空壳） | 已完成 | 112 份 `.md` 0 断链；244 活跃文件 0 过期引用；`pnpm check` 53/53 测试 + 17/17 门禁全绿；提交 `b074523f`（tree `05655905`） |
| **S2** | 纯 Plumbing 重塑 15 个纯净模块提交 + 树哈希等值校验 + 清理旧分支/旧标签与 `git gc` | 已完成 | `452ff016..a230a16a`（15 commits），`newTip^{tree} === CLEAN_HEAD^{tree}`（`05655905`），`.git/objects` 降至 `14M`，`vendor/dsh` 完好 |
| **S3** | 新 `master` 全量 `pnpm check` 复核 + 本卡带实证归档（Commit #16） | 已完成 | `a230a16a` 上 `pnpm check` 4/4 `tsconfig` 0 错 / 53/53 测试 / 17/17 门禁全绿；本卡归档至 `settled_issues/` 后 112 份 `.md` 0 断链 + `pnpm verify` 17/17 绿 |
