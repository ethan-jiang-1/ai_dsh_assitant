---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-469：「我的幕僚」新增席位空表单点「保存」报错指向折叠隐藏的技术字段「席位 ID」，而非可见必填项「显示名」

> 严重级别：P1（表单校验误导：V5.5 已将技术字段「席位 ID」收入折叠的 `<details>` 并支持留空自动生成，但用户未填「显示名」直接点「保存」时，校验报错却是「席位 ID 须为小写字母、数字或连字符（如 legal）。」，令普通高管完全不知该填哪里）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `C7-MY-TEAM-FORM` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-c4-c7-forms-proxy-dark-mobile.mjs` `C7-MY-TEAM-FORM`）：
  - 点击「新增专席」后直接点击「保存」，页面横幅提示：`emptySubmitNotice: "席位 ID 须为小写字母、数字或连字符（如 legal）。"`。
  - 此时「席位 ID」位于默认折叠的「高级安全与权限设置」`<details>` 内部，主表单只有「显示名」与「职责简介」可见。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 173–177 行在 `dname === ''` 时不会生成 `autoSlug`（`sid` 保持 `''`），而紧接着第 175 行先校验 `sid` 正则、第 177 行才校验 `dname === ''`，导致空显示名误落入 `sid` 格式错误分支。

## 复现

1. 进入「我的幕僚」，点击「新增专席」。
2. 不填写任何字段，直接点击「保存」。
3. 观察横幅提示「席位 ID 须为小写字母、数字或连字符（如 legal）。」而非「请填写席位显示名称。」。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) `submitDraft` 中将 `dname === ''` 校验移到 `sid` 正则与重名校验之前，确保空白提交精准提示「请填写席位显示名称。」；仅当用户主动填写了非法自定义 ID 时才提示席位 ID 格式错误。

## 修好定义

1. 新增席位空表单点「保存」，提示「请填写席位显示名称。」（英文 `Display name is required.`）。
2. 填了显示名但手动输入非法自定义席位 ID 时，仍正常提示席位 ID 格式校验错误。
3. 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts)：更新 `BUG-469` 断言，验证新增席位空表单提交优先提示可见必填项「请填写席位显示名称。」而非隐藏字段「席位 ID」。
- 实机 Chrome CDP 复测：`BUG-469 -> { notice: "请填写席位显示名称。" }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
