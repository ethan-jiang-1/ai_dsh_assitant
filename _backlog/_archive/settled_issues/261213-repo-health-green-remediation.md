---
status: 已结
opened: 2026-12-13
---

# 推敲：接手体检 GAP 收口——冷启动口径对齐、上下文与残留清理及弃用读取迁移

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — Node 24.23.0 下 `pnpm check`（5 project `typecheck`、`oxlint --type-aware` 0 告警、`jscpd` 0 克隆、84 套 683/683 Vitest 含 `live`、`verify` 17/17）、`pnpm export-dist`、`pnpm cdp:journeys`（J1–J12）、`pnpm walk:dirty` 与 `pnpm e2e:release`（9 项发布冒烟）全绿；`vendor/dsh` 零改动

## 外部结果三要素

- **触发**：用户要求基于 12 维接手体检诊断出的全部 GAP，自主推进仓库调整并在最终验证时将各项指标拉回全绿。
- **用户得到**：`AGENTS.md` / `docs/` / `README.md` 之间干净 clone `pnpm typecheck` 前置口径完全一致、`AGENTS.md` 去冗余瘦身、`_backlog/triggers.md` 去除本机私人工具残留、`runtime/tmp/` 积压清扫、宿主层可安全迁移的 `ownEvents()`/`snapshotEvents()` 弃用读取迁往 DSH 原生非弃用 API（`deriveMessages()` / `session.seq`），且本地与全量 CI/CDP/发布门禁全部实测绿灯。
- **完成条件**：S1–S4 全部落地，`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm export-dist`、`pnpm e2e:release` 全部真跑通过（Node 24、`vendor/dsh` 零改动），收口归档。

**问题与期望结果：** 基线实跑已证明 `pnpm check`（84 套 683 用例 + 17 门禁）、`pnpm cdp:journeys`（J1–J12）、`pnpm walk:dirty` 与 `pnpm e2e:release`（9 项发布冒烟）全绿；剩余真实 GAP 集中在：(1) 干净 clone `pnpm typecheck` 需 `lib/` 的前置未同步进 `AGENTS.md`、`docs/guides/dev-loop.md` 与 `docs/reference/commands.md`，且 `typecheck.ts` 缺少友好提示；(2) `AGENTS.md` 存在与 `docs/policy.md`、`docs/testing.md` 重叠复述；(3) `_backlog/triggers.md` 第 22 行混入个人本机 `~/.dsh` / `cursor-acp` 观测、`runtime/tmp/` 积压 16 桶旧临时文件；(4) `packages/dsh-smart-assistant/src/host/` 存在可安全迁至 `deriveMessages()` / `session.seq` 的已弃用同步读取债。

**当前情况：** 用户本轮已明确授权自主推动至全绿。已核对 `notes/rejected/` 全部 7 篇、`docs/policy.md`、`docs/testing.md` 与 `_backlog/triggers.md`，全部不触碰 `vendor/dsh` 只读底线与已否决路线。

## 已知与未决

- 历史 ADR 与否决边界核对：
  - `vendor/dsh` 绝对只读铁律：全程不修改 `vendor/dsh/` 任何文件；
  - `notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`：不新增词数硬门禁与无理由 Note；本次属于既有契约对齐与局部重构去债，去向 `none`；
  - `notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md`：收敛 `AGENTS.md` 时保留 Gate 16 必需指针（`notes/rejected/` 与 `.rgignore`）；
  - 安全边界限制：涉及父子继承隔离的 `resolveSessionAttachmentPaths` 与读取非消息事件（`turn/start`、`model/selection`、`deliverables/presented`）的同步钩子维持棘轮基线，不冒进破坏 seeded 会话语义；纯消息/计数读取迁移至 `deriveMessages()` / `session.seq`。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 对齐 `AGENTS.md` / `docs/guides/dev-loop.md` / `docs/reference/commands.md` 的 `typecheck` 前置，并为 `checks/verify/typecheck.ts` 增加缺失 `lib/` 清晰提示；精简 `AGENTS.md` 重叠散文 | 已落地 | `AGENTS.md` + `docs/{guides/dev-loop,reference/commands}.md` + `checks/verify/typecheck.ts`（`missingBuiltLibHint`）+ `tests/checks/vendor-stamp-and-typecheck.test.ts` |
| S2 | 移除 `_backlog/triggers.md` 本机 `cursor-acp` 私人触发行，执行 `pnpm sweep --all-tmp --apply` 清理 `runtime/tmp/` | 已落地 | `_backlog/triggers.md`（去除 `~/.dsh` / `~/.zshenv` 私人行）+ `pnpm sweep --all-tmp --apply`（释放 239 条约 407.0 MB） |
| S3 | 将宿主层纯消息/计数类 `ownEvents()`/`snapshotEvents()`（`service.ts`、`brain-hooks.ts`、`growth-coordinator.ts`、`routes/brain-routes.ts`）迁至 `deriveMessages()` / `session.seq` 并同步削减 `deprecated-suppressions.baseline.json` | 已落地 | `deprecated-suppressions.baseline.json` 18→11 处，Gate 2 + `oxlint --type-aware` + `tests/host/` 全绿 |
| S4 | 刷新 `_dist/`（`pnpm export-dist`）并全量实跑 `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release` | 已落地 | `pnpm check`（84/84 683 passed + 17/17 verify）+ `pnpm export-dist` + `cdp:journeys`（12/12）+ `walk:dirty` + `e2e:release`（9/9）全绿 |

## 方案与取舍

- **去向 `none`**：本次改动不改变系统架构边界或对外产品契约，仅对齐文档前置、清理治理残留并按既有 DSH 政策推进弃用 API 迁移，无需新建 Agent Note。
- **弃用读取分批原则**：仅迁移语义等价且不影响 `inheritedEventCount` 隔离的读取点；读取 `turn/start`、`model/selection` 或带安全边界的 `resolveSessionAttachmentPaths` 保留在 `deprecated-suppressions.baseline.json` 中待上游提供专用投影。

## 验收标准

- [x] `AGENTS.md`、`README.md`、`docs/guides/dev-loop.md`、`docs/reference/commands.md` 对 `pnpm typecheck` 需 `prepare.sh` + `pnpm build` 口径一致；`typecheck.ts` 对缺失 `lib/` 给出明确指引且有单测覆盖。
- [x] `_backlog/triggers.md` 无个人 `~/.dsh` / `cursor-acp` 路径；`runtime/tmp/` 经过 `pnpm sweep --all-tmp --apply` 清理。
- [x] 可安全迁移的 `ownEvents()`/`snapshotEvents()` 已迁至非弃用 API，`deprecated-suppressions.baseline.json` 显著收缩且 `Gate 2` 零回归。
- [x] `pnpm export-dist`、`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release` 在 Node 24 下全部通过，`vendor/dsh` 保持洁净。
