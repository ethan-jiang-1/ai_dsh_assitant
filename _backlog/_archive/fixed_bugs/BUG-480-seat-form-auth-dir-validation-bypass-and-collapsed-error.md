---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-480：「我的幕僚」席位表单添加授权目录绕过校验爆英文 `HTTP 400`，且高级区校验报错后 `<details>` 不自动展开

> 严重级别：P1（表单校验缺口与不可见报错：在「新增/编辑席位」点击「添加」授权目录不校验路径合法性，接受相对路径/重复路径并展示原始英文 `confidential`；提交后才向宿主发 `POST /api/cabinet.seat` 触发 `HTTP 400` 并在中文界面弹出原始英文 `"Invalid authorizedDirs."`；此外色值/ID/授权目录等字段在折叠 `<details>` 内出错时提交失败却保持折叠，用户根本看不到出错字段）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe2-interactions.mjs` `TEST 5`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe2-interactions.mjs` `TEST 5`）：
  1. 在 `dsha-seat-dir-path` 填入 `relative/bad/path` 点击「添加」：`notice: null`，列表直接写入 `"relative/bad/path [只读 · confidential]"`；
  2. 将 `dsha-seat-color` 设为 `not-a-color` 后折叠 `dsha-seat-form-advanced` 并点「保存」：横幅报错 `"色值须为十六进制颜色（如 #0f766e）。"`，但 `detailsOpen: false`，用户看不到色值输入框；
  3. 修正色值、保留已添加的 `relative/bad/path` 点「保存」：触发 `http 400: /api/cabinet.seat`，横幅展示未本地化英文 `"Invalid authorizedDirs."`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)：
  - 第 314–319 行 `addAuthDir()` 仅检查 `newDirPath.trim()` 非空，未校验 `/`/`~/` 绝对路径前缀与重复项；
  - 第 175–186 行 `submitDraft()` 仅校验尚未点击「添加」的 `pendingDir`，未校验 `draft.authorizedDirs` 数组，且在高级区字段（`id`/`color`/`authorizedDirs`）报错时未自动展开 `dsha-seat-form-advanced`；
  - 第 37–43 行 `fmtSeatErr()` 未本地化 `Invalid authorizedDirs.` 宿主报错。

## 复现

1. 打开「我的幕僚 → 新增专席」，填写显示名并展开「高级安全与权限设置」。
2. 在授权目录输入 `relative/bad/path` 点击「添加」→ 无提示直接加入列表；点「保存」→ 请求 400 并显示 `"Invalid authorizedDirs."`。
3. 将色值改为 `bad`，收起高级设置再点「保存」→ 顶部报错但高级设置保持折叠。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 为 `addAuthDir` 与 `submitDraft` 补齐绝对路径/`~/` 前缀及去重校验，高级区字段报错自动展开 `advOpen`（`dsha-seat-form-advanced`），并将宿主 `Invalid authorizedDirs.` 映射为本地化提示。

## 修好定义

1. 相对路径与重复授权目录在点击「添加」即拦截并提示本地化错误。
2. 折叠态高级区字段报错时 `<details data-testid="dsha-seat-form-advanced">` 自动展开定位错误字段。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证 `relative/path` 拦截与非法 ID 自动展开折叠高级区。
- 实机 Chrome CDP 复测添加 `relative/bad/dir`：`notice: "授权目录须为绝对路径或 ~/ 开头。"`、`addedRelative: false`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
