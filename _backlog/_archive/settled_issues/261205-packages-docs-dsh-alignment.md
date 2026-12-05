---
status: 已结
opened: 2026-12-05
closed: 2026-12-05
---

# 收口：对齐 DSH 原生包文档分工（`packages/` README 地图与 AGENTS 去重）

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm build`、`pnpm typecheck`、`pnpm test:checks`（15 文件 / 108 用例）与 `pnpm verify`（17/17）全绿，零碰 `vendor/dsh/` 与 `packages/dsh-smart-assistant/README.md`

## 外部结果三要素

- **触发**：肉眼与 fresh agent 进入 `packages/` 时难以一眼分辨 `cabinet-core` 与 `dsh-smart-assistant` 的分工与依赖方向；对照 `vendor/dsh` 原生“一个事实一个家”（`README.md` = 地图与契约、`AGENTS.md` = 不复读上级的子树专属纪律）标准，`packages/README.md` 与 `packages/cabinet-core/README.md` 缺失，而 `packages/dsh-smart-assistant/AGENTS.md` 存在大量与根 `AGENTS.md` 重复的规则，且 `cabinet-core` 入口元信息漏列 `knowledge/`。
- **用户得到**：清晰的 `packages/` 总地图与 `cabinet-core` 单包契约（含纯逻辑 ↔ DSH 接线镜像对照表与改动落点判据）、去重收紧后的 `packages/dsh-smart-assistant/AGENTS.md`、对齐的根 `AGENTS.md` / `docs/AGENTS.md` / Gate 13 / `docs/policy.md` 及补齐 `knowledge/` 的 `cabinet-core` 元信息与 JSDoc。
- **完成条件**：所有切片落地，文档相对链接与构建产物受机械门禁覆盖且 `pnpm build && pnpm typecheck && pnpm test:checks && pnpm verify` 全绿，零碰 `vendor/dsh/`。

## 验收标准

1. **地图与契约就位**：新建 [`packages/README.md`](../../../packages/README.md) 与 [`packages/cabinet-core/README.md`](../../../packages/cabinet-core/README.md)，按 DSH 原生风格说明双包边界、内联构建方向与 6 组镜像对照；不新建多余的 `packages/cabinet-core/AGENTS.md`。
2. **去重与一层一个家**：精简 [`packages/dsh-smart-assistant/AGENTS.md`](../../../packages/dsh-smart-assistant/AGENTS.md) 去除与根 [`AGENTS.md`](../../../AGENTS.md) 重复的全仓规则（保留本包独有的拆行、具名导出、双端 `tsdown` + tarball 链接限制及 Gate 16 所需的 `notes/rejected/` ADR 指路）；同步更新 [`AGENTS.md`](../../../AGENTS.md)、[`docs/AGENTS.md`](../../../docs/AGENTS.md)、[`checks/verify/run.mjs`](../../../checks/verify/run.mjs)（Gate 13 纳管两份新 README）与 [`docs/policy.md`](../../../docs/policy.md)。
3. **入口元信息与门禁实证**：[`packages/cabinet-core/package.json`](../../../packages/cabinet-core/package.json) 与 [`packages/cabinet-core/src/index.ts`](../../../packages/cabinet-core/src/index.ts) 补齐 `knowledge/`；未修改随包分发的 `packages/dsh-smart-assistant/README.md`；`pnpm build && pnpm typecheck && pnpm test:checks && pnpm verify` 全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 新建 `packages/README.md` 与 `packages/cabinet-core/README.md` | 已完成 | `packages/README.md`（包总表、依赖构建图、落点判据与 6 组镜像对照）、`packages/cabinet-core/README.md`（6 模块清单与零 DSH 契约），已纳入 Gate 13 |
| S2 | 收紧 `packages/dsh-smart-assistant/AGENTS.md`，对齐根 `AGENTS.md`、`docs/AGENTS.md`、Gate 13 与 `docs/policy.md` | 已完成 | `packages/dsh-smart-assistant/AGENTS.md` 去重保留 4 条本包独有约束 + `notes/rejected/` 指路；根 `AGENTS.md`、`docs/AGENTS.md`、`checks/verify/run.mjs`、`docs/policy.md` 同步 |
| S3 | 补齐 `packages/cabinet-core/` 元信息与 JSDoc，执行构建与门禁验证 | 已完成 | `packages/cabinet-core/package.json` 与 `src/index.ts` 补齐 `knowledge/`；`pnpm build`（Node 6 产物 + Browser IIFE）、`pnpm typecheck`、`pnpm test:checks`（108/108 PASS）、`pnpm verify`（17/17 ok）全绿 |

## 方案与取舍

- **历史 ADR 与否决边界核对**：遵循 `docs/AGENTS.md`（一个事实一个家，无重复规则）与 `notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md`（双包物理分层与发包自闭契约）；未变更架构与发包边界，不涉及 `notes/rejected/` 已否决禁区。
- **去向说明**：属对齐既有 DSH 文档标准的局部整理，无新增持久架构决策，按 `notes/AGENTS.md` 记 `去向：none`。
