---
status: 已结
opened: 2026-12-06
---

# 收口：V6 测试资产五级台阶补齐、Gate 4 技能隔离加固与文档语义漂移收口

> 立卡：2026-12-06 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent ｜ 去向：none（质量审计与测试资产/文档漂移收口，无新架构决策） ｜ 可关闭：是

## 外部结果三要素

- **触发**：用户要求在 V6 对话即养成上线前做一次深度质量 Review，补齐合适的测试资产与机械 Gate，并做端到端快速实测，逢错即修直至高质量交付。
- **用户得到**：V6 全部改动面覆盖五级测试资产台阶（Rung 1–5）、Gate 4 防 `cabinet/skills` 旁路回归、冻结浏览器 CDP 旅程 `[J11]` 与全量文档语义一致，同时修正 `effectiveToolSetForSeat` 遗留 `goal_create` 与漏列 V6 工具问题。
- **完成条件**：所有切片验收通过，`pnpm check` + `pnpm check:ui` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + 真实 `pnpm start --fresh` 无头浏览器走查全绿。

## 验收标准

1. **Rung 2（行为 spec，真工具入口）**：`tests/host/v6-slice2-growth-coordinator.spec.ts` 经真实 `ctx.tools.execute('propose_skill' | 'ingest_knowledge')` 与 `primaryAgent.session.append('compaction/summary', ...)` 驱动真工具与真 `session/event` 链路。
2. **Rung 3（Host & Client HMR-safety）**：`tests/host/cabinet-host-hmr-safety.spec.ts` 验证 `cabinetGrowth` 与 `propose_skill`/`ingest_knowledge` 卸载清零；`tests/client/slot-runtime-integration.spec.ts` 验证 `conversation.chat.turnTail` 与 `deliverables.file.actions` 挂载/卸载清零/二次重载无重复。
3. **Rung 4（REAL composition + 浏览器冻结旅程）**：`tests/host/cabinet-composition.spec.ts` 在真实 `boot()` 下断言 `cabinetGrowth` 活跃与无 patch 负控缺席；`probes/cdp/webui-frozen-journeys.mjs` 新增冻结 V6 旅程 `[J11]`（资料库 FTS5 试搜 + 打法库脱敏导出）。
4. **Gate 4 机械护栏（先红后绿）**：`checks/gates/architecture-boundary.mjs` 在 `presetIsolationProblems` 禁止 `cordis.patch.yml` 的 `skill-filesystem` 挂载 `cabinet/skills`（防 BUG-442 旁路回归），配 `tests/checks/v2-gates.test.mjs` 负例红测。
5. **Semantic Drift 语义漂移收口**：消化独立只读审计检出的 20 处文档语义漂移，并同步修正 `packages/cabinet-core/src/roster/capabilities.ts` 中 `effectiveToolSetForSeat` 的工具集漂移。
6. **全量门禁与真启动实测**：`pnpm check`（65 文件 / 499 用例 + 17/17 门禁）、`pnpm check:ui`（J1–J11 + 5 视口 `walk:dirty`）、`pnpm probe:gates`（18/18）、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke` 与 `pnpm start --fresh` 实时 Chromium UX 走查全部 0 失败。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 独立 Semantic Drift 审计 + 五级台阶与门禁缺口盘点 | 已完 | 独立只读审计确认 20 处文档漂移 + `effectiveToolSetForSeat` 工具集漂移；盘出 Rung 2/3/4 与 Gate 4 缺口 |
| S2 | 补齐 Rung 2–4 测试资产 + Gate 4 技能旁路护栏 + `[J11]` + `effectiveToolSetForSeat` 修复 | 已完 | `v2-gates.test.mjs`（26/26）、`cabinet-host-hmr-safety.spec.ts`（4/4）、`cabinet-composition.spec.ts`（7/7）、`slot-runtime-integration.spec.ts`（6/6）、`v6-slice2-growth-coordinator.spec.ts`（4/4）与 `cdp:journeys`（11/11 含 `[J11]`）全绿 |
| S3 | 修复 20 处 Semantic Drift 文档漂移项 | 已完 | 同步 `AGENTS.md`、`packages/README.md`、`packages/cabinet-core/README.md`、`docs/architecture.md`、`docs/contracts/{product,presets,data-model}.md`、`docs/policy.md`、`docs/testing.md`、`packages/dsh-smart-assistant/README.md`，Gate 13/14/16 全绿 |
| S4 | 跑全量门禁（check / check:ui / probe:gates / release-smoke）与真启动 E2E | 已完 | `pnpm check`（65 文件 499/499 + 17/17 gates）、`pnpm check:ui`（11/11 CDP 旅程 + 5 视口 `walk:dirty`）、`pnpm probe:gates`（18/18）、`pack-parity` + `release-smoke` + `bootstrap-guards-smoke`、`pnpm start --fresh` + `webui-ux-walk.mjs` 实时走查全部 0 失败 |

## 关闭条件

全部切片状态为「已完」，`审查：agent` 已记，且所有验证门禁与真实启动端到端实测通过，归档至 `_backlog/_archive/settled_issues/`。
