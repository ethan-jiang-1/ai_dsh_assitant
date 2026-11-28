---
status: 待落地
opened: 2026-11-28
---

# 计划卡：全仓高信噪比清洗与 Git 历史 16 步模块重塑

> 立卡：2026-11-28 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否 ｜ 授权：Owner 2026-11-28 委托按全量引链与探针核验结论实施

**问题与期望结果：** 经全仓逐文件盘点（115 份 Markdown 断链扫描 + 全部脚本/技能/Git 引用普查），当前存在两类明确的信噪比（SNR）退化：
1. **跟踪树残留 78 处相对断链与陈旧 V1 引用**：含 `notes/rejected/` 2 篇满篇死链的 V1 废稿（28 处断链）、`_backlog/triggers.md` 17/19 死行（19 处断链）、`_backlog/_archive/research/261127-*` 归档位移 14 处断链、3 个空归档池缺失 `README.md`（10 处断链）、`_backlog/issues/README.md` 2 处死范例链、`_backlog/methods/` 与 `.agents/skills/` 过期 V1 命令/路径、`docs/decisions.md` 过时 V1 `D1–D39` 折叠表、0 夹具顶层空壳 `snapshots/`，以及脚本注释中的陈旧路径；
2. **Git 历史碎片过载**：本地堆积 1,612 个碎片提交、5 条废弃分支与 14 个未发布旧标签。

**核心原则（保骨架、留示范、保探针、净断链、清僵尸）**：
- **保留并修净**：`_backlog/` 治理框架（`AGENTS.md`、`methods/` 10 份、`triggers.md` 机制与 261127/261128 V2 示范）、`notes/AGENTS.md` 与 `notes/README.md §〇`、`.agents/skills/` 全部 6 份工程技能，以及 **`probes/cdp/` 全部 6 个探针脚本（含自托管服务起停辅助 `probe-service.mjs`）**；
- **原地清洗 2 篇现行 V2 笔记**（保留文件名，零入链扰动，仅去失效 Tag 考古口令）；
- **删除纯死资产**：2 篇满篇断链的 V1 废稿（`2026-10-01-real-use-first.md`、`2026-11-01-startup-paths.md`）与 0 夹具顶层空壳 `snapshots/`（同步清理全部 4 处入链）；
- **安全重塑 Git 历史**：纯 Plumbing 零工作区触碰构造 **15 个纯净模块提交** + S3 全量复核后本卡带真证据归档为 **第 16 条诚实结案提交**。

**当前情况：** 已获 Owner 授权实施；冷备 `runtime/tmp/git-backup/pre-squash-2026-11-28.bundle`（14 MB）实测还原可用；全仓引链与探针核验完成，正执行 S1 内容清洗。
**未决问题：** 远端 `origin` 同步默认不自动推送，待 S3 验收报告交付后由 Owner 决定是否推送。
**下一步：** 执行 S1（全仓清洗 + 0 断链校验 + `pnpm check`）→ S2（15 步模块重塑 + 树等值校验 + `git gc`）→ S3（复核 + 本卡带真证据归档为 Commit #16）。

---

## 一、范围与红线（保什么 / 修什么 / 删什么 / 绝不碰什么）

### 本卡要做

#### S1 · 内容高信噪比清洗（常规提交，先跑满 0 断链 + `pnpm check` 绿灯）

1. **`_backlog/`（保留完整治理框架与 V2 示范，专修 50 处断链与 V1 漂移）**：
   - 保留 [`_backlog/AGENTS.md`](../AGENTS.md)、[`_backlog/README.md`](../README.md)、[`issues/`](README.md) / [`bugs/`](../bugs/README.md) / [`research/`](../research/README.md) 规范、[`_backlog/methods/`](../methods/README.md) 全部 10 份方法卡、[`_backlog/triggers.md`](../triggers.md) 机制、V2 示范 [`261127-v2-cabinet-epoch-cutover-plan.md`](../_archive/settled_issues/261127-v2-cabinet-epoch-cutover-plan.md) / [`261127-personal-agent-ecosystem-diagnosis/`](../_archive/research/261127-personal-agent-ecosystem-diagnosis/README.md) / [`261128-v2-cabinet-ui-ux-evaluation/`](../research/261128-v2-cabinet-ui-ux-evaluation/README.md)；
   - 清理 `triggers.md` 17 条死行（留 2 条现行有效触发器与干净表头）；补齐 `_archive/{suspended_issues,fixed_bugs,suspended_bugs}/README.md` 消除 10 处断链；修复 `issues/README.md` 2 处死范例链接；修复 `261127-personal-agent-ecosystem-diagnosis/` 14 处归档位移断链；对齐 `methods/` 中 `requirements-elicitation.md`、`validation-evidence.md`、`validation-design.md`、`bug-to-fix.md`、`methods/README.md` 的 V2 合同/命令/测试面；清理 `_archive/README.md` 与 `settled_issues/README.md` 过时 Tag 考古口令。
2. **`notes/`（保留收件框架与四目录，原地清洗 2 篇 V2 笔记，删 2 篇 V1 废稿）**：
   - 删除 `notes/rejected/2026-10-01-real-use-first.md`（20 处断链）与 `notes/rejected/2026-11-01-startup-paths.md`（8 处断链）；
   - 在 `notes/README.md` 补齐 `§〇 留存四判据` 与 `§一/§二` 结构（同步对齐 `notes/AGENTS.md`、`_backlog/` 与 `.agents/skills/` 全部 5 处 `§〇` 引用），清理各子 README 的过时 Tag 考古口令；
   - 原地清洗 `notes/implemented/2026-11-28-v2-cabinet-epoch-cutover.md` 与 `notes/rejected/2026-11-27-v1-pivot.md`（保留文件名零入链扰动，去除失效的 `git show archive/...` 命令，完整保留架构依据、4 条 DSH 跨版本护栏、`tsdown` OOM 负知识与 5 条防复犯反模式）。
3. **`.agents/skills/`（全部 6 份保留并校准至 V2 现状）**：
   - 修复 `client-ui-contribution`、`dev-startup`、`pre-push-evidence`、`repo-live-probe`、`semantic-drift-audit`、`note-archive-judgment` 中所有失效路径、旧命令与过期章节引用。
4. **`probes/cdp/`（全部 6 个脚本完整保留并刷新至 V2）**：
   - 保留 `probe-service.mjs`（自托管隔离 Web 服务起停辅助，供日常临时 CDP 探针复用），将其 V1 探针名/PID 注册表更新为通用 V2 默认值；同步刷新 `cdp-driver.mjs`、`probe-utils.mjs`、`webui-shots.mjs` 中的陈旧路径注释。
5. **`docs/`、入口文档、脚本注释与空壳 `snapshots/`**：
   - `docs/decisions.md` 删过时 V1 `D1–D39` 折叠表收敛为 `D1–D7`；修 `docs/architecture.md`（`953 行` → `<1,000 行`）与 `docs/contracts/security.md`（`shared/conflicts.json`）；清除 `AGENTS.md`、`README.md`、`docs/README.md`、`docs/policy.md`、`vendor/README.md` 中的过时 Tag 考古口令；
   - 删除 0 夹具顶层空壳 `snapshots/`（`AGENTS.md`、`README.md`）并同步清理 `.gitignore`、`webui-shots.mjs`、`validation-design.md`、`validation-evidence.md` 4 处入链；
   - 修复 `tools/dev/start.sh:22`、`tools/dev/dsh.mjs:25`、`tools/dev/ensure-build.mjs:33`、`tools/maintenance/repair-vendor-artifacts.mjs:6`、`checks/release/install-parity.mjs:13-14` 的陈旧注释。

#### S2 · 本地 Git 历史安全重塑为 15 个纯净模块提交（零工作区触碰）

- 采用纯 Git Plumbing（临时 `GIT_INDEX_FILE` + `git update-index --index-info` + `git write-tree` + `git commit-tree`），从 S1 验收通过后的 `CLEAN_HEAD` 树严格分区构造 **15 条无 V1 死代码的活子系统提交**：
  1. `chore: initialize workspace, TypeScript/Vitest config, and vendor/dsh submodule pin`（根配置 + `vendor/`）
  2. `chore(dev): add dual-home isolated dev harness, build generator, and maintenance tooling`（`tools/`）
  3. `chore(probes): add headless Chrome CDP driver, service launcher, preflight, and screenshot probes`（`probes/`）
  4. `chore(checks): add 16 precision verification gates, test runner, and release smoke harness`（`checks/` + `tests/checks/`）
  5. `feat(core/safety): add SafeBoundaryFs, branded paths, strict parsers, atomic writes, and chaos tests`
  6. `feat(core/verify): add DeliverableReader, arithmetic/citation/memo gates, and document extractor`
  7. `feat(core/roster): add declarative seat manifest, safe clone, desk validation, and 6-step rotation`
  8. `feat(core/brain): add Markdown file brain, CJK recall, 200-line guard, and conflict freeze queue`
  9. `feat(core/ifc): add sync hard-guard, taint tracking, write approver, audit trail, and offline calc`
  10. `feat(presets): add three-tier capability presets, 12 curated executive skills, and 4-seat seeds`
  11. `feat(host): add cabinet-host and web-only cabinet-roster adapters with authenticated /api/cabinet.* routes`
  12. `feat(client): add native DSH sidebar slots, Cabinet panel, and SourceLinkedReader (<1,000 LOC)`
  13. `feat(release): add standalone bootstrap installer, release verification pin, and install handbook`
  14. `docs: add architecture, contracts, decisions (D1-D7), guides, notes, backlog governance, and maintainer skills`
  15. `docs(research): add cabinet UI/UX interactive prototype and live CDP E2E audit`
- 清理本地 5 条废弃分支、14 个旧标签与残留 `refs/dsh-worktree/*`，执行 `git reflog expire` + `git gc --prune=now`。

#### S3 · 新 `master` 全量复核与本卡诚实结案（Commit #16）

- 在重塑后的 15-commit `master` 上完整重跑 `pnpm check` 与全仓 0 断链扫描；
- 回填真实证据与提交哈希，将本卡翻为 `status: 已结` / `可关闭：是` 并 `git mv` 归档至 `_backlog/_archive/settled_issues/261128-repo-snr-cleanup-and-git-reshape.md`，作为 **第 16 条诚实结案提交**，再跑 `pnpm verify` 确认终态全绿；
- 默认不动远端 `origin`。

### 绝不触碰的红线
- 绝不删除 `_backlog/` 治理框架、261127/261128 V2 示范资产、6 份 `.agents/skills/` 或 `probes/cdp/` 6 个探针脚本；
- 绝不修改 `packages/cabinet-core/src/**`、`packages/dsh-smart-assistant/src/**` 业务逻辑与 `tests/**` 行为断言；
- 绝不修改或清空工作区 `vendor/dsh/`、`.git/modules/`、`.git/cursor/` 或 `runtime/harness-home/`；
- 绝不使用 `git checkout --orphan` + `git rm -rf` 破坏工作树；
- 绝不在未获显式授权前对 `origin` 做任何 push 或删 tag。

---

## 二、安全护栏与无损回滚方案

1. **冷备已就位且已实战验通**：`runtime/tmp/git-backup/pre-squash-2026-11-28.bundle`（14 MB，含全部 1,612 提交、6 分支、14 标签，`git bundle verify` 通过且已实测完整恢复至 `d0917ee7`）。
2. **两阶段隔离**：S1 未通过「全仓 0 断链 + `pnpm check` 绿灯」绝不进入 S2。
3. **严格分区 + 密码学树等值铁门**：断言 `unmatched=0`、`multiMatched=0`、`newTip^{tree} === CLEAN_HEAD^{tree}`、`git diff` 0 字节且 `vendor/dsh` 保持 `160000 commit b830ec950faba0a46dda564be3e2d854afed94f1`。
4. **随时一键回滚命令**（经实测验证）：
   ```sh
   git fetch runtime/tmp/git-backup/pre-squash-2026-11-28.bundle 'refs/heads/*:refs/tmp-restore/heads/*' 'refs/tags/*:refs/tags/*' --force
   git checkout -B master refs/tmp-restore/heads/master
   ```

---

## 三、验收标准

| # | 验收项 | 客观判定命令与通过线 |
|---|---|---|
| A1 | 全仓相对链接 **0 断链** | 脚本扫描全仓所有跟踪 `.md`（含 `_backlog/`、`notes/`、`.agents/skills/`、`docs/`），相对断链数 **78 → 0** |
| A2 | 活跃面零陈旧 V1 引用与空壳清理 | 活跃目录（除只读历史归档 `_backlog/_archive/` 与 `tests/checks/` 门禁单测夹具）对失效命令/死路径/过期 Tag 考古口令返回 **0 命中**；2 篇 V1 废稿与空壳 `snapshots/` 已移除 |
| A3 | 治理框架、V2 示范与探针底座完整保留 | `_backlog/{AGENTS.md,README.md,methods/,triggers.md,_archive/}`、`notes/AGENTS.md`、`.agents/skills/` 6 份、`probes/cdp/` 6 脚本与 261127/261128 V2 示范完整留存且 0 断链 |
| A4 | Git 历史结构与树等值 | S2 落点 `15` 提交满足 `newTip^{tree} === CLEAN_HEAD^{tree}`；S3 本卡结案后总提交 `16` 条；本地仅剩 `master` 分支与 `0` 旧标签；`vendor/dsh` 干净钉在 `dsh-v0.2.1-rc.5` |
| A5 | 全量自动化门禁与测试绿灯 | 最终 `master` 实跑 `pnpm check`：**4 份 `tsconfig` 0 错、14/14 测试套件（53 用例）全过、17/17 门禁全过**、`git status --short` 为空 |
| A6 | 安全兜底有效 | 离线 `.bundle` 保留于 `runtime/tmp/git-backup/`，远端 `origin` 未被擅自改写 |

---

## 四、切片台账

| 切片 | 内容 | 状态 | 验证证据 |
|---|---|---|---|
| **S0** | 冷备验证 + 基线回正至 `d0917ee7` + 立本计划卡 | 已完成 | `pre-squash-2026-11-28.bundle` 实测还原 `d0917ee7`（1,612 commits, 14 tags） |
| **S1** | 全仓高信噪比清洗（保框架/探针 + 修 78 处断链 + 清 V1 废稿/空壳）+ 0 断链扫描 + `pnpm check` | 进行中 | — |
| **S2** | 纯 Plumbing 重塑 15 个纯净模块提交 + 树哈希等值校验 + 清理旧分支/旧标签与 `git gc` | 待执行 | — |
| **S3** | 新 `master` 全量 `pnpm check` 复核 + 本卡带实证归档（Commit #16） | 待执行 | — |
