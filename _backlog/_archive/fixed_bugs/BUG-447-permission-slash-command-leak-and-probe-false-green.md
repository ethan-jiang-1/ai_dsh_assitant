---
status: 已修
severity: P2
opened: 2026-12-06
---

# BUG-447：DSH 0.2.2 `/permission` 斜杠命令在禁用 `ui-permission` 后仍泄漏至输入栏菜单，且 `v55-slash-menu-purified` 探针假绿漏检

> 严重级别：P2（V5.5 零困惑 UX 回归 + 浏览器探针假绿：非技术用户可在 `/` 菜单误切只读/完全访问沙箱预设）｜发现：2026-12-06（DSH 0.2.2 迁移后实机 CDP 探索性测试）｜状态：已修（2026-12-06，方案 A 已落地）｜审查：agent — 机械全绿 + 实机 CDP 复核通过｜去向：none

## 现象与现场证据

- 实机 dev WebUI 输入 `/` 菜单暴露 `权限 / permission — 切换权限预设（沙箱模式与审批策略）`，同期 `pnpm walk:dirty` 的 `v55-slash-menu-purified` 因正则要求前导 `/` 返回 `ok: true, count: 5, bad: []`（假绿）。

## 根因（读码确认）

1. DSH `0.2.2` 的 `/permission` 由 `base/cordis.patch.yml:264` 宿主插件 `permission`（`@deepseek-ai/dsh-permission-presets`）注册，仅禁用客户端 `ui-permission` 不会移除命令（且 `permission` 无除 `ui-permission` 外的必需下游）。
2. [webui-ux-walk.mjs](../../../probes/cdp/webui-ux-walk.mjs) L564 正则要求前导 `/`，而 DSH `0.2.2` 斜杠菜单项文本去掉了前导 `/`。

## 复现

1. 启动 WebUI，输入框键入 `/`，观察出现「权限 `permission` 切换权限预设」。
2. 运行旧 `pnpm walk:dirty`，`v55-slash-menu-purified` 报告 `count: 5, bad: []`。

## 修复方案（已落地 · 方案 A）

- 在 [cordis.patch.yml](../../../packages/dsh-smart-assistant/cordis.patch.yml) 显式禁用 `- id: permission`（`disabled: true`），并同步登记进 [docs/contracts/product.md](../../../docs/contracts/product.md) Vendor Override 台账（通过 Gate 08 双向校验）。
- 修复 [webui-ux-walk.mjs](../../../probes/cdp/webui-ux-walk.mjs) L564 正则同时匹配带/不带前导 `/` 的禁用命令名与「切换权限预设」。

## 修好定义与验证证据

- [cabinet-composition.spec.ts](../../../tests/host/cabinet-composition.spec.ts) 新增 `disabledIds.has('permission')` 断言（先红 → 绿）。
- 实机重跑 `pnpm start -- --fresh && pnpm walk:dirty`：`v55-slash-menu-purified` 实测 `{"ok":true,"count":4,"bad":[]}`（菜单从 5 项降至 4 项，`/permission` 彻底消失），全 16 屏 + 5 视口绿，`pnpm check` 17/17 门禁绿。
