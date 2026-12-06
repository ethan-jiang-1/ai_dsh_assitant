---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-455：DSH 0.2.2 新增 6 国语言（`de`/`ja`/`fr`/`es`/`ru`/`pt`）下幕僚台全部界面错退回中文而非国际通用英文

> 严重级别：P1（DSH 0.2.2 原生内置 8 国语言，非中文用户在设置中切换为德/法/西/俄/葡/日语时，DSH 宿主框架全部切换为目标语言，而幕僚台全部品牌、侧栏、底栏与操作按钮退回中文，造成中欧/中俄混杂不可读）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 多语言探索测试 + 读码确认）｜状态：修复就绪

## 现象与现场证据

- 实机切换语言为 `Deutsch`（`html.lang = "de"`）、`Français`（`"fr"`）、`日本語`（`"ja"`）：
  - 宿主设置弹窗与菜单已完整显示德/法/日语（`Einstellungen / Allgemein / Mehr`），而幕僚台品牌仍渲染 `私人幕僚台`，底栏仍渲染 `2记忆 / 1规矩 / 幕僚`，Dock 仍渲染 `采纳 / 保留原样 / 确认 / 忽略`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/i18n.ts`](../../packages/dsh-smart-assistant/src/client/chrome/i18n.ts) 第 8 行：
  `export const resolveProductLang = (active: string | undefined): ProductLang => typeof active === 'string' && active.trim().toLowerCase().startsWith('en') ? 'en' : 'zh'`
- 该实现假定宿主只有 `zh` 与 `en` 两种语言；升级到 DSH `0.2.2`（8 语言：`zh`/`en`/`ja`/`es`/`fr`/`de`/`ru`/`pt`）后，除 `en*` 外全部落入 `: 'zh'` 分支。

## 复现

1. 打开「设置 → 通用设置 → 语言」，选择 `Deutsch` 或 `Français`（或 `Español`/`Русский`/`Português`/`日本語`）。
2. 观察左栏品牌、事项看板、底栏与首屏文案：全部退回中文，与宿主拉丁/西里尔/日文壳体严重割裂。

## 修复方案（选定）

- 修改 [`packages/dsh-smart-assistant/src/client/chrome/i18n.ts`](../../packages/dsh-smart-assistant/src/client/chrome/i18n.ts) 的 `resolveProductLang`：仅当 `active` 为空/`undefined`（保持默认中文兜底）或以 `zh` 开头（`zh`、`zh-CN`、`zh-Hans`、`zh-TW` 等）时返回 `'zh'`；其余非空 BCP-47 locale（`en`、`de`、`fr`、`es`、`ru`、`pt`、`ja` 等）一律回退到国际通用英文 `'en'`。

## 修好定义

1. `resolveProductLang(undefined)` / `resolveProductLang('')` / `resolveProductLang('zh')` / `resolveProductLang('zh-CN')` 返回 `'zh'`。
2. `resolveProductLang('en')` / `'en-US'` / `'de'` / `'fr'` / `'es'` / `'ru'` / `'pt'` / `'ja'` 均返回 `'en'`。
3. 真实 Chrome 切换到 `Deutsch` / `Français` / `日本語` 时，幕僚台品牌与控件均渲染为英文（`Executive Cabinet` / `Memory` / `Rules` / `Team`），零非预期中文回退；单测与实机复测均绿。
