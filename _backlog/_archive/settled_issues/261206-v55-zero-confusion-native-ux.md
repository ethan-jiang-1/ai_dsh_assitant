---
status: 已结
opened: 2026-12-06
---

# 收口：V5.5 零困惑原生桌面 UX 收口（消除 DSH 工程师暴露面、对话流降噪与正交单入口）

> 立卡：2026-12-06 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 审查：通过（Slice 1 + Slice 2 全量单测、门禁与真实 Chromium `pnpm check:ui` 全绿，零碰 `vendor/dsh`）
> 授权来源：用户本轮明确点名按 V5.5 调研方案分 Slice 1 / Slice 2 落地实施（研究正本：[261206-dsh-native-ux-audit-and-owner-decisions.md](../research/261206-zero-confusion-native-ux/261206-dsh-native-ux-audit-and-owner-decisions.md)）。

## 外部结果三要素

- **触发**：非技术高管桌面用户在当前 V5 界面中，仍会在首页、输入栏、对话流、`+`/`/` 菜单、左栏顶部与设置弹窗遇到 DSH 原生工程师选择（`工作区内修改`/`自动审查 [EXP]`、`综合协调档 ▾`、首页 `WorkspaceChip`、左栏顶部 `自动化任务`、`/skill` 13 个英文 slug、`/goal`、`/compact`、`/cabinet-diagnostics`、设置 `内置插件`/`Agent 预设`/`打开配置文件`/`显示代码工作视图`）以及自家多头重复入口。
- **用户得到**：纯净零困惑的 V5.5 桌面幕僚台：左栏 `私人主理人` 独占首位、输入栏单轨（`日常快答 / 深度研判` + 幕僚 + 纯模型选择）、对话正文默认 `compact` 聚焦结论与交付、`/` 菜单仅留 3–4 条业务命令、设置精简为「通用设置 + 模型」、右栏空态接管为「成果速览」、自家表单与记忆元标签渐进披露。
- **完成条件**：Slice 1 与 Slice 2 全部通过 `pnpm typecheck && pnpm test && pnpm verify` 与真实 Chromium `pnpm check:ui`（含 `webui-preflight` 零 pending entry、`cdp:journeys` J1–J10 与 5 视口 `walk:dirty`），且 `vendor/dsh` 零修改、Gate 7b / Gate 8 全绿。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查受影响域合同 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 与 [`docs/contracts/presets.md`](../../../docs/contracts/presets.md)、已实现 note [面向普通用户的桌面私人助理 UX](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)、已否决路线 [同屏双聊天框右抽屉与自造 UI 壳](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 及 [`_backlog/triggers.md`](../../triggers.md)：
  - 不重造平行 UI 壳，继续 100% 沿用 V5 DSH-Native-First：采用 `cordis.patch.yml` 声明式禁用独立插件、官方替换槽 `sidebar.right.tab.guide` 及极少量作用域 CSS（0 新增 `!important`）。
  - 遵守 `triggers.md` 既有边界：不篡改 `ctx.locale` 或用 CSS 伪元素替换 `placeholder.hero`；`WorkspaceChip` 仅在 `:has(.dsha-hero-wrap)` 挂载后条件隐藏，冷启动 `inert` 态保留兜底防死锁。
- **已知上游边界**：`ModelSelect` 点开仍保留原生两级菜单（`模型 >` / `思考力度 >`），Slice 1 修复 `composer-controls.ts` 中 `medium` 错折成快答的映射，确保两侧状态严格一致。

## 方案与取舍

分两片垂直交付：
1. **Slice 1（DSH 原生面净化、对话流 `compact` 与台账对齐）**：
   - `cordis.patch.yml`：移除 `command-goal`/`tool-goal`/`command-compact`，将 `ui-chat` 设为 `transcriptView: compact`，新增 15 条独立开发者 UI/命令插件禁用，并同步 `docs/contracts/product.md` Override 台账与 `docs/contracts/presets.md`；
   - Host：`/cabinet-diagnostics` 切为默认关闭（`CabinetHostConfig.diagnosticsCommand?: boolean`），由 `tools/dev/overlays/debug.overlay.yml` 显式打开；
   - Client：`composer-controls.ts` 修复 `medium -> deep` 映射并改名为 `日常快答 / 深度研判`（无英文 effort 后缀）；`theme-styles.ts` 条件隐藏首页 `WorkspaceChip`、模型 `triggerEffort`、`ContextMeter`、左栏顶部 `panelList`、设置 `open-document` 与 `developer-tools`（0 新增 `!important`，`[class*=] <= 23`）；同步更新客户端单测与 `webui-ux-walk.mjs`。
2. **Slice 2（正交导航、右栏接管与渐进披露）**：
   - 注册官方 `sidebar.right.tab.guide` chain 槽为「本事项 / 工作台成果速览」（附次级「浏览原始文件」入口）；
   - 客厅主场顶栏去冗余与 `我的幕僚 → 高级设置` 去重复页签；
   - 「规矩」内直连定时提醒详情、「新增幕僚 / 新建规矩 / 记忆与成果」渐进披露收口；补齐客户端契约测试与 `pnpm check:ui`。

## 验收标准

| 编号 | 验收项 | 验证方式 |
|---|---|---|
| AC-1 | 新增 15 条 `cordis.patch.yml` 裸覆盖与 `docs/contracts/product.md` 台账双向一致；移除 `command-goal`/`tool-goal`/`command-compact` 且 `ui-chat` 为 `compact` | `pnpm verify`（Gate 4 / 8） |
| AC-2 | 默认配置下不暴露 `/cabinet-diagnostics`；显式 `diagnosticsCommand: true`（`debug.overlay.yml`）时正常注册并在卸载后撤销 | `tests/host/cabinet-host-hmr-safety.spec.ts` |
| AC-3 | `composer-controls.ts` 将 `medium`/`high`/`max` 统一映射为深度态（`深度研判`），`off`/`low` 映射为`日常快答`，tooltip 零英文 effort 术语 | `tests/client/companion-and-provenance.spec.ts` |
| AC-4 | `theme-styles.ts` 新增 V5.5 净化 CSS 规则保持 0 新增 `!important` 与 `[class*=] <= 23`，且客户端无 pending 插件 | `pnpm verify`（Gate 7b）+ `webui-preflight` |
| AC-5 | 真实 Chromium 全流程（5 视口物理布局 + J1–J10 冻结旅程 + 规矩/幕僚/右栏交互）全绿 | `pnpm check:ui` |

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 | DSH 原生面声明式裁剪、`ui-chat: compact`、`/cabinet-diagnostics` dev-only、输入栏 `medium` 同步与条件 CSS 收口 + 台账与测试 | 已完成 | `pnpm test` (59 files / 471 tests)、`pnpm verify` (17/17)、`pnpm check:ui` (cdp:journeys + 5 视口 walk:dirty) 全绿 |
| Slice 2 | 右栏 `sidebar.right.tab.guide` 成果速览、客厅与高级设置正交收口、规矩直连详情与表单渐进披露 + 契约与全量验收 | 已完成 | `pnpm typecheck` 0 errors、`pnpm test` (59 files / 472 tests)、`pnpm verify` (17/17)、`pnpm check:ui` (7 files / 90 client tests + `verify:fast` 16/16 + `cdp:journeys` + 5 视口 `walk:dirty` green) |

## 审查

- **五级测试台阶证据台账**（见 [测试与评测宪法](../../../docs/testing.md) §五）：
  - **Rung 1（导出形态）**：`tests/composition/v2-bundle.spec.ts` — 验证 `lib/index.js` / `lib/roster.js` / `lib/client/index.js` 自包含构建、零 `export default` 及 Gate 7b 预算（`!important <= 20`、`[class*=] <= 23`、`>220` 字符行 `<= 426`、非空白字符 `<= 340,000`）。
  - **Rung 2（行为契约）**：`tests/host/cabinet-host-hmr-safety.spec.ts`（默认不暴露 `/cabinet-diagnostics`，仅 `diagnosticsCommand: true` 注册并在卸载撤销）、`tests/client/companion-and-provenance.spec.ts`（`medium -> deep`、`createRightSidebarGuide` 会话隔离/卡片跳转、自动 slug、定时提醒跳转 `scheduleTask`、记忆元标签渐进披露）、`tests/client/cabinet-ui-slots.spec.ts` & `tests/client/ux-invariants-contracts.spec.ts`。
  - **Rung 3（HMR-safety）**：`tests/client/slot-runtime-integration.spec.ts` — 将编译产物 `lib/client/index.js` 挂载进真实 `SlotTestRuntime` / `SlotRegistry`，校验 `sidebar.right.tab.guide` 带 `select` 契约注册、`en-US` 零中文泄露、`dsha-cab-tab-deliverables` 缺席以及 `handle.dispose()` 净卸载。
  - **Rung 4（真实组合 & 浏览器）**：`tests/host/cabinet-composition.spec.ts`（真实 `boot()` 校 15 条插件禁用与三档隔离）、`pnpm check:ui`（真实 Chromium 跑通 `cdp:journeys` J1–J10 与 5 视口 `walk:dirty` 含 `top-panellist-hidden`）。
  - **Rung 5（组装转录黄金）**：`tests/host/prompt-and-schema-snapshot.spec.ts` — 同步更新移除 `tool-goal` 后的 `cabinet-general` / `matter` / `ephemeral` 系统提示与工具 Schema 黄金快照并审查 diff（`6 insertions(+), 231 deletions(-)`）。
- **明确未覆盖 / 已知上游边界**：空白首页原生占位词 `placeholder.hero` 与 `ModelSelect` 点开后的原生两级菜单属 `vendor/dsh/` 上游范围（严守 Gate 5 零触碰 `vendor/dsh/`）；`composer-controls.ts` 已确保 `medium -> deep` 双向一致。
