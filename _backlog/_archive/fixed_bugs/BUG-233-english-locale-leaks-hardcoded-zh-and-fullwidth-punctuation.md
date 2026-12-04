---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-233：`/ask`、`/routine` 与流程规则/进展视图在英文模式下仍混出硬编码中文与全角标点

> 严重级别：P2（切换英文界面后，命令面板与卡片中仍直接暴露中文标签、中文错误提示和全角括号）｜发现：2026-12-04（源码 `git grep` 审计确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 检查 [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts)：
   - 第 99 行 `/ask` 命令选项徽章硬编码传 `'zh'`：`badge: tierCode(x.preset, 'zh')`（英文模式仍显示「断网」「外联」「协调」）；
   - 第 116 行 `/routine` 命令触发结果与异常硬编码中文：`showCabinetToast(res.notice ?? '当前没有可处理的新文件。', { tone: 'warning' })` 与 `fmtErr(e, 'zh')`。
2. 检查 [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L58)：
   - `tierBadge(seat.preset)` 漏传 `lang` 参数，依赖默认函数；而同页已持有 `const lang = useProductLang()`。
3. 检查 [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L127)：
   - 英文文案末尾混用全角右括号：`tr(..., 'Specialist Handoffs (${String(dispatches.length)}）', lang)`。
4. 检查 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts#L90)：
   - `showCabinetToast(tr('直接在此交代新事项即可', 'Start any new matter right here'), ...)` 依赖模块全局默认值，未显式传入最新语言参数。

## 根因（读码确认）

- 命令注册回调（`registerCabinetCommands`）与部分组件在重构文案时漏传或写死 `'zh'`，且英文字符串拼接残留中文全角括号 `）`。

## 复现

1. 将界面语言切换为英文（`en`）。
2. 在对话输入框触发 `/ask` 或 `/routine`（在无收件箱文件或报错时），以及查看主理人「Progress & Files」面板标题与流程规则卡片。
3. 观察到 `/ask` 徽章仍为「断网/外联/协调」、`/routine` 跳过提示仍为中文、「Specialist Handoffs (...）」带全角中文括号。

## 修复方案（候选，未选定）

- **方案 A**：统一将 `tierCode(x.preset, currentProductLang())`、`tr('当前没有可处理的新文件。', 'Nothing to process right now.', currentProductLang())`、`fmtErr(e, currentProductLang())`、`tierBadge(seat.preset, lang)` 与半角 `)` 对齐（代价：纯局部替换，~5 处改动）。
- **方案 B**：补一条静态/单测守卫扫描 `src/client/` 内 `tr(..., 'zh')` / 裸中文字符串漏国际化问题（代价：需少量检查脚本维护）。

## 修好定义

- 全部修复 `composer-controls.ts`（`tierCode(..., currentProductLang())`、`/routine` 跳过提示走 `tr(..., currentProductLang())`、`fmtErr(e, currentProductLang())`）、`routines-panel.ts`（`tierBadge(seat.preset, lang)`）、`session-views.ts`（`Specialist Handoffs (${String(dispatches.length)})` 半角括号）及 `brand-and-home.ts`（显式传 `currentProductLang()`）；并巡检 `src/client/` 消除同类硬编码。
- 回归测试在 `en` 语言环境下验证 `/ask`、`/routine`、流程规则与进展视图无中文及全角标点泄漏。

## 验收证据

- [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts)、[routines-panel.ts](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts)、[session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：清除残余硬编码 `zh` 与英文文案中的全角括号。
