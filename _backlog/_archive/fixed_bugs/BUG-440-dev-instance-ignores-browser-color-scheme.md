---
status: 已修
severity: P2
opened: 2026-12-05
---

# BUG-440：dev 实例固定浅色，不跟随浏览器深浅色

> 严重级别：P2（纯外观、无数据损失、可一键恢复；但「默认跟随系统」这条预期在 `pnpm start` 交出的实例上失效，且交接行没有任何提示）｜发现：2026-12-05（`pnpm start` 交接实例 + CDP 实测）｜状态：已修（归档）｜审查：agent — `node checks/test/run.mjs --lane checks`（108/108，含本次新增 8 条主题契约单测）+ `pnpm verify`（17/17）+ 实机 CDP 采证（固定 light 时交接行说明「不跟随」；切「跟随系统」后同一深色浏览器渲染为 dark，截图见验收证据）｜去向：none
> 可关闭：是

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 定性、选型与修好定义 | 完成 | 本卡「根因」「修复方案（已选）」「修好定义」 |
| S2 | `preflight-core` 的 boot 主题契约提取 + 单测（含负例） | 完成 | `probes/cdp/preflight-core.mjs` 的 `inspectThemeBoot`；`tests/checks/preflight-core.test.mjs` 8 条 |
| S3 | preflight 接线（人类可读 `theme:` 行）与 `start.sh` 交接行（复用/新起两条路径） | 完成 | `probes/cdp/webui-preflight.mjs`、`tools/dev/start.sh`；两条路径各实跑一次 |
| S4 | 文档同变更 + dev 实例实测恢复「跟随系统」 | 完成 | `docs/reference/commands.md`、`docs/guides/run-ops.md`、`probes/cdp/README.md`；CDP 切「跟随系统」后 `dark=true`、`--dsw-alias-bg-base` = `#09090b` |
| S5 | 收口：checks lane + `pnpm verify`，卡迁 `_archive/fixed_bugs/` | 完成 | 见「验收证据」 |

## 现象与现场证据

- 2026-12-05 22:47 用 `pnpm start` 起 dev Web，preflight 绿后交接 `http://127.0.0.1:56800/?token=…`。
- 用 [`probes/cdp/cdp-driver.mjs`](../../../probes/cdp/cdp-driver.mjs) 起 headless Chrome 打开该 URL，settle 4.5s 后读页面：
  - `matchMedia('(prefers-color-scheme: dark)').matches` → `true`（宿主系统/浏览器是深色）；
  - `document.documentElement.dataset.dsThemeSource` → `"light"`；
  - `document.body.hasAttribute('data-ds-dark-theme')` → `false`；
  - `getComputedStyle(document.body).backgroundColor` → `rgb(248, 249, 251)`（正是本包 `--dsw-alias-bg-base` 的浅色值 `#f8f9fb`）。
- 再用 CDP `Emulation.setEmulatedMedia` 把 `prefers-color-scheme` 强制成 `dark` 后重读：四个值一字不变 —— 页面既不响应媒体查询翻转，也没把偏好解析成 dark。
- DOM 里 boot 内联脚本原文是 `const preference = "light"`：Host 注入的就是 `light`，不是浏览器探测失败或首帧闪一下。
- `runtime/harness-home/profiles/dev/cordis.patch.yml` 末尾有：

  ```yaml
  - id: ui-theme
    name: "@deepseek-ai/dsh-client-ui-theme"
    config:
      preference: light
  ```

  该文件 mtime 为 `2026-12-05 09:43`；22:47 这次启动只重写了同目录 `cordis.yml`，没有动它。
- 对照证据：`~/.dsh/profiles/*/cordis.patch.yml` 与 `~/.dsh` 根层都没有 `ui-theme` 行 —— 同一浏览器、同一份代码，只要 profile 不写这条，默认就走 `system`。

## 根因（读码确认 / 假设）

- 缺省本应跟随系统：[`vendor/dsh/packages/client/ui-theme/src/theme-settings.ts`](../../../vendor/dsh/packages/client/ui-theme/src/theme-settings.ts) 的 `DEFAULT_PREFERENCE = 'system'`，可选值是 `light | dark | system`。
- 只有 `system` 才读媒体查询：[`boot-theme.ts`](../../../vendor/dsh/packages/client/ui-theme/src/boot-theme.ts) 的 body 脚本里 `systemDark = preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches`，`dark = preference === 'dark' || systemDark`；[`client/index.ts`](../../../vendor/dsh/packages/client/ui-theme/src/client/index.ts) 的 `buildSnapshot()` 用同一个分支算 `resolvedId`。所以 Host 一旦给出 `light`，浏览器深色在任何时刻都不会生效。
- `preference` 是 `Volatile` 配置字段（同文件 `Config`）：Appearance 行的 `setTheme` 写持久 scope，Loader 把 volatile 变更就地写回 profile 的 `cordis.patch.yml`。因此一次「浅色」选择会留下一条永久压过系统偏好的显式值，而 dev 实例是同一个 profile，重启再多次也复现。
- 本插件不是根因：token override 是成对的 `{ light, dark }`（[`chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 的 `GROK_BOT_DSW_TOKENS`），样式表也带 `body[data-ds-dark-theme]` 分支（[`chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 的 `SEMANTIC_VARS` 与各处 dark 覆盖）—— 只要 active scheme 真的是 dark，这些面会跟着翻。
- **（假设）这条 pin 是谁写下的尚未确认**：可能是人工在 Appearance 点过「浅色」，也可能是早前调试/驱动 UI 的会话留下（文件 mtime 09:43 只给出时间点）。此假设保留在卡上，不擦掉。

## 复现

1. 把系统/浏览器切到深色，确认 `matchMedia('(prefers-color-scheme: dark)').matches === true`。
2. 让目标 profile 的 `cordis.patch.yml` 带上 `ui-theme` 的 `config.preference: light`（本仓 `dev` profile 现状即是）。
3. `pnpm start`，打开交接的 URL：整页浅色；DevTools 里 `document.documentElement.dataset.dsThemeSource` 是 `light`，`document.body` 没有 `data-ds-dark-theme`，与步骤 1 的媒体查询结果矛盾。
4. 反证：同一浏览器，删掉该行或改成 `system`（等同在 Appearance 选「跟随系统」）后重启 —— 页面应转深色。

## 修复方案（已选：A + 一次性的状态复位；B/C 不采纳）

- **方案 A（已选，启动期显性化 + 契约守卫）**：preflight 从已取到的 index 里解析 boot 主题契约（`const preference = "…"` 与 boot 样式里的 `@media(prefers-color-scheme:dark)`），打一行 `theme: …`：
  - `preference=system` → 说明跟随浏览器；
  - 具体值 → 说明「固定为 X，本页不会跟随浏览器」，并给恢复路径（Settings → 外观 → 跟随系统）；
  - 契约漂移（偏好缺失/未知、`system` 却没有深色媒体查询、非 `system` 却带媒体查询）→ 直接红。
  `tools/dev/start.sh` 把这一行搬进交接 banner（复用与新起两条路径都搬），这样「交出去的实例是什么外观、为什么」不再需要人去反推媒体查询。
- **方案 B（不采纳）**：`setup.sh` 剥掉 profile 的 appearance 固定项。代价是静默销毁人工选择，且与「profile 是可丢弃状态、但选择是人做的」相冲突 —— 本仓只应该让选择可见，不该替人改。
- **方案 C（不采纳，上游话题）**：区分「从未选择」与「显式选浅色」的持久层语义。属 `vendor/dsh` 的 `ui-theme` 行为，本仓不可改；若上游要做，走 `等人拍板`。
- **状态复位（一次性，非代码）**：本机 dev profile 里那条 `preference: light` 经产品自己的写入路径（Appearance → 跟随系统）复位，使人的浏览器深色立刻生效；代码修的是「不再静默」，不是「替人改偏好的默认值」。

## 修好定义

1. `pnpm preflight <dev-url>` 输出恰好一行 `theme: …`：`system` 时说明跟随浏览器；具体值时说明它不跟随浏览器并给出恢复路径；且该行不改变退出码。
2. `pnpm start` 的交接 banner 含同一句「外观：…」，**复用已有实例**与**新起实例**两条路径都含。
3. 契约漂移必须红：index 的 boot 脚本缺 `preference`、取值不在 `light|dark|system`、`system` 却没有 `@media(prefers-color-scheme:dark)`、或非 `system` 却带该媒体查询 —— 四种都要被 `tests/checks/preflight-core.test.mjs` 的负例覆盖并让 preflight 退出非零。
4. dev 实例实测：Appearance 切到「跟随系统」后，同一个深色浏览器下 `body[data-ds-dark-theme]` 出现、`--dsw-alias-bg-base` 变成深色值 `#09090b` —— 证明「跟随浏览器」链路在本组合里真的通（不是只有一行文案）。
5. `pnpm verify` 绿；文档同变更（`docs/reference/commands.md` 的 preflight 行、`docs/guides/run-ops.md` 的交接/排障、`probes/cdp/README.md` 的脚本表）。

## 验收证据

- `node checks/test/run.mjs --lane checks` → `108 executed (108 passed)`（本次新增 `tests/checks/preflight-core.test.mjs` 8 条：3 种合法取值 + 5 条负例）。
- `pnpm verify` → `17 checks passed`（含 Gate 13 链接、Gate 15 缺陷卡索引/元数据）。
- 实机（headless Chrome，宿主 `prefers-color-scheme: dark`）：
  - 修前 `pnpm preflight` 对 `dev` 实例打 `theme: preference=light fixed (… will not follow the browser's dark/light scheme …)`，交接 banner 同步出现「外观：固定 light——不跟随浏览器深浅色」；
  - 在 Settings → 外观 点「跟随系统」后立即：`dataset.dsThemeSource = system`、`body[data-ds-dark-theme]` 出现、`--dsw-alias-bg-base = #09090b`、`--dsw-alias-bg-layer-1 = #141419`（本包 dark override 生效），`.dsha-home-anchor.active` 底色变 `rgb(20,20,25)`；
  - `pnpm start --fresh` 重起后交接 banner 变为「外观：跟随浏览器深浅色（preference=system）」，同一浏览器的 `preview`（`runtime/tmp/scratch/bug440/dark-follow-1440x900.png`）整页深色。
- profile 侧落盘：`runtime/harness-home/profiles/dev/cordis.patch.yml` 的 `ui-theme.config.preference` 由 `light` 变 `system`（经产品 Appearance 行写入，未手改）。
