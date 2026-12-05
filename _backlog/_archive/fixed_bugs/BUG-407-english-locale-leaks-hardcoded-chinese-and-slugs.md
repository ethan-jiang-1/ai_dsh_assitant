---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-407：切换为英文界面（`locale: en`）后多处核心交互面泄漏硬编码中文或内部 slug，违背双语自由切换契约

> 严重级别：P1（直接违背 `docs/contracts/product.md`「用户可在 Settings 自由切换语言」契约：英文模式下开屏引导、预设名、右栏阅读器标签、报错 Toast 与宿主页头持续夹杂中文与内部 ID）｜发现：2026-12-05（实时 Chrome CDP 切英文验证 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在「设置 → 语言」切换为 `English` 后，本包多个一级核心面仍大面积泄漏硬编码中文或未翻译内部标识：
  1. **全部 12 张开屏/专席起手卡顶部标语（kicker）硬编码中文**：`深度思考`、`多事分办`、`定时与例行`、`公开调研`、`方案对比`、`事实核对`、`数字复算`、`口径核验`、`预算测算`、`决策备忘`、`步骤拆解`、`风险排查` 全部直接显示在英文标题上方。
  2. **三档能力预设名与简介硬编码中文**：会话顶栏、Hero 预设选择器与「设置 → Agent 预设」里始终显示 `综合协调档`、`情报外联档`、`内密核算档` 及中文说明。
  3. **右栏「溯源阅读」标签页标题永不随语言切换更新**：若打开交付物后再切英文，标签页永远停在 `溯源阅读`。
  4. **共享跳转辅助函数默认 `lang = 'zh'`**：在英文模式下通过 `openSessionAndClose` / `openSpecialistTarget` 触发错误提示（如原会话已归档或不存在）时，Toast 弹出中文 `原会话已归档或不存在。`。
  5. **宿主下发的中文文案直接覆盖前端英文回退**：空收件箱试跑返回 `notice: '收件箱当前为空，未唤醒...'`、核验页头返回 `'N/N 算术核验通过'`、降级原因返回 `'核验记录没有声明任何可复算的数字'`，在英文界面直接与英文拼接展示。
  6. **英文模式下 `tierLabel` 泄漏原始内部 slug**：在「我的幕僚」表单与「TA 记得的」隔离说明中直接暴露 `cabinet-general` / `cabinet-external` / `cabinet-sealed`（实时截图：`runtime/tmp/scratch/ux-audit/p3-11-english-cabinet.png` 中表单 `Tier` 下拉框直接显示 `cabinet-general`）。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 第 13–15 行（`tierLabel` 英文返回原 slug）与第 93–115、186、193 行（`HERO_STARTERS` / `SPECIALIST_STARTERS` 的 kicker 仅有一份中文字符串）。
- [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 第 29–31、133–135、227–229 行 presets `name`/`description` 仅为中文。
- [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 第 67–76 行仅传静态 `title()`，未按 `vendor/dsh` `ui-sidebar-right` 契约注册响应式 `sidebar.right.pane.tab.title` 槽位。
- [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 第 136、150、170 行 `safeOpenSession` 默认参数为 `'zh'` 而非 `currentProductLang()`，且调用方未传 `lang`。
- 宿主 [`packages/dsh-smart-assistant/src/host/routine-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) 第 387 行、[`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 第 356 行及 [`packages/cabinet-core/src/verify/verification-trust.ts`](../../../packages/cabinet-core/src/verify/verification-trust.ts) 第 159 行直接向客户端返回硬编码中文展示文案而非结构化 code/计数。

## 复现
1. 打开 Web UI → 左下角「更多 → 设置 → 语言」切换为 `English`。
2. 依次查看空白 Hero 页（见中文 kicker）、打开「我的幕僚 → + Add Seat」（见 `Tier` 下拉显示内部 slug `cabinet-general`）、点击收件箱流程的 `Run now`（若收件箱为空见中文 Toast）、打开含核验记录的交付物再切语言（见右栏 Tab 停留在 `溯源阅读` 且核验头含中文）。

## 修复方案（候选，未选定）
- 方案 A（客户端补全双语映射 + 宿主返回结构化 code）：为 `StarterTuple` 补双语 kicker、完善 `tierLabel` 英文展示名、`safeOpenSession` 默认改为 `currentProductLang()`、`reader-tab.ts` 注册 `sidebar.right.pane.tab.title` 响应 `useProductLang()`；宿主改返回 `skippedReason` / `verifiedCount` / `downgradeCode` 由客户端统一本地化。代价：前后端小幅改动即可清零核心英文面中文泄漏（`cordis.patch.yml` 预设名受限于上游单字符串 schema，可采用双语简名或客户端映射）。
- 方案 B（接入 DSH 原生 `ctx.locale.register` 命名空间 + 单测禁止 `en` 渲染出现 CJK 字符）：除方案 A 外，将全部文案收敛至正式词典并加自动化守卫。代价：重构面稍大，但能机械阻断未来再次引入双语漂移。

## 修好定义

- 补全 sidebar-slots、chrome/cards、reader-tab、reader-model、routines-panel 与 cordis.patch.yml 英文标签及文案映射，locale=en 时零硬编码中文与内部 slug 泄漏。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 5 · Wave 5）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)、[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)、[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
