---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-495：「新建规则」两个 `select` 与三个 `input` 无可访问名称，保存失败只有 toast 无字段级提示

> 严重级别：P1（流程规则的核心表单；负责幕僚与触发方式是决定规则行为的两项，读屏只能听到“组合框”与当前值，无法知道选的是什么；失败时也无法定位字段）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/audit/audit.json`）：`[data-testid="dsha-routine-form"]` 内两个 select 的 `aria/labelledby/labels` 全为空；三个 input（title/prompt/id）同样为空，只有 placeholder。
- `routines-panel.tsx` 的 `onCreate` 校验失败只调用 `toastWarn('请填写标题与执行指令…')`；没有 `aria-invalid`/`aria-describedby`，也没有聚焦首个缺失字段。

## 根因（读码确认）

表单只用 placeholder 充当视觉标签；`select` 没有 placeholder 可借用，两个下拉完全没有名称。校验走统一 toast，没有把错误状态写回字段。

## 复现

1. 进入「流程规则 → 新建规则」。
2. Tab 经过规则名称、负责幕僚、触发方式、执行指令、自定义 ID。
3. 读屏对两个 select 只报“组合框”与当前 option 文本；清空标题点保存，焦点仍在保存按钮，字段无错误标识。

## 修复方案（选定）

为五个控件补 `aria-label`（规则名称 / 负责幕僚 / 触发方式 / 执行指令 / 自定义 ID）；校验失败时给对应字段 `aria-invalid` 与 `aria-describedby` 指向错误文案，并聚焦首个缺失字段。

## 修好定义

五个控件的 `aria-label` 非空且中英文齐全；空提交后首个缺失字段获得焦点并带 `aria-invalid`；读屏能读出错误原因。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
