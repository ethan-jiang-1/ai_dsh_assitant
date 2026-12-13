---
status: 已结
opened: 2026-12-14
---

# 收口卡：L1 接手体检三黄项归零（Node 24 冷启动自愈 · 四底线真绿证据 · `_dist` 溯源门禁）

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 语义自审（跨门禁与发布合同，见 `## 切片台账`）｜ 可关闭：是 ｜ 结案：2026-12-14

**问题与期望结果：** 一次 L1 只读接手体检（12 维，`full` 覆盖，`HEAD=522c857`）给出 `33/36`、开发就绪 `A`，但留了三个 2 分黄项：①第 5 维——入口文档第 0 步是 `nvm use`，而 agent 的非交互 shell 里 `nvm` 不存在（`command -v nvm` 空），预检报错的补救命令本身跑不通；②第 10 维——四条底线（静态门禁 / 真 Loader / 真行为 / tarball 装干净 profile）各有独立资产，但没有任何"当日绿"证据；③第 7 维——被跟踪的 `_dist/安装手册.md` 记着一个 16 提交前、**dirty 树**上的构建，且 `pnpm check`/`pnpm verify`/`pnpm check:ci` 都不校核它。本卡目标：三项全部收口，12 维回到全绿。

**当前情况：** 三片全部落地并取得真证据（见 `## 切片台账`）。终态：`pnpm check` 100 文件 796/796 测试 + 17/17 门禁、`pnpm e2e` 12/12 冻结旅程、`pnpm release-smoke` 真 Web profile `ACTIVE`、`pnpm upgrade-smoke` 升级/卸载/重装数据保全，全部在 Node 24 上当日跑绿；`_dist` 已在干净树上重导出（`构建工作树: clean`，落款 `e8b7371`），Gate 11d 由红转绿。

**未决问题：** 无。

**下一步：** 已结案归档；后续新体检结论按新 issue 立卡。

## 外部结果三要素

- **触发条件**：任一全新 clone（含无法加载 `nvm` 的非交互 shell）按入口文档开工；或任一维护者准备跑 `pnpm check` / `pnpm e2e` / `pnpm release-smoke` / `pnpm upgrade-smoke`；或有人准备把 `_dist/` 目录当作发布物交出去。
- **用户得到什么**：①Node 低于下界时不再需要先猜出 Node 24 的绝对路径——dev 启动链自己挑到 Node 24，挑不到才拒绝并给一条**可原样执行**的命令；②"这仓今天是绿的"有一份可粘贴的当日证据（796 测试 / 17 门禁 / 12 旅程 / 真 profile `ACTIVE` / 数据保全），而不是每人重跑一遍；③`_dist/安装手册.md` 一旦与 `packages/dsh-smart-assistant/` 的跟踪内容脱节（或记录的是 dirty 构建），`pnpm verify` 立刻红并点名该文件，发布物不会再悄悄落后。
- **完成条件**：`## 验收标准` 全绿（8 条全部有专项证据）。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/README.md` 三步找法，扫 `notes/rejected/`、`_backlog/triggers.md`。相关现行决定：①**glob 语义绕行**（`triggers.md` 第 3 行）明确"本仓绕行不补丁：`workspace-discovery` 技能 + persona 探测诚实条款"——本卡**不**把"探测诚实"代码化（体检第 1 维的观察项就地维持）；②**门禁串行执行**（`triggers.md` 末行）维持同步串行——本卡新增校核是纯函数 + 2 次 `git` 调用，不触碰该裁决；③`dist-freshness.ts:1-11` 已声明"提交身份不是门禁"——本卡不推翻，新增的是它表达不了的不变量（跟踪内容的字节，而非提交相等）。
- 第 5 维缺口属"环境邻近"：`~/.nvm/nvm.sh` 实际存在（148 KB），缺的只是非交互 shell 里没人 source 它；故修法是自愈而非换工具链。
- **实现期放弃的备选**：曾把自愈逻辑写成独立 `tools/dev/node-env.sh`，被 Gate 6 `languageDisciplineProblems` 正确拦下（非 TS 文件受 `PERMANENT_NON_TS_ALLOWLIST` 闭集约束）。放弃扩白名单，改为把逻辑并回已在白名单内的 `tools/dev/env.sh`：少一个文件、判据仍只有一处，且 `start.sh` 与 `prepare.sh`/`setup.sh` 现在 source 同一份 env。

## 方案与取舍

| 缺口 | 方案 | 为什么不是别的 |
|---|---|---|
| ① Node 24 冷启动 | `tools/dev/env.sh` 的 `node_floor_check` 先自愈：`source $NVM_DIR/nvm.sh` + `nvm use <major>` → 退而把 `~/.nvm/versions/node/v<major>*/bin` 里最高的一个前插 PATH → 仍不达标才拒绝并打印可原样执行的命令。`start.sh` 直接 source `env.sh`，把挑好的 PATH 交给 prepare/setup/build。`preinstall` 保持硬拒，文案换成能跑通的命令 | 不放松 Gate 6 / `engines.node`（旧 Node 上的结论不具代表性）；不写死 Node 24 路径（跨机器）；`preinstall` 是子进程，改不到父进程 PATH，所以只修文案 |
| ② 四底线证据 | 在 HEAD 顺序真跑 `pnpm check` / `pnpm e2e` / `pnpm release-smoke` / `pnpm upgrade-smoke`，命令与关键计数贴进本卡 | 不新建"证据门禁"：真跑证据的价值在当次，机械化会退化成"某天曾经绿"的装饰 |
| ③ `_dist` 溯源 | `checks/gates/commit-safety.ts` 新增纯函数 `releaseManualProvenanceProblems`，接进 Gate 11d；判据 = 手册在 git 中则落款提交必须是 HEAD 祖先 + `构建工作树: clean` + `git diff <sha>..HEAD -- packages/dsh-smart-assistant` 为空；随后干净树重跑 `pnpm export-dist` | 不做字节级校核（`dist-freshness` 已做，且干净 clone 无 tarball 可校）；不做"提交 == HEAD"（docs-only 提交不该红，手册 `:19` 的原意保留，只是从散文变成机械判据） |

## 切片台账

| 切片 | 状态 | 关键证据与跨对话交接备忘 |
|---|---|---|
| **S1：Node 24 冷启动自愈** | 已完成 | 落点 `tools/dev/env.sh`（`node_floor_check` 自愈 + `_assistant_node_*` 助手）、`tools/dev/start.sh`（source env.sh）、`package.json`(`preinstall` 文案)、`README.md:15`、`AGENTS.md:53`、新 `tests/checks/node-env.test.ts`。真跑：三臂实测 —— 假 Node 22 + 假 Node 24 候选 → `NODE=v24.10.0 ADOPTED=…`；假 Node 22 + 空 `NVM_DIR` → `rc=1` 且打印 `source "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm use 24`；真 Node 24 → 静默 no-op。`node-env.test.ts` 4/4；`pnpm typecheck` 5/5。**端到端补证（同日）**：把一个只有 `node v22.23.5`、`command -v nvm` 为空的 shell（PATH 只留 node22 + `pnpm` 垫片 + `/usr/bin`）直接跑 `pnpm start` → 自愈后 **9.7s 走到 preflight 绿并交出 URL**（`pluginInventory: 153/212 active, cabinet-host & cabinet-roster ACTIVE`），全程零手工前置；实例已 `kill -TERM` 收掉。负例抓到实缺陷：`engines.node` 是 `>=24.9.0`，未剥前缀时 awk 把 `>=24` 当 0 → Node 22 被判达标，现由 refuse 用例永久看守。 |
| **S2：`_dist` 溯源门禁 + 干净树重导出** | 已完成 | 落点 `checks/gates/commit-safety.ts`（`RELEASE_MANUAL_PATH` / `recordedReleaseCommit` / `releaseManualProvenanceProblems`）、`checks/verify/run.ts`（Gate 11d 接线，git 事实由 runner 注入，core 保持纯）、`checks/verify/verify-checks.ts`（barrel 只导出被接线的 core）、`tests/checks/v2-gates.test.ts`（6 个正负控）、`docs/policy.md` Gate 11 行、`checks/gates/README.md`。**门禁先见红**：接线后对旧手册实跑 → 红并点名 51 个漂移文件 + `构建工作树: dirty`；重导出后转绿。`pnpm export-dist` 18/18（55 entries、13 skills、18 concrete peers、`engines.dsh` 兼容矩阵、handoff scan clean），手册落款 `e8b7371008f2…`、`构建工作树: clean`。 |
| **S3：四底线当日绿证据（Node v24.23.0）** | 已完成 | ①`pnpm check` → **100 文件 796/796 测试**（checks=28 spec=69 e2e=2 live=1，64.8s）+ **17/17 门禁**（含 wiring）；build 双端、`typecheck` 5/5、`lint`、`dup` 全绿。②真 Loader / 装包：`pnpm release-smoke` → 55 files tarball、`engines.dsh` 不兼容拒绝、干净 headless profile install、干净 web profile 三档预设 + `cabinet-host` + `cabinet-roster`、**live web profile `ACTIVE`（`/api/cabinet.state ok=true, seats=4`）**、卸载保 26 个 cabinet 文件、profile patch 覆盖默认档。③真行为：`pnpm e2e` → **12/12 冻结旅程**，`consoleProblems=0 exceptions=0 failedRequests=0 assistantCalls=7 activeSessions=4`。④数据保全：`pnpm upgrade-smoke` → 升级后 cabinet 数据存活、卸载保留、重装恢复预设、Settings 选档按文档保留、`bootstrap --cleanup-legacy` 清掉悬挂选择。 |

## 验收标准

1. 在 `command -v nvm` 为空的 shell 里，`pnpm start` 不需要任何手工前置即走到 preflight；`bash tools/dev/prepare.sh` 同样自愈；拿不到 Node 24 时退出码非零且 stderr 给出一条**原样执行可成功**的命令。→ **S1 三臂实测**（见台账）。
2. `pnpm install` 在 Node 22 上仍硬拒（不静默降级），报错文案里那条命令在非交互 shell 中可原样执行。→ 真 Node 22.23.5 跑 `preinstall` → `exit=1` 并打印 `. /Users/bowhead/.nvm/nvm.sh && nvm use`。
3. `node-env` 有正/负两个用例：假 Node 22 被拒、假 Node 24 被采纳。→ `tests/checks/node-env.test.ts` 4/4（含"已达标则零动作"）。
4. `_dist/安装手册.md` 落款提交是 HEAD 祖先、`构建工作树: clean`、`packages/dsh-smart-assistant` 自该提交起零改动。→ 重导出后 Gate 11 绿。
5. 故意把落款改成旧提交后 `pnpm verify` 必红并点名 `_dist/安装手册.md`。→ 接线当天对旧手册（51 处漂移 + dirty）实测红。
6. `pnpm check` 在 HEAD 全绿（`typecheck`/`lint`/`dup`/`test`/`verify` 17 项）。→ 796/796 + 17/17。
7. `pnpm e2e` 12 条冻结旅程全绿；`pnpm release-smoke`、`pnpm upgrade-smoke` 全绿。→ 12/12、passed、passed。
8. 三片各落一个提交锚点，只 `git add` 本次改动路径。→ `e8b7371`(S1) · `d0621f1`(S2) · 本卡归档提交(S3)。
