---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-441：`checkHardGuardSync` 漏保护 `<cabinetHome>/skills/`、`advisors/*/skills/` 与空知识库目录的底层写操作

> 严重级别：P1（Lite-IFC 指令层与只读知识面写围栏缺口）｜发现：2026-12-06（V6 能力增长源码审计）｜状态：已修（随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 落地）｜审查：agent — `pnpm check` (481/481) + `tests/core/v6-slice1-foundations.spec.ts` 全绿 ｜ 去向：none

## 现象与现场证据
- 读码核验 [`packages/cabinet-core/src/ifc/guard.ts`](../../../packages/cabinet-core/src/ifc/guard.ts) 第 374–405 行：
  - `hostOwned` 列表保护了 `cabinet.yaml`、`pack.yaml`、`.pack-lock.json`、`dispatches.json`、`audit/**`、`shared/**/*.json` 以及 `advisors/**/{SOUL.md,MEMORY.md,seat.yaml}`，但**未包含 `<cabinetHome>/skills/` 与 `advisors/<id>/skills/`**；
  - 对 `cabinet-general` / `cabinet-sealed`（`fsMode: read-write`），模型对 `<cabinetHome>/skills/` 或 `advisors/<id>/skills/` 调用 `write`/`edit` 时 `checkHardGuardSync` 返回 `undefined`（未同步硬拒，仅依赖 DSH 工作区外通用审批弹窗）。
- 读码核验 [`packages/cabinet-core/src/knowledge/catalog.ts`](../../../packages/cabinet-core/src/knowledge/catalog.ts) 第 319–320 行与 `guard.ts` 第 399–405 行：
  - 当 `shared/knowledge/` 或 `advisors/<id>/knowledge/` 目录尚无 `index.yaml` 且 `docCount === 0` 时，`discoverKnowledgeDirectory` 返回空集合，导致 `matchedKnowledge.matched === false`；模型首次向空知识库目录写文件不会被第 399 行的只读知识库守卫硬拒。

## 根因（读码确认）
1. `guard.ts` 的 `hostOwned` 枚举早于 2026-12-05 一等知识库与三层技能目录架构，未将指令层 `skills/` 目录纳入宿主独占写面；
2. 只读知识库写拦截完全依赖 `matchedKnowledge.matched`（从非空集合反查），未对约定路径 `shared/knowledge/` 与 `advisors/*/knowledge/` 做静态前缀兜底。

## 复现
1. 在 `cabinet-general`（`fsMode: read-write`）会话中，调用 `checkHardGuardSync` 检查对 `<cabinetHome>/skills/demo/SKILL.md` 或 `<cabinetHome>/advisors/<seatId>/skills/demo/SKILL.md` 的 `write` 工具调用。
2. 观察返回值：`checkHardGuardSync` 返回 `undefined`（未触发三段式同步硬拒）。
3. 在一个不含 `index.yaml` 且为空的 `<cabinetHome>/shared/knowledge/` 目录下，用 `checkHardGuardSync` 检查 `write` 至 `shared/knowledge/inject.md`，同样返回 `undefined`。

## 修复方案（已选定：方案 A）
- **方案 A（已选定：静态 `hostOwned` 前缀收口）**：在 `guard.ts` 的 `hostOwned` 中显式纳入 `inside(canonical, join(dataDirCanonical, 'skills'))`、任意 `advisors/<id>/skills/`，以及 `shared/knowledge/` 与 `advisors/<id>/knowledge/`（无论目录是否为空），并补齐单测。
  - 代价：未来任何合法写入技能或知识库均必须经宿主托管工具/API 走 `SafeBoundaryFs` 与人工确认，不再允许模型直接裸写 `SKILL.md`（符合 Lite-IFC 设计预期）。
- **方案 B（否决）**：让 `discoverKnowledgeDirectory` 对空目录也产出只读集合并在 `guard.ts` 单独校验 `skills/`。
  - 代价：空知识集合若进入 `resolveSeatKnowledgeCollections` 会增加 L0 目录过滤分支，不如方案 A 在 `guard.ts` 同步前缀兜底直接可靠。

## 修好定义
1. `checkHardGuardSync` 在 `cabinet-general` / `cabinet-sealed` / `cabinet-external` 全三档下对 `<cabinetHome>/skills/**`、`advisors/*/skills/**`、`shared/knowledge/**` 与 `advisors/*/knowledge/**`（包括空目录、尚无 `index.yaml` 与不存在子路径）的 `write`/`edit` 一律同步返回三段式硬拒；`advisors/<self>/topics/*.md` 与 `<deskDir>/**` 的既有合法写行为不受回归影响。
2. 新增单测先红后绿，并随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 通过 `pnpm check`（`去向：none`）。

## 修复记录
- `packages/cabinet-core/src/ifc/guard.ts` 将 `<cabinetHome>/skills/**` 与 `advisors/*/skills/**` 纳入 `hostOwned`，将空/未建 `index.yaml` 的 `shared/knowledge/**` 与 `advisors/*/knowledge/**` 纳入只读知识库硬拒分支；同步新增按会话精确放行的 `allowedAttachmentPaths`。
- `tests/core/v6-slice1-foundations.spec.ts` 与 `tests/core/knowledge-and-ifc.spec.ts`、`pnpm check`（481/481）全绿。
