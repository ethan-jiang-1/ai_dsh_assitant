---
status: 已结
opened: 2026-12-09
---

# 收口：L1 体检三黄清零（发布物真源 / headless 真启动 / persona 跨档单源）

> 立卡：2026-12-09 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 结论：三黄全部转绿，无产品行为改动、零碰 `vendor/dsh/`；审查：agent — `pnpm check`（602 tests / 17 gates）、`pnpm export-dist`、`pnpm dist-freshness`（红→绿）、`pnpm release-smoke`（含 headless overlay 红→绿）、`pnpm pack-parity`；`cdp:journeys` / `walk:dirty` 未跑，留 CI。

**问题与期望结果：** 2026-12-09 的 L1 只读接手体检给出 33/36（A 11 · B 11 · C 11），三处黄灯都不是产品 bug，而是「交接物说不清 / 证据没闭合」：①`_dist/` 里唯一 tarball 比 HEAD 旧两天，`*.tgz` 又被 ignore，干净 clone 里《安装手册》指向的安装包根本不存在；②`release-smoke` 的 headless 段自写两行 patch，从未启动随包 `headless.patch.yml`，用户照手册复制 overlay 的路径没有真启动证据；③`Probing honesty` 规则在 3 档 preset + headless 手抄 4 份，Gate 8 只守 `cabinet-general` ↔ headless 一对。期望：三黄清零，发版物与 HEAD 可机械核对，headless overlay 有真启动与工具面证据，persona 共享规则有跨档门禁。

**当前情况：** 用户已明确授权「弥补所有 gap 并静默自主推动落地」。仓内已有 16 门禁 + `probe:gates` 负控 + `pack-parity`/`release-smoke`/`install-parity` 发版地板，本卡只补三处证据与守卫，不改产品行为、不碰 `vendor/dsh/`、不新建 note。

**未决问题：** 无。CI 全链（Chrome 面 `cdp:journeys` / `walk:dirty`）与 `e2e:release` 其余 8 条烟测本机不复跑，留给 CI，见「仍未取」。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/contracts/product.md` 覆盖台账、`docs/contracts/data-model.md` 安装/卸载契约、`notes/rejected/`（无发包/新鲜度/headless overlay 的否决记录）与 `_backlog/triggers.md`（3 条活触发器均不涉及本域）。本卡不改发布协议、不改 persona 文案内容、不改 `vendor/dsh/`，不触发升级/同步条件。

## 外部结果三要素

- **触发**：接手者运行 `pnpm export-dist` 或按《安装手册》安装时，能确定「这个包是哪条 commit 构建的」；headless 用户复制 overlay 后能确定隔离生效；改 persona 文案的人知道共享段落只有一份权威。
- **用户得到**：`_dist` 手册首屏自带源码 commit 与 tarball sha256；`pnpm dist-freshness` 在旧包上红、干净 clone 上显式跳过；`release-smoke` 真跑随包 overlay 并断言 `tool-bash`/`tool-web`/`tool-goal` 等被禁；`pnpm verify` 在任一档 persona 共享段落漂移时红。
- **完成条件**：三条门禁各见过一次红（负例或临时改坏），恢复后 `pnpm check` 全绿，`pnpm export-dist` + `pnpm dist-freshness` + `pnpm release-smoke` 现场绿。

## 方案与取舍

- **P1 发布物真源**：`export-dist` 在手册写入 `源码 commit` 与 `安装包 sha256`，并写 `_dist/<tgz>.build.json` 侧车（`sourceHash` = 随包输入文件内容哈希、`sha256` = tarball 字节、`commit`/`dirty` 仅作人读追溯）；新增 `checks/release/dist-freshness.ts`（纯核 + CLI）重算 `sourceHash` 与 tarball 字节，提交本身不改字节故不参与门禁；无 tarball 时显式 skip（干净 clone / CI 不发版）；`prepack` 不拦 `npm pack`（会破坏 `pack-parity` 的 npm 探头），改由手册与 README 明说 `npm pack` 产物不可安装。
- **P2 headless 真启动**：`release-smoke` 安装 tarball 后把 `node_modules/dsh-smart-assistant/headless.patch.yml` 原样写入 profile patch（与手册同一路径），`--dump-config` 断言 `cabinet-host`/`preset-cabinet-general` 在场且 `cabinet-roster`/`tool-bash`/`tool-pwsh`/`tool-jobs`/`tool-web`/`tool-goal`/`command-goal`/`command-compact`/`tool-agent-team` 为 `disabled: true`。
- **P3 persona 跨档**：在 Gate 8 的 `compositionHygieneProblems` 内新增共享段落等值检查：只认以 `Probing honesty:` 开头的段落；任一份带它时，其余三份必须同样带且逐字相等；四份都不带则不误报（夹具兼容）。
- **取舍**：不做 persona 运行时模板化（会引入 `!!js` 读文件与启动期 IO），用门禁换单一事实源；`dist-freshness` 不进门禁 16 条主链（避免暖工作树旧包把日常 `pnpm verify` 打红），只进 `e2e:release` 发版链。

## 验收标准

| # | 判据 | 验证 |
|---|---|---|
| AC-1 | 手册首屏含 `源码 commit` 与 `安装包 sha256`，且明说由 `pnpm export-dist` 生成、`npm pack` 不可安装 | 生成的 `_dist/安装手册.md` 第 6–18 行 |
| AC-2 | `_dist` 旧 tarball（无侧车或随包输入已变）`pnpm dist-freshness` 红；`pnpm export-dist` 后绿；无 tarball 时显式 skip | 红：`missing build record`；绿：`matches the current shipped inputs`；skip 分支由 CLI 覆盖 |
| AC-3 | headless smoke 使用随包 overlay，九个禁用 id 断言 `disabled: true` | `pnpm release-smoke` 绿；删 `tool-bash` 行后红（`did not disable: tool-bash`） |
| AC-4 | 三档任一份 `Probing honesty` 缺失或漂移时 `pnpm verify` 红；四份等值时绿 | 负例 3 断言 + 真仓 `--gate=8` 绿 |
| AC-5 | `pnpm typecheck && pnpm test:checks && pnpm check` 全绿 | `pnpm check` 602 tests / 17 gates |

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 立卡 + 触达面盘点 + ADR 三步找法 | 完成 | 本卡「已知与未决」 |
| S2 | P1 发布物真源（手册/侧车/新鲜度检查/负例） | 完成 | `pnpm dist-freshness` 旧包红 → `pnpm export-dist` → 绿；`tests/checks/dist-freshness.test.ts` 3 例 |
| S3 | P2 headless overlay 真启动 | 完成 | `pnpm release-smoke` 用随包 overlay 绿；临时删 `tool-bash` 行 → 红；文件已按 sha256 复原 |
| S4 | P3 persona 跨档门禁 + 负例 | 完成 | `composition.ts` `personaSharedRule`；`v2-gates.test.ts` 新增 1 例（missing/drifted/absent）；真仓 `--gate=8` 绿 |
| S5 | 文档与命令表同步、全量证据、结卡 | 完成 | `pnpm check`（602 tests / 17 gates）、`pack-parity`、`export-dist`、`dist-freshness`、`release-smoke` 全绿；卡归档 |

## 仍未取

- `pnpm cdp:journeys` / `pnpm walk:dirty` 需要 Chrome 与完整 built 运行态，本机不跑，交给 CI `ci.yml`。
- `pnpm e2e:release` 其余 8 条烟测（`install-parity` / `standalone-smoke` / `bootstrap-guards-smoke` / `web-install-smoke` / `install-resilience-smoke` / `upgrade-smoke` 等）依赖网络与多 profile，本机只跑与本次改动直接相关的 `dist-freshness` + `pack-parity` + `release-smoke`。
- `live` 车道缺 `DEEPSEEK_API_KEY` 自跳，非本次改动面。
