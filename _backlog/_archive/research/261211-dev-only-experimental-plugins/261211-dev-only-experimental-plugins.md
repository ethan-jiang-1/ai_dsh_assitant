---
topic: 幕僚台开发态借用 DSH 开发者工具（--debug）与发行零依赖技术支撑
intent: 一页讲清目标、底层加载机制、实测结论、技术盲区审计与落地收口清单
---

# 开发态借用 DSH 开发者工具（`--debug`）与技术隔离支撑

## 0. 一句话结论

开发幕僚台时，通过 `pnpm start -- --debug` 借用 DSH 自带的「Developer tools（检查器三件套）」排障；普通 `pnpm start` 与发出去的产品包对它保持**完全零依赖**。

- **已经跑通**：[`tools/dev/overlays/debug.overlay.yml`](../../../../tools/dev/overlays/debug.overlay.yml) 已挂好三件套，[`tools/dev/start.sh:55`](../../../../tools/dev/start.sh) 已映射 `--debug`，且在默认预构建 `lib/` 模式下实测激活全绿。
- **深入技术面后的 3 块收口（已结案归档见 [`261211-dev-only-experimental-isolation-hardening.md`](../../settled_issues/261211-dev-only-experimental-isolation-hardening.md)）**：
  1. **封堵 4 条发布泄漏口**：门禁动态读取 `vendor/dsh/packages/experimental/*/package.json` 作为唯一事实源，同时守住 `cordis.patch.yml`、`headless.patch.yml`、`package.json`（含 `peerDependencies`）与 `packages/dsh-smart-assistant/src/**` 导入；
  2. **修复 `--debug` 账本串用 Bug**：`start.sh` + `instance.ts` 记录启动参数，防止普通 `pnpm start` 静默复用挂着实验包与明文抓包的 `--debug` 实例；
  3. **纠偏文档与 Note**：同步更新 `run-ops.md`、`dev-loop.md`、`debug.overlay.yml` 文件头与 2026-11-29 Agent Note。

---

## 1. 底层技术机制：为何能“开发态零声明加载、发布态零依赖”

1. **上游 BFS 传递依赖注入（不依赖 `tsx` 也不依赖本仓 `package.json`）**：
   - [`vendor/dsh/apps/cli/package.json:49`](../../../../vendor/dsh/apps/cli/package.json) 声明了 `@deepseek-ai/dsh-experimental-inspector-profile`；
   - [`inspector-profile/package.json:44-48`](../../../../vendor/dsh/packages/experimental/inspector-profile/package.json) 依赖三个子包（`inspector`、`session-inspector`、`client-ui-stats`）；
   - 启动时 [`dsh-app-boot/src/profile.ts:318-360`](../../../../vendor/dsh/packages/boot/app-boot/src/profile.ts) 的 `collectInstallationScopePackages` 对安装闭包做 BFS 遍历并注入运行期 ESM/CJS 解析拦截层。只要 DSH 宿主带着 `inspector-profile`，`debug.overlay.yml` 即可在 `lib/` 与源码模式下直接解析。
2. **两个需知晓的隐性脆点**：
   - `debug.overlay.yml` 拆写了 bundle 内部 3 个子包名，上游若重构子包拆分只会影响 dev `--debug`（[`tests/checks/dev-tab-probe.test.ts:742-756`](../../../../tests/checks/dev-tab-probe.test.ts) 已有目录静态校验）；
   - `inspector` 的 `lib/worker.js` 与 `lib/devtools/**` 由 [`inspector/tsdown.config.ts:23-35`](../../../../vendor/dsh/packages/experimental/inspector/tsdown.config.ts) 随 `build:lib` 一并产出，[`tools/dev/prepare.sh:69-75`](../../../../tools/dev/prepare.sh) 全量构建时会建齐，但其幂等探针不单独探测 `lib/devtools`。

---

## 2. 已定边界与安全/耦合事实

1. **只借用「开发者工具」这一档**：DSH 插件页（`OPTIONAL_BUNDLES`，[`vendor/dsh/packages/util/official-bundles/src/bundles.ts`](../../../../vendor/dsh/packages/util/official-bundles/src/bundles.ts)）其余实验包未单独点名前一律不进 dev overlay，也不进发行包。Computer Use 另由 [`notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md`](../../../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md) 否决。
2. **`captureFetch: true` 为全明文零脱敏抓包**：[`network.ts:74,229-230`](../../../../vendor/dsh/packages/experimental/inspector/src/host/inspection/network.ts) 直接导出 `[...headers.entries()]`（含 `Authorization` 等凭据），不进常规 `pnpm start`、更不进发行包；虽然端口动态（`port: 0`）且 `/inspector/devtools/cdp` 走连接鉴权，但直连 Worker WS 仅靠随机 UUID 保护。
3. **分清 `debug.overlay.yml` 混绑的三类对象**：① 上游实验包 3 个（纯 dev 借用）；② 上游正式包 `ui-trajectory`（核心 patch 隐藏、`--debug` 解禁）；③ 本仓发行自带开关 `cabinet-host.config.diagnosticsCommand`（[`packages/dsh-smart-assistant/src/index.ts:46`](../../../../packages/dsh-smart-assistant/src/index.ts) 默认 `false`）。整份 overlay 仅适用于 Web profile (`dev`)，不适用于 headless (`dev-task`)。
4. **自研探针的软耦合**：[`tools/dev/dev-probe-core.ts:571-610`](../../../../tools/dev/dev-probe-core.ts) 消费 `/inspector/devtools/cdp` + `DSHInspector.getCordisTree`（住 `tools/dev/`、不进发行包，未挂载时降级返回 `{ ok: false, mounted: false }`）。

---

## 3. 实测验证（2026-12-11，Node 24.23.0）

执行 `pnpm start -- --debug` + `pnpm dev:probe --json`（测后已清理进程）：
- 确认走默认预构建 `[dsh] launching from built vendor lib/`（证伪旧草稿“`lib/` 模式找不到包”的误判）；
- `preflight` 全绿，客户端合并包载入 `ui-trajectory`、`experimental-inspector`、`session-inspector`、`client-ui-stats`；`livePluginInventory` 为 `157/215 active`（`inactiveEnabled: []`）；
- `liveInspectorTree` 返回 `{ ok: true, mounted: true }`；`/inspector/devtools/` 鉴权返回 `302`；
- 快捷键 `Cmd/Ctrl+Shift+.`（`inspector.toggle`）在 [`inspector/src/client/bottom/page.tsx:71-79`](../../../../vendor/dsh/packages/experimental/inspector/src/client/bottom/page.tsx) 全平台注册。

---

## 4. 技术漏洞审计与落地收口（由实施卡承接）

### 4.1 发行零依赖 4 条门禁盲区（动态唯一事实源）

`vendor/dsh/packages/experimental/` 下存在大量**不带 `dsh-experimental-` 前缀**的实验包（如 `@deepseek-ai/dsh-cua`、`@deepseek-ai/dsh-action-cards`、`@deepseek-ai/dsh-tool-ralph`、`@deepseek-ai/dsh-tool-session-query`、`@deepseek-ai/dsh-terminal-panel`、`@deepseek-ai/dsh-webhook`），因此不能维护手工影子名单，而应直接扫描 `vendor/dsh/packages/experimental/*/package.json`：

| 泄漏口 | 原先盲区 | 加固目标 |
|---|---|---|
| `cordis.patch.yml` | Gate 8 仅硬编码 8 个旧包名且用原文子串 `includes` | 改查解析后 `collectCordisRows`（含 `group: true`）的 `name`，合并动态实验包集合 |
| `headless.patch.yml` | Gate 8 完全未扫黑名单 | 同步纳入 Gate 8 禁止包名扫描 |
| `packages/dsh-smart-assistant/package.json` | Gate 6a 只拦 `dependencies`/`optionalDependencies`，放行 `peerDependencies` 写实验包 | Gate 6a 禁止全部运行时依赖段（含 `peerDependencies`）出现实验包 |
| `packages/dsh-smart-assistant/src/**` | Gate 1/6/12 均未禁止 `src/host`/`src/client` 导入实验包 | Gate 12 AST 扫描模块说明符（含子路径），阻断所有实验包导入 |

### 4.2 Dev 实例账本串用 Bug

[`tools/dev/start.sh:110,197`](../../../../tools/dev/start.sh) 与 [`tools/dev/instance.ts:141-204`](../../../../tools/dev/instance.ts) 未记录 `dshArgs`，导致先跑 `pnpm start -- --debug` 再跑普通 `pnpm start` 时静默复用 `--debug` 实例。修法：账本记录 `dshArgs`，`--check` 严格比对启动参数，并向后兼容缺省 `dshArgs` 的旧账本。

### 4.3 手册与 Note 纠偏

- [`docs/guides/run-ops.md`](../../../../docs/guides/run-ops.md)：第二档改为 `pnpm start -- --debug` 并补齐 `client-ui-stats`；纠偏 L27（已禁用的 `Plugin Inventory`）与 L35（已禁用的 `/export`）；
- [`tools/dev/overlays/debug.overlay.yml`](../../../../tools/dev/overlays/debug.overlay.yml)：文件头改推 `pnpm start -- --debug`（并注明手工 `--patch` 用绝对路径）；
- [`docs/guides/dev-loop.md`](../../../../docs/guides/dev-loop.md)：§三补一句指向 `debug.overlay.yml` 与 `run-ops.md` §二；
- [`notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md`](../../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)：统一 L20/L30 门禁口径并补齐 `client-ui-stats`。
