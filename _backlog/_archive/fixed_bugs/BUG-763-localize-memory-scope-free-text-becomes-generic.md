---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-763：自由文本 `scope` 被当枚举本地化：英文 scope（如「Q4 planning」）显示成「通用」，丢掉真实适用范围

> 严重级别：P2（`localizeMemoryScope` 把不在 12 键 map 里的 ASCII 文本一律回「通用」；但 `remember_preference` 的 scope 是自由文本（schema 示例：研发团队预算 / 对外沟通））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红） ｜ 去向：none

## 抓法

合同定向探索：读 `remember_preference` 的 tool schema 与 `localizeMemoryScope` 的兜底；直接调函数看 `Q4 planning` 的结果。

## 现象与现场证据

- 实跑：`localizeMemoryScope('Q4 planning','zh')` → `通用`（`node --import tsx/esm -e …`，本轮已跑）。
- 读码 `client/contract/i18n-labels.ts:167-173`：`const hit = MEMORY_SCOPE_MAP[key]`（12 键枚举：preference/rule/project/…）；未命中时 `if (lang === 'zh' && !CJK_RE.test(scope) && ASCII_WORD_RE.test(scope)) return '通用'`。
- `host/brain-hooks.ts:260` 的 `remember_preference` schema：`scope: { type: 'string', description: 'Where this rule applies, e.g. 研发团队预算 or 对外沟通.' }` —— 自由文本，不是枚举。
- `client/panels/memory-remembered-view.tsx:146` 渲染 `适用范围：${localizeMemoryScope(proposal.scope, lang)}`。

## 根因（读码确认）

- 旧代码是 `作用域 ${proposal.scope}` 原样显示；新代码把未知 ASCII scope 折成「通用」，把用户/模型写的真实范围（「Q4 planning」「研发团队预算」的英文版）抹掉。本地化应只翻已知枚举，未知自由文本应保留。

## 复现

1. `node --import tsx/esm -e "import('./packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts').then(m=>console.log(m.localizeMemoryScope('Q4 planning','zh')))"` → 通用。
2. 渲染 MemoryHub 的 why 详情，state 里 `memoryProposals[0].scope='Q4 planning'` → 显示 `适用范围：通用`。

## 修复方案（候选，未选定）

- 方案 A：未命中 map 时原样返回 scope，不再把 ASCII 文本折成「通用」（代价：zh 会出现英文自由文本，但那是数据不是 UI 枚举）。
- 方案 B：只对确认为枚举的旧值（preference/rule/…）做映射，其余一律原样（代价：要判断是否为枚举）。
- 方案 C：让 `remember_preference` 的 scope 成为受控枚举并做映射（代价：改 schema/存量）。

## 修好定义

- 值域：`localizeMemoryScope('Q4 planning','zh')` → 原样 `Q4 planning`；已知枚举 `preference` → 个人偏好；中文原样。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-763 unknown free-text memory scope is preserved, not collapsed to 通用')`。
- 表示：不再把未知 ASCII scope 折成「通用」。
- 时序：渲染时只读映射。
- 相反证据：`chinese-locale-purity` 的 `适用范围：个人偏好` 断言仍绿。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 的 `localizeMemoryScope` 去掉未知 ASCII → `通用` 的兜底，返回 scope 原文。
- 回归：新增 BUG-763 it（修前红 → 修后绿）。
