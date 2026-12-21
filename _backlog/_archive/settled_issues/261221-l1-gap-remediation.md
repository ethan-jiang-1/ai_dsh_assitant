---
status: 已结
opened: 2026-12-21
---

# 收口：L1 三黄归零 —— npm pack 硬闸、计数单源、四底线证据

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `a4d600d` 全量 `pnpm check:ci` 绿（1214/1214、17/17、12/12 journeys、walk、pack-parity、release-smoke、upgrade-smoke）；`origin/master` 已追平；`vendor/dsh` 零改动 ｜ 结案：2026-12-21
> 授权：用户本轮点名（2026-12-21：「好的，你知道GAP了就弥补这些GAP吧，set up一个goal来修理发现的问题，直到所有的维度回到绿色」）。

## 外部结果三要素

- **触发**：2026-12-21 L1 只读体检给出 33/36，三项 2 分黄项为 #2 包契约与分发（`npm pack` 可产出未改写 `workspace:` peer 的坏包）、#7 单一事实源（活跃文档手写 21/945 与实测 22/1201 漂移）、#10 门禁与证据路由（真实 Loader、浏览器、clean-profile 安装未复跑）。同时当前 `master` 领先 `origin/master` 47 个提交。
- **用户得到**：普通 `npm pack` 在源头被明确硬拒且不影响官方 `pnpm export-dist`/`pack-parity`；活跃文档不再手写会腐烂的计数；当前 HEAD 有可复跑的 typecheck、真实 Loader/ACTIVE、浏览器 journeys 与 clean-profile 安装四条独立证据；当前树对 fresh clone 可达。
- **完成条件**：验收标准全部绿，四条独立证据留在卡内，`vendor/dsh` 零改动，工作树 clean，当前提交已推送，卡片归档。

## 当前情况

2026-12-21 收口：只读体检的 33/36 三黄（#2 / #7 / #10）已全部修复。`9cf784f` 落地 npm pack 硬闸与计数清理，`a4d600d` 刷新 `_dist/安装手册.md` 并记录新 tarball；当前 `HEAD` 已推送，`origin/master` 与本地一致。`vendor/dsh` 仍钉在 `dsh-v0.3.0-rc.4@22a53e17` 且 clean。

## 已知与未决

- **ADR 三步已过**：已读 `docs/contracts/{product,security,data-model}.md`、`docs/testing.md`、`docs/policy.md`、`docs/reference/commands.md`、`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md` 与 `_backlog/triggers.md`。不新增散文数字正则门禁（已否决）；`vendor/dsh` 绝对只读；不放松安全与 `ui-sidebar` 约束。
- **既有取舍**：`261209-l1-three-yellows-remediation` 曾选择「不拦 `npm pack`，只在 README/手册明说不可安装」，理由是直接拦会破坏 `pack-parity` 的 npm 文件清单探头。本卡改为 **仅对 npm 且未显式设置 `DSH_ALLOW_NPM_PACK=1` 时拒绝**，保留 parity 探头。
- **未决**：无。保留观察：首次 `pnpm check:ci` 在满载后的 J6 委派菜单 10s wait 超时；独立 `pnpm cdp:journeys` 复跑 12/12 通过，随后同一 `a4d600d` 的全量 `pnpm check:ci` 全绿。本轮未改 UI/探针，不把这次负载抖动写成产品红项。

## 方案与取舍

1. **npm pack 硬闸**：把 `prepack` 的临时守卫接到 `checks/release/npm-pack-guard.ts`（纯函数 + CLI）；它读取 `npm_config_user_agent`，只在 npm 调用且没有显式 bypass 时拒绝。`pack-parity` 的 npm 探头显式传 `DSH_ALLOW_NPM_PACK=1`；`pnpm pack`/`pnpm export-dist` 不受影响。补 checks lane 红绿负例，并验证真实 `npm pack --dry-run` 与 bypass 行为。
2. **计数单源**：删除 `docs/architecture.md`、`docs/guides/companion-extension-cookbook.md` 与 `executive-shell.patch.yml` 头部的手写 21，改为指向 `executive-shell.patch.yml` 全量行；`docs/reference/commands.md` 删除 945 字样，改为“Vitest 全量”。不加计数正则门。
3. **四底线证据**：在一次性 clone（或等价隔离树）的当前提交上跑 `pnpm check:ci`，至少留下 typecheck、`cabinet-composition.spec.ts` 的真实 Loader/ACTIVE、`pnpm cdp:journeys`、`pnpm release-smoke` 四条独立证据；失败按真实红修，不跳过。
4. **可达交接**：提交并推送 `master`，记录远端 SHA；在推送后对同一 SHA 复跑关键证据或确认 CI 结果。
5. **收口**：刷新 `_dist`（若随包输入变化）、`dist-freshness`、归档本卡并更新两边索引。

### 不做的事

- 不改 `vendor/dsh`，不调 pin，不引入第三方依赖；
- 不新增散文数字正则门或重型测试框架；
- 不以 `.skip`、弱化断言、盲刷快照或绕过 CI 换取绿色；
- 不删除 64 个既有 `roundN-*` 测试文件（本轮不清理无关资产）。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---:|---|---|---|---|---|---|
| 1 | `npm pack` 在源头明确拒绝未改写 `workspace:` 的坏包，官方打包路径保持绿 | 门禁/发布 | `packages/dsh-smart-assistant/package.json`、`checks/release/npm-pack-guard.ts`、`checks/release/pack-parity.ts` | 普通 `npm pack` 非零并点名 `pnpm export-dist`；`DSH_ALLOW_NPM_PACK=1 npm pack` 与 `pnpm pack-parity` 仍绿；`pnpm export-dist`/`dist-freshness` 绿 | 去掉守卫或 npm 不带 bypass → 红；官方路径被误伤 → 红 | 守卫单测 + 真实 `npm pack` 红/绿记录 |
| 2 | 活跃文档不再手写会腐烂的 21/945 计数 | 文档/SSOT | `docs/architecture.md`、`docs/guides/companion-extension-cookbook.md`、`docs/reference/commands.md`、`executive-shell.patch.yml` | `rg -n '21 条|945 条'` 在活跃文档/源码无命中；文档指向源文件/命令 | 再手写数字 → 复查变红 | `verify --gate 8,13,16` |
| 3 | 当前 HEAD 四底线有独立真证据 | 证据 | 一次性 clone 的当前提交；typecheck、真实 Loader/ACTIVE、`cdp:journeys`、`release-smoke` | 四条各有日志与 exit 0；`release-smoke` 含 clean profile 安装与 ACTIVE；记录 commit/时间 | 任一条红 → 不关；缺 Chrome/写权限 → 记 `BLOCKED` | 本卡切片台账 |
| 4 | 当前交接树可从远端 fresh clone 复现 | 交接 | `git rev-list --left-right --count origin/master...HEAD` | 推送后为 `0 0`，远端 SHA 与本地一致；关键证据在远端 SHA 可追溯 | 仍 ahead 或远端不可达 → 不关 | `git` 输出 + CI/证据记录 |
| 5 | 收口完整且不破仓库门禁 | 治理 | `_dist`、本卡、`_backlog/issues/README.md`、归档索引 | `pnpm verify` 17/17；`dist-freshness` 绿；卡片归档且活跃索引清零；`git status` clean | Gate 15/11d 红 → 修到绿 | 最终门禁输出 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 立卡与 ADR 三步 | 已完成 | 本卡；`_backlog/issues/README.md` 登记；已核对 rejected note 与 triggers |
| S1 npm pack 硬闸 + 负例 + parity 适配 | 已完成 | `9cf784f`：`checks/release/npm-pack-guard.ts` + `tests/checks/npm-pack-guard.test.ts`（4/4）；真实 `npm pack --dry-run` exit 1 并点名 `pnpm export-dist`，`DSH_ALLOW_NPM_PACK=1` exit 0；`pnpm pack-parity` passed（55 files） |
| S2 删除 21/945 手写计数 | 已完成 | `9cf784f`：architecture/cookbook/patch 头不再写 21，commands 不再写 945；`rg -n '21 条|945 条' docs packages/.../patches/executive-shell.patch.yml` 无命中；Gate 8/13/16 绿 |
| S3 四底线当前提交实跑 + 推送可达 | 已完成 | `a4d600d`：typecheck 5/5、lint 0、dup 0、Vitest 187 files / 1214/1214、verify 17/17、cdp 12/12、walk green、pack-parity/release-smoke/upgrade-smoke passed；`git rev-list --left-right --count origin/master...HEAD` → `0 0` |
| S4 `_dist` 刷新、最终门禁、归档 | 已完成 | `pnpm export-dist` @ `9cf784f` → 55 entries、19 concrete peers、handoff scan clean、manual `a4d600d`；`dist-freshness` ok；本卡归档，活跃索引清零；最终 `pnpm verify` 17/17 |

## 关闭条件

验收标准 1–5 全部有真跑证据；切片台账全绿；`审查：agent` 已记录实际命令与结果；工作树 clean、远端 SHA 可达；`vendor/dsh` 零手工改动。满足后翻 `可关闭：是`，归档到 `_backlog/_archive/settled_issues/` 并更新两边索引。
