---
status: 已结
opened: 2026-12-09
---

# 收口：仓根目录闭集门禁（新增/删除仓根目录须人类裁决）

> 立卡：2026-12-09 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — `pnpm check` 全绿（603 tests / 17 checks）· `pnpm probe:gates` 23/23 · 真实根目录反例 FAIL 已复核 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-09 指出仓根结构已经成熟（扣除不进 git 的目录），要求加一道 Gate 约束，避免后来不清楚目录结构的人或 Agent 在根部随手造目录；今后凡要进 git 的仓根新目录必须先与人商量。
> 去向说明：这条约束的机制先例（防漂移检查一律折进既有 16 条门禁，不新开第 17 条）已由 [防漂移机械门禁固化](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 拥有；本卡只在那篇 note 的漂移表上就地加一行，现态契约进 `docs/policy.md` 与根 `AGENTS.md`，不新建 note。

## 外部结果三要素

- **触发**：仓根目录集合已被人类维护者认定为成熟；此前没有任何机械约束阻止新顶层目录（`src/`、`scripts/`、`evals/` 一类）随一次顺手的改动进 git，而根目录一多，之后每次「东西该放哪」都要重新猜。
- **用户与维护者得到**：任何人（含 Agent）在仓根新建一个会进 git 的目录时，`pnpm verify` 当场报红并点名该目录与登记文件；要放行必须显式修改闭集，让「和人商量过」这件事留在 diff 里，而不是留在记忆里。
- **完成条件**：Gate 11 在未登记根目录出现时报红、在闭集与仓库现状一致时全绿；负例单测与一次性克隆探针都证明它会红；门禁总表、根 `AGENTS.md` 与门禁目录 README 同步。

## 当前情况（2026-12-09 基线）

- 会进 git 的仓根目录共 12 个：`.agents/`、`.github/`、`_backlog/`、`_dist/`、`checks/`、`docs/`、`notes/`、`packages/`、`probes/`、`tests/`、`tools/`、`vendor/`。
- 不進 git 的仓根目录由 `.gitignore` 排除（`runtime/`、`node_modules/`、`.pnpm-store/`、`.desk/`、`.pi/`、`/deliverables/` 等），不属于本约束的作用域。
- 既有门禁里没有任何一条看根目录集合：Gate 11 只守 `.gitignore`、跟踪残留、体积上限与本机绝对路径；Gate 6 的语言纪律只管文件扩展名。

## 方案与取舍

- **按 git 可见性判，而不是扫描文件系统**：取样复用 Gate 11 已有的 `git ls-files --cached --others --exclude-standard`，只看「会被提交的路径」的首段目录。这样 gitignored 根目录（含 `/deliverables/` 这种本机产物）天然豁免，未跟踪的新目录在 `git add` 之前就会红；`--cached` 同时覆盖 `git add -f` 强行塞进被忽略目录的情况。代价是空目录看不见——但空目录本来也不进 git。
- **只守目录，不守根文件**：用户要防的是「莫名其妙的目录」；根文件名目（配置、锁文件、入口 Markdown）另有 Gate 6 / Gate 11 管，一并封成闭集会制造与本次诉求无关的摩擦。
- **双向校验**：已登记但不再有任何入库文件的根目录同样报红，要求在同一次改动里摘除登记，防止闭集退化成坟场。
- **登记带 owner 理由**：`ROOT_DIRECTORY_OWNERS` 不是裸名单，每个目录带一句话归属，新增条目的 diff 本身就是一次可审查的裁决记录。
- **折进 Gate 11 而非新开第 17 条**：延续 [防漂移机械门禁固化](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 的既有裁决（全部折入既有 16 条门禁、维持编号叙事），本约束是「一次提交可以带进什么」的第 11c 条子门。

## 验收标准

| # | 场景 | 合格判据 |
|---|---|---|
| 1 | 出现未登记的入库根目录 | Gate 11 报红，点名 `<name>/` 与登记文件 `checks/gates/commit-safety.ts` |
| 2 | 已登记目录仍在（本仓现状） | Gate 11 不因本约束报红 |
| 3 | 已登记目录不再有入库文件 | 报红并要求同改动摘除登记 |
| 4 | 根文件（`README.md`）、已登记根下的嵌套目录、gitignored 根目录 | 一律不误报 |
| 5 | 负例单测 | `tests/checks/v2-gates.test.ts` 覆盖上述 1/3/4 与原型键不冒充登记 |
| 6 | 端到端探针 | `pnpm probe:gates` 的 `gate-11-新仓根目录` 在一次性克隆里 CATCH |
| 7 | 文档一致 | `docs/policy.md` 门禁 11 行、根 `AGENTS.md` 硬规则 10、`checks/gates/README.md` 与 anti-drift note 漂移表同步；`pnpm verify` 全绿 |

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 门禁核与接线 | 完成 | `checks/gates/commit-safety.ts`（`ROOT_DIRECTORY_OWNERS` + `rootLayoutProblems`）· `checks/verify/run.ts` Gate 11 接线 · `checks/verify/verify-checks.ts` 桶导出；真实根目录反例（`__gate11-demo/x.md`）令 `pnpm verify --gate 11` FAIL 并点名，删除后 PASS |
| S2 | 负例与反向对照 | 完成 | `tests/checks/v2-gates.test.ts` Gate 11 段 5 组负例（新根目录红 / 嵌套与根文件绿 / 登记目录缺文件红 / 原型键不冒充登记）；`pnpm exec vitest run tests/checks/v2-gates.test.ts`（44 passed）；`pnpm probe:gates` 23/23（`gate-11-新仓根目录` CATCH） |
| S3 | 文档同步 | 完成 | `docs/policy.md` 门禁 11 行 · 根 `AGENTS.md` 硬规则 10 · `checks/gates/README.md` · [防漂移机械门禁固化](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 漂移表；`pnpm verify --gate 11,13,16` 全绿，`pnpm check` 全绿 |
