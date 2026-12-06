---
status: 排查中
severity: P2
opened: 2026-12-06
---

# BUG-447：DSH 0.2.2 `/permission` 斜杠命令在禁用 `ui-permission` 后仍泄漏至输入栏菜单，且 `v55-slash-menu-purified` 探针假绿漏检

> 严重级别：P2（V5.5 零困惑 UX 回归 + 浏览器探针假绿：非技术用户可在 `/` 菜单误切只读/完全访问沙箱预设）｜发现：2026-12-06（DSH 0.2.2 迁移后实机 CDP 探索性测试）｜状态：排查中

## 现象与现场证据

- 按 [docs/contracts/product.md](../../docs/contracts/product.md) L39 契约，禁用 `ui-permission` 旨在隐藏输入栏左下角权限控件、设置权限行与 `/permission` 命令，避免桌面高管误切沙箱/只读预设。
- 在实机运行中的 `0.3.0` dev WebUI（`http://127.0.0.1:53434`，DSH `0.2.2-rc.5`）通过真 Chrome CDP 在主理人输入框键入 `/` 实测返回 5 条菜单项：
  1. `文件 / file`
  2. **`权限 / permission — 切换权限预设（沙箱模式与审批策略）`**（泄漏！）
  3. `模型 / model`
  4. `routine`
  5. `指定协作幕僚 / ask`
- 与此同时，既有浏览器门禁 `pnpm walk:dirty` 中的 `v55-slash-menu-purified` 在同一页面上报告 `ok: true, count: 5, bad: []`，**未能检出该泄漏**。

## 根因（读码确认）

1. **宿主命令未随 `ui-permission` 关闭**：在 DSH `0.2.2` 中，`/permission` 命令由宿主侧插件 `permission-presets`（`vendor/dsh/packages/interaction/permission-presets/src/index.ts:257`）直接注册进 `ctx.commands`；[cordis.patch.yml](../../packages/dsh-smart-assistant/cordis.patch.yml) L355 仅禁用了客户端 `ui-permission`（`@deepseek-ai/dsh-client-ui-permission-presets`），宿主注册的 `/permission` 仍通过 `ui-commands` 暴露在 `/` 菜单中。
2. **探针正则在 0.2.2 菜单 DOM 改版后退化为空转**：[webui-ux-walk.mjs](../../probes/cdp/webui-ux-walk.mjs) L564 使用 `/\/(goal|compact|permission|export|cabinet-diagnostics|feedback|skill)\b/i` 匹配菜单项文本，但 DSH `0.2.2` 的斜杠菜单项 DOM 渲染去掉了前导 `/`（直接渲染为 `权限 permission 切换权限预设…`），导致带 `\/` 的正则对所有禁用命令恒返回空数组（假绿）。

## 复现

1. 启动 `pnpm start -- --fresh`（DSH `0.2.2-rc.5`），打开主理人对话界面。
2. 在底部输入框键入 `/`，观察弹出菜单中出现「权限 `permission` 切换权限预设（沙箱模式与审批策略）」。
3. 运行 `pnpm walk:dirty`，观察 `v55-slash-menu-purified` 仍输出 `ok: true, count: 5, bad: []`。

## 修复方案（候选，未选定）

- 方案 A（推荐）：确认 `permission-presets` 插件在 `vendor/dsh` 中无其他必需依赖后，在 `cordis.patch.yml` 显式禁用 `permission-presets`（并登记入 `docs/contracts/product.md` override 台账），同时修复 `probes/cdp/webui-ux-walk.mjs:564` 的正则使其匹配无前导 `/` 的命令名并增加负控用例（代价：需验证禁用 `permission-presets` 不影响 `sandbox-policy` 或 `approval` 服务启动；若影响包公开覆盖表则需走产品契约同步）。
- 方案 B：保留宿主 `permission-presets`，在 `ui-commands` 或 `cabinet-host` 层拦截/隐藏 `/permission` 命令展示，并同步修复 `v55-slash-menu-purified` 探针正则（代价：若 `commands` 服务未提供按名隐藏原语，维护复杂度高于直接禁用插件）。
