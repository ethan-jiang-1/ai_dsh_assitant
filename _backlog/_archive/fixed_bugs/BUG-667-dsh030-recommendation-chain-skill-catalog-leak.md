---
status: 已修
severity: P1
opened: 2026-12-16
---

# BUG-667：0.3.0 推荐链（action-cards / creation-recommendations / plugin-recommendations）默认启用，`personalized-pages` 与 `official-plugins` 泄漏进全部席位的模型可见技能目录

> 严重级别：P1（模型可见面泄漏，撞 persona 红线「桌面顾问不碰产品」，且 0.3.0 新增行为未被产品组合覆盖）｜发现：2026-12-16（活体模型自述 + dev 组合 dump + vendor 读码）｜状态：已修（修复结论：cabinet-core.patch.yml 禁用推荐链 6 行；dump 确认全 disabled，活体技能目录 16→14、personalized-pages/official-plugins 消失，主链路发送正常）｜审查：agent — diff 复核通过（6 行红线归属 cabinet-core；台账/atlas 同步；快照夹具无需再生）｜去向：none

## 现象与现场证据

- 活体（最强证据）：dev 实例真实会话中向模型提问「列出你本会话可用的全部技能名」，模型回答原文含：`..., market-sizing, memory-hygiene, morning-brief, official-plugins, personalized-pages, project-evidence..., ...`（完整原文存 `runtime/tmp/scratch/explore-030/out/report-leaks.json` → `skillReply`）。**`personalized-pages` 与 `official-plugins` 都是 0.3.0 新增推荐链注册的 bundled skill，不应出现在 cabinet 席位的技能目录**。
- 组合证据：`runtime/tmp/dev-config.yml`（精确逐行解析）：`action-cards`(L713)、`client-ui-action-cards`(L715)、`creation-recommendations`(L717)、`client-ui-creation-recommendations`(L719)、`plugin-recommendations`(L721)、`client-ui-plugin-recommendations`(L723) 全部 **ENABLED**。
- 读码证据：
  - `vendor/dsh/packages/interaction/action-cards/src/index.ts:143` —— `enabled: Schema.boolean().default(true).volatile()`，即 0.3.0 默认开启推荐引擎；
  - `vendor/dsh/packages/extensions/creation-recommendations/src/skill.ts:13-20` —— bundled skill `personalized-pages`，`invocation: { modelInvocable: true, ... }`，经 `ctx.skills.registerProvider(ctx.actionCards.skillProvider(candidate, ...))` 直挂技能目录；
  - `vendor/dsh/packages/extensions/plugin-recommendations/src/skill.ts:85-107` —— `official-plugins` 同机制注册；
  - 两者的目录描述（"plan a page or tool in this app… submit the proposal" / 官方插件推荐）与 [`personas/general.md`](../../packages/dsh-smart-assistant/personas/general.md) 的红线「You are a desktop advisor, not the product's maintainer: never modify product …」直接冲突。
- 泄漏机理：本仓对席位技能面的收敛手段是 `skill-filesystem` 的 `includeDefaultRoots: false` + 自有 skill provider 过滤（`src/host/tool-policy-hooks.ts` 的 `system-prompt/assemble` 段过滤只处理 `tool:`/`mcp:`/`mcp-resource-servers` 段），**不覆盖第三方 `ctx.skills.registerProvider`**；技能目录随 `skill` 工具目录文本进入每个席位的模型请求（活体已证）。
- 附带面：`client-ui-action-cards` 挂 `conversation.chat.turnTail`（回答下方卡片位）与 `settings.general.group.display.item`（设置开关）；推荐卡片在真实模型输出 action-card block 时出现在 principal 回答下方，与本 BUG 同根。

## 根因（读码确认）

0.3.0 上游把「回答下方推荐卡片 + 两个 modelInvocable bundled 技能」作为默认开启的新能力发布；本仓升级适配未把该链纳入 cabinet-core 的红线清单（对照：`preset-standard/ptc/minimal/cordis`、`cua-runtime`、`ui-cua`、`skill-office`、`message-feedback` 都有显式 disable），`action-cards.enabled` 默认 `true` 使 `registerProvider` 的技能绕过席位技能过滤直达模型目录。属「升级引入的默认行为变化未做产品裁剪」。

## 复现

1. `pnpm start` 打开 dev 实例，进入私人主理人会话。
2. 发送：「列出你本会话可用的全部技能名，逗号分隔」。
3. 回答中含 `personalized-pages` / `official-plugins` → 泄漏成立；`pnpm dsh --profile dev --dump-config` 确认 6 行推荐链均无 `disabled`。

## 修复方案（候选，未选定）

- 方案 A：`cabinet-core.patch.yml` 追加 6 行 disable（`action-cards`、`client-ui-action-cards`、`creation-recommendations`、`client-ui-creation-recommendations`、`plugin-recommendations`、`client-ui-plugin-recommendations`）（代价：推荐能力整体下线，符合 calm-cockiot 红线；需重生成 prompt-snapshot 夹具验证技能目录文本变化，`pnpm gen-personas` 无涉）。
- 方案 B：仅 `- id: action-cards / config: { enabled: false }`（代价：保留行但关引擎——需先确认 vendor 的 `enabled` 是 Config 键还是 Volatile 服务字段（`:143` 带 `.volatile()`，`- id:` patch 能否覆盖需验证；若不能覆盖则退方案 A）。
- 方案 C：在 `system-prompt/assemble` 段过滤里追加对 `skill-catalog` 段的 provider 名过滤（代价：治标不治本——卡片挂载面仍在，且过滤逻辑复杂化；不建议单用）。

## 修好定义

- 选定方案 A：`cabinet-core.patch.yml` 新增推荐链 6 行禁用；`docs/contracts/product.md` §三 台账新增 6 行；`pnpm docs:atlas` 再生且 check 绿。
- `pnpm dsh --profile dev --dump-config` 中 6 行均带 `disabled: true`；prompt-snapshot 套件绿（夹具不含泄漏技能，预期无需再生）。
- 活体验证：席位会话中问「列出可用技能」，回答不再含 `personalized-pages` 与 `official-plugins`。
