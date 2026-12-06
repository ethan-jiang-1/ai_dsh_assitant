---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-442：`skill-provider` 丢弃 `control.invalidate` 致热刷新失效、未校验 `SKILL_NAME` 可令整席团灭，且 `skill-filesystem` 绕过单席隔离

> 严重级别：P1（技能热生效失效、单席隔离绕过与单条非法技能拖垮整席 Provider）｜发现：2026-12-06（V6 能力增长与源码交叉审阅）｜状态：已修（随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 落地）｜审查：agent — `pnpm check` (481/481) + `pack-parity` + `release-smoke` + `bootstrap-guards-smoke` 全绿 ｜ 去向：none

## 现象与现场证据
- **活会话热刷新失效**：读码核验 [`packages/dsh-smart-assistant/src/host/skill-provider.ts`](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) 第 137–200 行，`agent.ctx.skills.registerProvider(() => provider)` 丢弃了上游传入的 `control`（`control.invalidate()`）参数，且 `buildSeatSkillProvider` 闭包捕获了 `agent/created` 时的初始 `seat`。当磁盘新增 `advisors/<id>/skills/<slug>/SKILL.md` 或 `cabinet.yaml` 更新席位 `skills`/`skillMode` 时，上游 `SkillRegistry.collect()` 持续命中旧缓存，活会话无法感知变更。
- **非法 `name` 拖垮整席技能 Provider**：读码核验 [`packages/cabinet-core/src/roster/capabilities.ts`](../../../packages/cabinet-core/src/roster/capabilities.ts) 第 301–331 行，`parseSkillFrontmatterMeta` 仅检查 `name !== ''`，未校验上游 [`vendor/dsh/packages/skill/skill/src/index.ts`](../../../vendor/dsh/packages/skill/skill/src/index.ts) 第 21 行强制约束 `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`。一旦 `advisors/<id>/skills/` 中存在任意 1 个含中文、大写或下划线 `name` 的技能，上游 `validateCandidate` 抛错会导致 `listLayerCandidates` 跳过整个 `cabinet-seat-skills:<seatId>` provider（连随包内置技能一并丢失）。
- **共享自建技能绕过单席隔离与档位校验**：读码核验 [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 三档预设下的 `skill-filesystem` 配置，其直接扫描 `<dshHome>/cabinet/skills/`，完全绕过 `capabilities.skills.mode: scoped`、`metadata.tiers` 与 `metadata.requires-tools`，使任意共享技能无差别暴露给 `cabinet-sealed` / `cabinet-external` 及 `scoped` 席位，且不跟随自定义 `cabinetHost.config.dataDir`。

## 根因（读码确认）
1. `installScopedSkillProviders` 未保留 `control.invalidate` 句柄且静态闭包绑定 `seat` 快照；
2. `parseSkillFrontmatterMeta` 未与上游 `SKILL_NAME` 正则契约对齐；
3. `<cabinetHome>/skills/` 交由预设层 `skill-filesystem` 无过滤扫描，而非经席位作用域 `cabinet-seat-skills` 统一过滤。

## 复现
1. 启动会话后，在运行态 `<cabinetHome>/advisors/<seatId>/skills/demo-skill/SKILL.md` 写入合法技能，在同一活会话发下一轮消息，观察 `<available_skills>` 未更新。
2. 在 `<cabinetHome>/advisors/<seatId>/skills/bad/SKILL.md` 写入 `name: 财务复核`（含中文），触发该席位 `ctx.skills.list()`，观察上游 `validateCandidate` 抛错并导致整席 `cabinet-seat-skills:<seatId>` 全部内置技能消失。
3. 在 `<dshHome>/cabinet/skills/web-only/SKILL.md` 声明 `metadata.tiers: [cabinet-external]`，观察 `cabinet-sealed` 席位仍可通过预设层 `skill-filesystem` 看到该技能。

## 修复方案（已选定：方案 A）
- **方案 A（已选定：单源收口进 `cabinet-seat-skills` + 保留 `control.invalidate` + 校验 `SKILL_NAME`）**：
  1. 在 `parseSkillFrontmatterMeta` 强制校验 `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`，非法技能单条跳过并记日志警告；
  2. `installScopedSkillProviders` 按 agent 持有 `control.invalidate`，`list()` 动态读取 `host.getSeatById(seat.id)`，并暴露 `host.invalidateSkillCatalog()`；
  3. 将 `<dataDir>/skills/` 迁入 `cabinet-seat-skills` 统一按 `tiers`/`requires-tools` 过滤，并**同步修改 `cordis.patch.yml`、`headless.patch.yml` 与 `tools/dev/overlays/profile-patch-headless.yml`**（遵守 Gate 8 Headless 同源检查）。
  - 代价：须同步改动 `cordis.patch.yml` / `headless.patch.yml` / `profile-patch-headless.yml` 并补充组合与热刷新测试。
- **方案 B（否决）**：仅修 `control.invalidate` 与 `SKILL_NAME`，保留 `skill-filesystem` 现状。
  - 代价：不碰 YAML 组合，但 `<dshHome>/cabinet/skills/` 仍会绕过三档天花板与 `scoped` 隔离，且不支持自定义 `dataDir`。

## 修好定义
1. `parseSkillFrontmatterMeta` 严格校验 `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/` 并保留 `metadata.title` 解析；单个非法技能仅被跳过，不拖垮同席内置与合法自定义技能。
2. 活会话运行时新增 `advisors/<id>/skills/<slug>/SKILL.md` 或 `<dataDir>/skills/<slug>/SKILL.md` 并调用 `host.invalidateSkillCatalog()` 后，同一活会话 `ctx.skills.list()` 立即返回新技能；`<dataDir>/skills/` 严格遵守 `tiers` / `requires-tools` 与自定义 `dataDir`。
3. `cordis.patch.yml`、`packages/dsh-smart-assistant/headless.patch.yml` 与 `tools/dev/overlays/profile-patch-headless.yml` 三处同源，通过 `pnpm check`、Rung 4 真实组合测试、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`（`去向：none`）。

## 修复记录
- `capabilities.ts` 新增 `SKILL_NAME_RE` 硬校验与 `metadata.title` / `metadata.seats` 解析；`skill-provider.ts` 捕获 `control.invalidate()`、动态读最新 `SeatSpec`、接入 `host.invalidateSkillCatalog()` 并收口 `<dataDir>/skills/` 统一过滤；同步更新 `cordis.patch.yml`、`headless.patch.yml` 与 `profile-patch-headless.yml`。
- `tests/core/v6-slice1-foundations.spec.ts`、`tests/host/v6-slice1-host-wiring.spec.ts`、`pnpm check`、`pnpm pack-parity`、`pnpm release-smoke` 与 `pnpm bootstrap-guards-smoke` 全绿。
