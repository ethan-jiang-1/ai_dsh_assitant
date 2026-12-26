# probes/cdp/ —— 浏览器 CDP 驱动与 Feature Map

> 面：show ｜ 零外部依赖的无头 Chromium CDP 驱动、首屏预检、冻结旅程与脏态 UI↔落盘体检。

## Sub-features

| 模块 | 职责 |
|---|---|
| `cdp-driver.ts` + `explore-kit.ts` | CDP 原语（`Network.enable`/`failedRequests`、`getNavigations()`、`setColorScheme()`、Linux Chromium 回退、`evalFn`/`waitFor`/`fillControl`/`pressShortcut`）与页体检（`auditCurrentPage`、`sweepFocusRingClips`、`withPageStyle` 几何负控、`safeClick`） |
| `app-ready.ts` | 显式冷启动交互就绪守卫 `waitForAppInteractive()`（等 onboarding 退场、移除 `#root[inert]`） |
| `webui-preflight.ts` + `preflight-core.ts` | 首屏契约：cookie token 交换、`/api/pluginInventory/list` `2xx`（`404` fail-loud）、combo classic-script、boot graph 与 `theme:` 配色校验 |
| `webui-frozen-journeys.ts` + `frozen-journeys-core.ts` | 零 Key 冻结回放 `J1–J12`（经 `/dsh/` `prefix-proxy.ts`、3× `dropWebSockets()` 闪断恢复、冷启 RPC 预算、并发双击单飞与会话 JSONL 零 `approval/asked` 断言） |
| `webui-ux-walk.ts` + `ux-walk-dirty-seed.ts` | 用户路径逐屏走查（`--lang`/`--scheme`、5 视口 + `390×844` 移动端、拖拽区遮挡 `evaluateWindowDragRegions`、焦点环裁切、跨面板角标一致性）；`--dirty-seed` 预埋逾期承诺/不可信冲突/待确认专事并校验 UI↔落盘 |
| `webui-shots.ts` + `probe-service.ts` + `prefix-proxy.ts` | 整页/视口截图与 DOM 抽取、优先 built `lib/bin.js` 的隔离服启停、`/dsh/` 子路径反代 |

## How to get to it

- 隔离交互查看：`pnpm e2e:ui`（`runtime/e2e/home`，绝不碰 `pnpm start` 的用户 dev home）。
- 自动化现场目录：`runtime/e2e/runs/<tool>-<stamp>-<rand>/`（成功自动清理，失败保留现场；手动清理走 `pnpm e2e:clean`）。

## Driving it

- 冻结端到端地板：`pnpm e2e`（`build` + `pnpm cdp:journeys`，~27s）
- 脏态 UI↔落盘体检：`pnpm walk:dirty`（或单面 `pnpm walk` / `pnpm preflight` / `pnpm shots`）
- 失败产物：CI 自动上传 `cdp-failure-evidence`（截图 + 失败请求 + DOM 摘要）。

## Gotchas

- **`#root[inert]` 冷启动阻塞**：onboarding 退场期 `#root` 仍带 `inert`；点击 composer 或开菜单前必须调用 `waitForAppInteractive()`（`app-ready.ts`），不要用固定 `sleep` 赌（BUG-1085/1086）。
- **macOS 原生选择器死锁**：`pickDirectory` 会拉起系统 `NSOpenPanel` 卡死无头 Chromium；交互点击统一走 `explore-kit.ts` 的 `safeClick` 跳过原生对话框按钮。
- **`/dsh/` 子路径前缀**：冻结旅程跑在 `prefix-proxy.ts` `/dsh/` 之后，前端静态资源与 API 路径绝不能硬编码根 `/` 跳过基准前缀。
- **零自找授权铁律**：`webui-frozen-journeys.ts` 校验每条旅程会话 JSONL 的 `approval/asked === 0`；任何自找授权弹窗都会直接红灯。
