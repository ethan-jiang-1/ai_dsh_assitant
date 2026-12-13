---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-650：`mergeSkillFrontmatter` 与 `applyRuleProposalOnDisk` / `revertRuleProposalOnDisk` 破坏自定义技能元数据、记忆上限与并发记忆

> 严重级别：P1（纯核持久化数据完整性缺陷：更新自定义技能静默丢弃 `seats`/`tiers`/`title`；跨席规则写入突破 200 行记忆硬上限，撤回覆盖主理人后续编辑）｜发现：2026-12-13（E2E HTTP 与核接口实测）｜状态：已修 ｜ 去向：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- 运行 `probe-host-coordinators-and-routes.ts`（真实 HTTP `POST /api/cabinet.growth { action: 'save-skill' }`）及 `probe-extra-checks.ts` 实测 [`proposals.ts`](../../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L302-L315,L452-L509)：
  1. **更新技能静默丢弃 `seats` / `tiers` / 新增 `title`**：
     - 先 `save-skill` 新建 `slug: 'audit-playbook'`, `seats: ['finance']`（成功）；
     - 再 `save-skill` 更新同一技能，改为 `seats: ['finance', 'chief']`：HTTP 返回 **`200 { ok: true }`**，但磁盘 `skills/audit-playbook/SKILL.md` 的 frontmatter 仍是：
       ```yaml
       metadata:
         title: "审计手册新版"
         seats:
           - finance
       ```
       新增的 `'chief'` 完全丢失；同理，若原技能无 `  title:` / `tiers:` / `seats:` 块，更新时新增对应属性也会被 [`mergeSkillFrontmatter`](../../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L302-L315) 丢弃。
  2. **`applyRuleProposalOnDisk` 绕过 200 行 / 25 KB 记忆上限**：
     - 在已满 200 行的 `shared/MEMORY.md` 上执行 `applyRuleProposalOnDisk`，返回值 `appliedOk: true`，磁盘行数变为 **`201`**，完全绕过了 `checkMemoryCap` 与 25 KB 上限；且未用 `normalizeMemoryBullet` / 冲突检查（甚至对任意 `line.trim()` 做 `prevContent.includes(line)` 子串去重，若已有某行包含短文本作为子串也会误判已存在）。
  3. **`revertRuleProposalOnDisk` 整文件快照覆写误删后续修改**：
     - 采纳一条规则后，主人后续向 `shared/MEMORY.md` 新增 `- PRINCIPAL_LATER_EDIT: ...`；随后点击 `revert` 该规则，`revertRuleProposalOnDisk` 返回 `ok: true` 并整文件写回 `proposal.previousContent`，导致 **`PRINCIPAL_LATER_EDIT` 被无声抹除**（对比 `brain/proposals.ts` 的 `revertMemoryBullet` 则是按行精准删除）。

## 根因（读码确认）

- [`mergeSkillFrontmatter`](../../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L302-L315) 仅对旧 frontmatter 逐行替换 `name:`/`description:`/`  title:` 三行文本，原样保留其余旧 YAML 行而丢弃 `newRaw` 中新增或修改的 `seats:`、`tiers:` 等键。
- [`applyRuleProposalOnDisk` / `revertRuleProposalOnDisk`](../../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L452-L509) 直接用 `readFileSync` + 字符串追加/整份恢复 `previousContent`，未复用 [`applyMemoryBullet` / `revertMemoryBullet`](../../../packages/dsh-smart-assistant/src/core/brain/proposals.ts#L88-L169) 与 `checkMemoryCap`。

## 复现

1. 通过 `POST /api/cabinet.growth` `save-skill` 创建一个带 `seats: ['finance']` 的技能，再二次保存将 `seats` 改为 `['finance', 'chief']`，读取磁盘 `SKILL.md` 验证 `'chief'` 丢失。
2. 对 200 行 `shared/MEMORY.md` 调用 `applyRuleProposalOnDisk` 验证行数突破至 201 行；再向 `shared/MEMORY.md` 追加一条用户编辑后调用 `revertRuleProposalOnDisk`，验证用户后续编辑丢失。

## 修复方案（候选，未选定）

- **方案 A**：在 `mergeSkillFrontmatter` 使用真实 YAML 解析与合并（如 `yaml` `parse`/`stringify`）：以新提交的可编辑字段（`name`, `description`, `metadata.title`, `metadata.tiers`, `metadata.seats`）覆盖旧元数据而保留未触及的自定义 YAML 扩展键（如 `user-invocable`、`requires-tools`）；同时让 `applyRuleProposalOnDisk` / `revertRuleProposalOnDisk` 直接委托 `applyMemoryBullet` / `revertMemoryBullet`。（代价：YAML 重序列化会规范化旧文件注释与缩进，规则撤回与核心记忆逻辑完全统一。）
- **方案 B**：保留 frontmatter 行级编辑但结构化更新/插入 `metadata` 子块内 `title`、`tiers`、`seats`，并在规则应用/撤回处补调 `checkMemoryCap` 与单行匹配删除。（代价：手写 YAML 片段生成较易再遇缩进边缘情况，不如方案 A 彻底。）

## 修好定义
- `mergeSkillFrontmatter` 基于真实 YAML 解析合并 `name`/`description`/`metadata.title`/`metadata.tiers`/`metadata.seats`（保留未触及的 `user-invocable`/`requires-tools` 等扩展键，`patch` 分支继续保守）；
- `GrowthProposalRecord` 增补 `appliedBullet` 与 `previousLine`（带完整 JSDoc），`applyRuleProposalOnDisk`/`revertRuleProposalOnDisk` 直接委托 `applyMemoryBullet`/`revertMemoryBullet` 执行 200 行 / 25 KB 上限校验与非破坏性单行撤回；
- `tests/core/v6-slice2-growth-core.spec.ts` 与 `tests/host/cabinet-routes.spec.ts` 覆盖技能更新与规则上限/撤回保留后续编辑。

## 落地结果
- 已在 [`types.ts`](../../../packages/dsh-smart-assistant/src/core/types.ts)、[`proposals.ts`](../../../packages/dsh-smart-assistant/src/core/growth/proposals.ts) 与 [`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 落地方案 A；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
