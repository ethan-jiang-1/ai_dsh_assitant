---
status: 已结
opened: 2026-12-07
---

# 收口卡：12 维健康度体检黄项清零与全绿验证

> 立卡：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 全量机械门禁、65/65 Vitest（含 live）、18/18 probe:gates、Chromium CDP（J1–J11 + 5 视口 walk:dirty）与 6 套发版冒烟实跑全绿，已审 git diff 与 vendor/dsh 零改动 ｜ 可关闭：是
> 授权来源：用户本轮直接点名（静默自主执行，消除全部非绿维度并完成真实验证）。

## 外部结果三要素

- **触发**：L1 接手体检（`0acee6c`）识别 7 项黄（#1/#2/#3/#6/#7/#8/#9）及只读态未跑的动态承重验证。
- **用户得到**：12 维全绿（36/36）、开发就绪 `A`、发布就绪 `已证据` 的低摩擦仓库交接物（零 `vendor/dsh` 改动）。
- **完成条件**：所有黄项整改落地、对应门禁棘轮下调收紧、全量 `pnpm check` + `pnpm probe:gates` + `pnpm check:ui` + `pnpm pack-parity` + `pnpm export-dist` + `pnpm release-smoke` + `pnpm install-parity` + `pnpm standalone-smoke` + `pnpm bootstrap-guards-smoke` 全部真跑绿灯。

## 已知与未决

- **历史 ADR 与否决边界核对**：已核对 `docs/contracts/{product,security,data-model,presets}.md`、`docs/policy.md`、`docs/testing.md`、`notes/rejected/` 与 `_backlog/triggers.md`；本轮仅做现有单源收敛、死路径清理、格式展开、棘轮下调与分发手册补全，不触碰 `vendor/dsh/` 且不新增违背 `notes/rejected/` 的外部重包或平行 UI 壳。

## 验收标准

1. **#2 包契约与分发一致性**：`_dist/安装手册.md` C 节补齐 `tar -xzf` 解压步骤，由 `checks/release/publish-shape.mjs` + `tests/checks/bootstrap-and-release.test.mjs` 负控锁定，`pnpm export-dist && pnpm pack-parity && pnpm release-smoke && pnpm install-parity && pnpm standalone-smoke && pnpm bootstrap-guards-smoke` 全绿。
2. **#7 单一事实源与多体对齐**：`_backlog/triggers.md:20`、`docs/testing.md:101`、`.agents/skills/client-ui-contribution/SKILL.md:60` 漂移清零；`tools/dev/overlays/profile-patch-headless.yml` 退役，全仓统一以 `packages/dsh-smart-assistant/headless.patch.yml` 为唯一 Headless overlay 事实源。
3. **#3 装配与运行隔离 + #8 资产代谢**：`tools/dev/dsh.mjs` 对非 `plugin` 会话默认 `sessionCwd` 指向 `<DSH_HOME>/cabinet/desk`（可通过 `ASSISTANT_SESSION_CWD` 覆盖）；删除 `service.ts`/`release-smoke.mjs`/`checks/verify/run.mjs` 3 处已退役路径残迹；客户端非空白字符低于 90% 预警线（`305,355 / 340,000`，`clientBudgetNotice === null`）。
4. **#1 原生契合 + #6 上下文卫生 + #9 开发内环**：`packages/dsh-smart-assistant/src/client/` 消除全部 `> 220` 字符横向压缩 TS 行（`365 → 0`，棘轮压降至 `0`），彻底清零 `theme-styles.ts` 中 `[class*=...]`（`23 → 0`）与 `!important`（`20 → 0`）并收紧 Gate 7b 棘轮上限至 `0/0/0`；修复 `tools/maintenance/probe-gates.mjs` `NODE_PATH` 以恢复 `semver` 解析；`tools/dev/prepare.sh` 增加 `apps/cli/lib/bin.js` 新鲜度自检；全量 `pnpm check` + `pnpm probe:gates` + `pnpm check:ui` 全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 分发手册 C 节补 `tar -xzf` + `manualBootstrapUnpackProblems` 负控；修正 `triggers.md`/`testing.md`/`client-ui-contribution` 漂移；退役 `profile-patch-headless.yml` 统一至 `headless.patch.yml` | 已完成 | `pnpm verify:fast` 16/16、`bootstrap-and-release.test.mjs` + `v2-gates.test.mjs` 34/34、`bash tools/dev/setup.sh` 绿 |
| S2 | `tools/dev/launch-mode.mjs` + `dsh.mjs` 隔离默认 `sessionCwd` 到 `<DSH_HOME>/cabinet/desk`（保 `plugin` 仓根）；清 `service.ts`/`release-smoke.mjs`/`checks/verify/run.mjs` 3 处退役路径；`prepare.sh` 增 `bin.js` 新鲜度自检 | 已完成 | `pnpm typecheck` 0 errors、`bootstrap-and-release.test.mjs` 8/8、`bash tools/dev/prepare.sh` + `pnpm dsh --profile dev-task --dump-config` 命中 `built vendor lib/` |
| S3 | `theme-styles.ts` 全部 23 处 `[class*=...]` 与 20 处 `!important` 清零（改用 DSH 公开 `data-*`/`[data-slot]` 与语义结构选择器）；展开 `src/client/` 365 行超长 TS 至 `0` 行 `>220` 字符；提取共享 `cabCard`/`cabStack`/`cabMuted`/`onVal`/`.dsha-between`/`.dsha-toast-fb`（`305,355/340,000`，`clientBudgetNotice === null`）；Gate 7b 棘轮收紧至 `0/0/0` 并同步 `docs/policy.md` 与技能 | 已完成 | `pnpm build && pnpm verify` 17/17、`pnpm check:ui`（`tests/client` 95/95 + `cdp:journeys` 11/11 + `walk:dirty` 全屏 5 视口零违例） |
| S4 | 顺手捕修 `tools/maintenance/probe-gates.mjs` `NODE_PATH`（修复 `cc21c83` 引入的克隆缺 `semver` 阻断）；完成全量验证地板、6 套发版冒烟与结卡归档 | 已完成 | `pnpm check`（65/65 套件 514/514 含 `live` + 17/17 门禁）、`pnpm probe:gates`（18/18）、`pnpm export-dist`（18/18）、`pack-parity`/`release-smoke`/`install-parity`/`standalone-smoke`/`bootstrap-guards-smoke`、`verify-notes-archive` 全绿，`vendor/dsh` 零改动 |

## 关闭条件

- 全部切片状态翻为已完成并填写真实命令输出摘要，12 维复评全绿，状态行记 `审查：agent — …` 与 `可关闭：是`，同变更归档至 `_backlog/_archive/settled_issues/`。
