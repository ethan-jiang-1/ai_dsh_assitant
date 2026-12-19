---
status: 已修
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-681：DREAM 后台整理经 listCabinetSkills() 无过滤读入 cabinet-sealed 私有 SKILL.md 并产出共享提案

> 严重级别：P0（内密席位私有技能正文进入后台外部 LLM 上下文与跨席共享提案）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S3 回归 5/5 绿 · 相关 host suite 56/57→修复 principalInitiated 回归后 57/57 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/security.md` 的 DREAM 输入隔离合同与 `dream-coordinator.ts` 的 `gatherReadOnlyInputs`，静态确认直接复用 `listCabinetSkills()` 扫入全部席位（含 `cabinet-sealed`）私有技能。

## 现象与现场证据
- 读码检查 [dream-coordinator.ts](../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts#L1066)：`const skills = growthSvc?.listCabinetSkills() ?? []`，未做任何档位/席位过滤。
- 读码检查 [growth-coordinator.ts](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L972-L1012)：`listCabinetSkills` 遍历 `this.host.getManifest().seats` 全量扫描包含 `cabinet-sealed` 在内的所有 `advisors/<seat.id>/skills`，将完整 `body` 返回给调用方。

## 根因（读码确认）
- DREAM 输入收集层虽对 `MEMORY.md` 限制了 `primarySeatId` 与非涉密条件，却直接复用面向面板展示的 `listCabinetSkills()`，把 `cabinet-sealed` 与非主席私有技能正文全部带入 `sourceFingerprint`、LLM prompt 与共享提案生成。

## 复现
1. 在 `cabinet-sealed` 席位的 `advisors/<sealed>/skills/internal-audit/SKILL.md` 放置内密规则。
2. 触发 DREAM 后台整理，检查 `gatherInputs()` 返回的 `skills` 数组及发给模型的 prompt 包含该私有技能 `body`。

## 修复方案（候选，未选定）
- 方案 A：在 `dream-coordinator.ts:1066` 显式过滤 `skills`，仅保留 `scope === "shared"` 或 `ownerSeatId === primarySeatId`（并剔除 `tiers` 含 `cabinet-sealed` 或属于 `cabinet-sealed`/`confidential` 席位的私有技能）（代价：内密席位私有打法不参与 DREAM 跨席沉淀）。
- 方案 B：为 `listCabinetSkills` 增加 `includeSealedPrivate?: boolean`（默认 `false`），仅管理面板只读展示传 `true`（代价：需核对全部调用点）。

## 修好定义

1. DREAM gatherInputs 的 skills 只含 bundled/shared 或 primary-owned 且非 cabinet-sealed tiers 的 skill；cabinet-sealed 席位私有技能 body 不进入 skills/sourceFingerprint/成长提案。
2. 回归测试覆盖。

## 修复落地（2026-12-20）

- 变更：`src/host/dream-coordinator.ts` `gatherReadOnlyInputs` 过滤 `listCabinetSkills()`：仅 bundled/shared 或 primary-owned（且 tiers 不含 cabinet-sealed、seats 允许 primary）的技能留入 DREAM 的 skills/sourceFingerprint。
- 回归：`tests/host/dream-coordinator-and-facade.spec.ts` 新增 BUG-681：sealed 席位私有技能带负反馈也不生成 sleep-patch 提案、其 body 不进入 DREAM growth proposals。
