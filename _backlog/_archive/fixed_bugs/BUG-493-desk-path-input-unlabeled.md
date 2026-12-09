---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-493：工作台路径输入没有 label / aria / placeholder，误改一个字即可触发全席搬家

> 严重级别：P1（该输入决定整个工作台与所有席位的文件根；没有可访问名称，读屏用户无法知道自己在改什么，且旁边就是不可逆的“切换并搬家”）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `cabinet-panel.tsx` 的高级设置行：`inp(deskInput, setDeskInput, tid('dsha-desk-input', { key: 'desk', className: cls(sharedStyles.cabIn, styles.inDesk), disabled: isRelocating }))`，`inp()` 只传 className/disabled，没有 `aria-label`/`placeholder`/`id`。
- 同屏按钮为「选择目录 / 校验 / 切换并搬家」；没有相邻的 `<label>` 或说明文字与该输入关联。

## 根因（读码确认）

高级设置区域的 desk 路径输入从旧实现迁入 TSX 时只保留了 data-testid 与样式，名称信息一直依赖旁边的按钮语义（按钮不是 label），读屏无法把输入与“工作台目录”关联。

## 复现

1. 进入「我的幕僚 → 高级设置、原始档案与安全审计」。
2. Tab 到 `[data-testid="dsha-desk-input"]`。
3. 读屏只报“edit text”；输入框无 placeholder，无法从控件本身判断用途。

## 修复方案（选定）

给该 input 增加 `aria-label={t('工作台目录', 'Desk directory')}` 与 `placeholder`（路径示例）；把按钮组包进带 `role="group"` + `aria-labelledby` 的容器，说明“校验/搬家”作用对象。

## 修好定义

`[data-testid="dsha-desk-input"]` 的 `aria-label` 非空；读屏报出“工作台目录”；中英文可用；不影响现有路径校验与搬家逻辑。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
