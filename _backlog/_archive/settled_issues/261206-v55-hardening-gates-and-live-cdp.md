---
status: 已结
opened: 2026-12-06
---

# 收口：V5.5 长线质量与门禁纵深加固（竞态修复、Headless 对齐、Gate 8 机械校验、真链槽 HMR 与真浏览器 CDP）

> 立卡：2026-12-06 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 审查：通过（Slice H1–H3 全绿；真 Chromium `walk:dirty` 抓出真实 CSS 虫 `[data-slot="settings.action"]` 被上游 `display: contents` 内联样式覆盖并改为 `[data-slot="settings.action"] > * { display:none; }` 修复；`pnpm check` 59 文件 / 473 用例 + 17/17 门禁、`pnpm probe:gates` 18/18、`pnpm check:ui`、`pnpm pack-parity`、`pnpm release-smoke` 与 `pnpm bootstrap-guards-smoke` 全通过，零碰 `vendor/dsh`）
> 授权来源：针对 V5.5 改动面的架构与测试资产复盘，按长线工程质量补齐全部代码、门禁与端到端真机证据缺口。

## 外部结果三要素

- **触发**：V5.5 首轮落地虽通过既有单测与基础 `check:ui`，但复盘发现四类长线盲区：① `routines-panel.ts` 定时提醒跳转右栏用脆弱 `setTimeout(30)` 存在竞态风险；② `headless.patch.yml` 仍未同步禁用 `tool-goal` / `command-goal` / `command-compact`；③ Gate 8 只核对 Override 台账↔YAML 文本一致，未校验所有裸 `- id:` 在 `vendor/dsh/packages/bundle/` 中真实存在；④ 真实 Chromium CDP 与 `SlotTestRuntime` 尚未直接验证 `sidebar.right.tab.guide` 链槽接管、设置双栏净化、`/` 菜单裁剪及 V5.5 条件隐藏选择器。
- **用户得到**：长线稳固的 V5.5 基线——右栏跳转全链路走同一套跨会话竞态保护、Web 与 Headless 主理人工具集严格一致、上游改名/错拼在 Gate 8 立刻红灯、真链槽 HMR 与真 Chromium 对每项 V5.5 卖点提供不可伪造的运行态证明。
- **完成条件**：`Slice H1`、`Slice H2` 与 `Slice H3` 全部完成，且 `pnpm check`、`pnpm probe:gates`（18/18）、`pnpm check:ui`（含 `webui-preflight`、J1–J10 与全量 V5.5 CDP 断言）以及 `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke` 全绿。

## 验收标准

| 编号 | 验收项 | 验证方式 |
|---|---|---|
| AC-H1 | `routines-panel.ts` 复用 `openRightTabForSession` 消除 `setTimeout(30)` 竞态；`headless.patch.yml` 与 `profile-patch-headless.yml` 同步禁用 `tool-goal`/`command-goal`/`command-compact`；4 处文档与界面文案漂移清零 | `pnpm typecheck` + `tests/host/cabinet-composition.spec.ts` + `tests/client/companion-and-provenance.spec.ts` |
| AC-H2 | Gate 8 机械校验所有 `cordis.patch.yml` 裸覆盖 ID 与 `headless` 禁用项均存在于 `vendor/dsh/packages/bundle/`，且校验 `headless` 同步禁用 `preset-cabinet-general` 已移除的 `goal`/`compact` 项 | `tests/checks/v2-gates.test.mjs` + `pnpm probe:gates`（18/18 红灯命中） |
| AC-H3 | `slot-runtime-integration.spec.ts` 用真实 `TestRoot` + `renderSlotChain` 验证 `sidebar.right.tab.guide` 接管与卸载回退；`walk:dirty` 串跑 `webui-preflight` 并实测真 Chromium 下设置双栏、`/` 菜单、输入栏、右栏接管与渐进折叠 | `pnpm test` + `pnpm check:ui` + `pnpm release-smoke` |

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice H1 | 抽共享 `openRightTabForSession`（`reader-tab.ts` + `routines-panel.ts`）、同步 `headless` 禁用清单（`headless.patch.yml` + `profile-patch-headless.yml` + `cabinet-composition.spec.ts`）、清理 4 处文案/文档漂移（`product.md`、`customization.md`、`memory-hub-panel.ts`、`routines-panel.ts`） | 已完成 | `pnpm typecheck` 0 errors、`tests/host/cabinet-composition.spec.ts` 与 `tests/client/companion-and-provenance.spec.ts` 全绿 |
| Slice H2 | Gate 8 上游 bundle ID 存在性与 `headless` 对 `tool-goal`/`command-goal`/`command-compact` 一致性校核（`checks/gates/composition.mjs`、`checks/verify/run.mjs`、`docs/policy.md`）+ `tests/checks/v2-gates.test.mjs` / `tools/maintenance/probe-gates.mjs` 负控红灯 | 已完成 | `pnpm verify` 17/17 绿、`tests/checks/v2-gates.test.mjs` 26/26 绿、`pnpm probe:gates` 18/18 CATCH |
| Slice H3 | 真 `TestRoot` + `renderSlotChain` HMR 测试（`tests/client/slot-runtime-integration.spec.ts`）；`probes/cdp/webui-ux-walk.mjs` 串跑 `webui-preflight` 与全量 V5.5 Chromium 断言；修复真机曝出的 `[data-slot="settings.action"] > *` CSS 覆盖；全量回归与发包自检 | 已完成 | `pnpm check`（59 文件 / 473 用例 + 17/17 门禁）、`pnpm check:ui`（`verify:fast` 16/16 + `cdp:journeys` + `webui-preflight` + 5 视口 `walk:dirty` green）、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke` 全通过 |

## 审查

- **真机 CDP 暴露并清零的真实缺陷**：`probes/cdp/webui-ux-walk.mjs` 新增 `设置 · 消费级双栏净化`（经 `ui-settings-account` 两步菜单进入设置面板）时，发现上游 `vendor/dsh` `scoped-slots.tsx` 在 `[data-slot="settings.action"]` 元素行内注入 `style="display: contents"`，导致原本 `[data-slot="settings.action"] { display:none; }` 无法生效。已在 `packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts` 收敛为 `[data-slot="settings.action"] > * { display:none; }`（0 新增 `!important`），并在 `tests/client/companion-and-provenance.spec.ts` 同步断言。
- **验证摘要**：
  - `pnpm check && pnpm probe:gates`：`typecheck` + `test`（59 files / 473 tests）+ `verify`（17/17 gates）+ `probe:gates`（18/18 CATCH）。
  - `pnpm check:ui`：`build` + `tests/client`（7 files）+ `verify:fast`（16/16）+ `cdp:journeys` + `walk:dirty`（含 `webui-preflight` 与 8 项 V5.5 新断言 + 5 视口）全绿。
  - `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`：全通过（50 files 自包含 tarball、clean web/headless 启动 `/api/cabinet.state ok=true`）。
