---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-468：「我的幕僚」新增/编辑席位切到「情报外联档」时授权目录密级状态与下拉显示脱节，错误写入禁止的 `confidential` 导致保存失败

> 严重级别：P1（安全密级状态脱节与表单保存阻断：将席位能力档位切至 `cabinet-external` 后，授权目录密级下拉视觉显示为「内部」，但 React 状态 `newDirClass` 仍停留在 `'confidential'`，点「添加」或「保存」会写出外联档禁止的 `confidential` 目录，触发后端校验拒收）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `Z4-EXTERNAL-DIR` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-zone1-to-5.mjs` `Z4-EXTERNAL-DIR`）：
  1. 在「我的幕僚」点击「新增专席」→ 展开「高级安全与权限设置」；
  2. 将「能力档位」切换为 `情报外联档`（`cabinet-external`），下方密级 `<select>` 移除了 `confidential` 选项，界面显示为「内部」；
  3. 输入 `~/Documents/public-notes` 并点击「添加」；
  4. 页面实际添加的条目为：`~/Documents/public-notes [只读 · confidential]`，与下拉所见「内部」直接矛盾，且保存时被外联档密级规则拒绝。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 354–356 行切换 `preset` 为 `cabinet-external` 时仅把 `draft.clearance` 降为 `'internal'`，未同步把 `newDirClass` 从 `'confidential'` 重置为 `'internal'`，也未对已暂存或待提交目录执行 `external` 档位密级收口。

## 复现

1. 进入「我的幕僚」→「新增专席」→ 展开高级设置。
2. 将「能力档位」改为「情报外联档 · External Intel」。
3. 在「显式授权业务目录」填入 `~/Documents/public-notes` 并点击「添加」。
4. 观察已添加目录仍显示 `[只读 · confidential]` 且保存被拒。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 切换 `preset` 为 `cabinet-external` 时，同步将 `newDirClass` 由 `'confidential'` 重置为 `'internal'`（并将草稿中已存在的 `confidential` / 缺省密级目录同步降级为 `'internal'`），同时在 `addAuthDir` 与 `submitDraft` 中统一按 `effectiveDirClass = draft.preset === 'cabinet-external' && newDirClass === 'confidential' ? 'internal' : newDirClass` 收口。

## 修好定义

1. 切换「能力档位」至 `cabinet-external` 后，不手动碰密级下拉直接添加目录或保存，产出的目录密级为 `internal`（绝不为 `confidential`）。
2. 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts)：新增 `BUG-468` 回归，验证切至 `cabinet-external` 后授权目录密级下拉与状态同步重置为 `internal`，新增目录标记为 `[只读 · internal]` 而非 `confidential`。
- 实机 Chrome CDP 复测：`BUG-468 -> { b468Ok: true }`（目录 `/tmp/verify-ext-468 [只读 · internal]`）。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
