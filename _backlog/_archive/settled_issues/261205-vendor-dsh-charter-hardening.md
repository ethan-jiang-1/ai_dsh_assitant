---
status: 已结
opened: 2026-12-05
---

# 收口：强化并内化 `vendor/dsh` 绝对只读铁律与唯一人类显性同步通道

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 全量 `typecheck`、`test:checks`（83/83）与 `verify`（17/17）通过 ｜ 可关闭：是

## 外部结果三要素

- **触发**：用户要求将「绝对不论如何不许碰 `vendor/dsh/`；唯有人类维护者确定性、显性化提出要求时才可调整，且唯一手段是与上游同步（`pnpm sync-dsh`）」作为仓库最高宪章彻底内化，并查验当前钉位状态。
- **用户得到**：`vendor/dsh/` 的只读铁律与「唯一人类显性要求 + 唯一上游同步手段」在全仓常驻宪章、包守则、上游簿记、门禁契约、流程/技能文档及工具源码中口径一致、无死角落地，并配机械门禁与脚本防误触护栏。
- **完成条件**：S1–S3 全部切片落地且 `pnpm typecheck`、`pnpm test:checks`、`pnpm verify`、`pnpm verify:fast`、`pnpm probe:gates` 全绿，`git -C vendor/dsh status --porcelain` 为空且停留在 `dsh-v0.2.1-rc.5` detached tag。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 [`docs/policy.md`](../../../docs/policy.md) 及其直链的 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 与 [`2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)；本工作延续「不新增第 17 条门禁与不造重复 note，直接强化既有 Gate 5、维护脚本防误触与唯一权威入口」路线（`去向：none`）。
- 现态钉位核实：`vendor/dsh` 当前为 `dsh-v0.2.1-rc.5`（`b830ec950faba0a46dda564be3e2d854afed94f1`，detached HEAD，与 `vendor/UPSTREAM.md` 及父仓 `git ls-tree HEAD vendor/dsh` 一致）。

## 方案与取舍

1. **机械防误触**：
   - `tools/maintenance/sync-bookkeeping.mjs` + `tools/maintenance/sync-dsh.mjs`：新增 `syncPreconditionProblems`，强制要求显性 `--confirm-human-sync` 确认参数且 `vendor/dsh` 工作树绝对干净方可执行 tag 同步，防止 Agent 或脚本未经人类显性要求擅自执行同步；
   - `checks/gates/vendor-release.mjs`（Gate 5a）：将 `git describe --tags` 升级为 `git describe --tags --exact-match`，并新增 `git symbolic-ref -q --short HEAD` 校验，拦截在 `vendor/dsh/` 上切出/停留在任何本地分支的越界行为；
   - `tools/maintenance/install-hooks.mjs`：`renderPrePushHook` 在 `pnpm typecheck` 前先行秒级校验 `vendor/dsh` 只读洁净与 detached HEAD，并将本地 `.git/hooks/pre-push` 安装到位（同时保持与现有 `install-hooks.test.mjs` 兼容）。
2. **宪章与入口内化**：统一强化根 [`AGENTS.md`](../../../AGENTS.md)、[`packages/dsh-smart-assistant/AGENTS.md`](../../../packages/dsh-smart-assistant/AGENTS.md)、[`vendor/README.md`](../../../vendor/README.md)、[`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md)、[`docs/policy.md`](../../../docs/policy.md)、[`docs/architecture.md`](../../../docs/architecture.md)、[`docs/reference/commands.md`](../../../docs/reference/commands.md)、[`_backlog/AGENTS.md`](../../../_backlog/AGENTS.md)、[`_backlog/methods/bug-to-fix.md`](../../../_backlog/methods/bug-to-fix.md)、[`tools/maintenance/README.md`](../../../tools/maintenance/README.md) 及 `.agents/skills/`（纯英文）中的规则表述。

## 验收标准

- `syncPreconditionProblems` 在缺少 `--confirm-human-sync`、缺少 `--tag` 或 `vendor/dsh` 非洁净时 fail-closed；
- Gate 5a `pinProblems` 在 `vendor/dsh` 停留分支、tag 非精确匹配、工作树脏改动或与 `vendor/UPSTREAM.md` 不一致时全数报错；
- `tests/checks/v2-gates.test.mjs` 包含 Gate 5a 真 git submodule 夹具测试及 `syncPreconditionProblems` 负例单测；
- 全仓相关文档/技能通过 Gate 13–16 与 `pnpm typecheck && pnpm verify` / `pnpm probe:gates` 校验。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 机械加固：`sync-bookkeeping.mjs` / `sync-dsh.mjs` / `vendor-release.mjs`（Gate 5a）/ `install-hooks.mjs` + `.git/hooks/pre-push` 安装 | 已落地 | `node tools/maintenance/sync-dsh.mjs --tag dsh-v0.2.1-rc.5` exit 2；`pnpm install-hooks -- --check` `installed`；`pnpm verify` 17/17 绿 |
| S2 | 单测补充：`tests/checks/v2-gates.test.mjs`（Gate 5a 真 git 夹具 + `syncPreconditionProblems`）与 `tests/checks/install-hooks.test.mjs` | 已落地 | `pnpm test:checks` 11/11 文件 83/83 用例全绿 |
| S3 | 全仓宪章内化：`AGENTS.md` / `packages/.../AGENTS.md` / `vendor/` / `docs/` / `_backlog/` / `tools/` / `.agents/skills/` | 已落地 | `pnpm typecheck` + `pnpm verify`（Gate 13–16 全绿）+ `pnpm probe:gates`（15/15 符合预期） |
