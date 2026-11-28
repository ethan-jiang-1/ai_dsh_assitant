---
status: 已修
severity: P2
opened: 2026-11-28
---

# BUG-078：席位表单缺标签与克隆剥离清单、空白会话缺席位标识、记忆编辑器缺实时行数且审计表缺表头色标

> 严重级别：P2（次要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（客户端 986 行 `< 1,000`）与无头 Chrome CDP 实机走查（`fix-05`–`fix-10`）｜去向：none（既定原型交互对齐）
> 可关闭：是

## 症状

1. **席位表单（`06`/`07`/`08`）**：新增/编辑/克隆表单只有 `placeholder` 无字段标签（填入值后无法分辨徽章、颜色、可咨询席位），新增表单 ID 占位仍含英文 `id (advisor-1)`；安全克隆缺少原型中的「继承项 vs 强制剥离项」两栏清单预览。
2. **空白会话英雄区（`13`）**：0 轮席位点开后，只显示 `高管幕僚台 · 综合协调档`，用户看不到正在与哪位幕僚对话（姓名、徽章、密级）。
3. **记忆与冲突（`09`/`10`/`22`）**：`*MEMORY.md` 编辑器顶部缺少实时 `N / 200 行` 状态标签；左栏「幕僚与档案」图标入口未提示未决冲突数；冲突卡未显示来源席位名与「现行原结论 / 待裁决新观察」对照色块。
4. **审计流水（`23`）**：表格缺少表头与 Outcome（红/橙/绿）状态胶囊。

## 根因（已确认）

1. [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 与 [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 此前为压客户端 `< 1,000` 行预算（当前 956 行）省略了字段标签、克隆对比卡、实时行数统计、表头/色标及 `conversation.hero.options` 席位识别条。
2. `vendor/dsh` `conversation.hero.options`（`kind: 'list', scope: 'session'`）可用且 `ctx.sidebarRight.mounted` 暴露当前会话 ID，但本仓客户端尚未挂载。

## 复现

1. 逐屏打开席位新增/编辑/克隆表单、0 轮空白对话页、「档案与冲突」Tab、「审计流水」Tab，均可见上述视觉/文案缺口。

## 修复关联

- `packages/dsh-smart-assistant/src/client/cabinet-panel.ts`
- `packages/dsh-smart-assistant/src/client/sidebar-slots.ts`
- `packages/dsh-smart-assistant/src/client/chrome/theme.ts`
- `packages/dsh-smart-assistant/src/client/index.ts`
- `tests/client/cabinet-ui-slots.spec.ts`

## 修好定义

1. 新增/编辑/克隆表单补齐清晰中文标签与中文占位符；克隆表单渲染「克隆继承项 vs 强制剥离项」双栏预览。
2. 通过原生 `conversation.hero.options` 槽位在 0 轮空白席位会话行展示席位彩色徽章、名称与密级（非席位会话返回 `null`）。
3. `*MEMORY.md` 编辑器实时显示 `N / 200 行`（绿/橙/红状态）；冲突卡展示来源席位名与双栏对比色块；左栏入口图标在待决冲突 `> 0` 时显示冲突计数角标；审计表补齐表头与红/橙/绿 Outcome 标签。
4. 客户端源码总行数严格 `< 1,000` 行（Gate 7 绿），Vitest 单测与实机 CDP 截图全量验证通过。

## 验收证据

- 单测：[tests/client/cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `dsha-hero-seat`、`dsha-nav-conflict-badge`、`dsha-mem-line-count`、克隆预览与审计表头；
- 实机 CDP 截图：`fix-05-clone-form.png`、`fix-06-edit-form.png`、`fix-07-brain-fixed.png`、`fix-08-audit-fixed.png`、`fix-10-handoff-hero-reader.png`；Gate 7 实测客户端源码共 986 行（`< 1,000`）。
