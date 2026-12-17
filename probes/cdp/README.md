# probes/cdp/ —— CDP 驱动、首屏预检与截图取证

> 面：show
> **装：** 底层无头 Chrome DevTools 协议驱动（`cdp-driver.ts`，统一收编 `Network.enable` / `failedRequests` 绊线、`lang`/`scheme`/`preloadScript`、`getNavigations()`/`setColorScheme()`、Linux Chromium 回退与 `evalFn`/`waitFor`/`fillControl`/`pressShortcut`/`drainDiagnostics` 通用原语）、薄探索工具箱（`explore-kit.ts`，含 `auditCurrentPage`/`sweepFocusRingClips`/`safeClick` 原生系统弹窗防死锁守卫与 `withPageStyle` 确定性几何负控）、Web 首屏预检（`webui-preflight.ts` + `preflight-core.ts`，对 `/api/pluginInventory/list` HTTP 404 fail-loud）、整页/视口截图与 DOM 抽取（`webui-shots.ts`）、零 Key 冻结回放端到端 CDP 旅程（`webui-frozen-journeys.ts` + `frozen-journeys-core.ts`，`J1–J12` 全程跑在 `/dsh/` `prefix-proxy.ts` 后并含 3× `dropWebSockets()` 闪断恢复、冷启 RPC 预算与并发双击单飞）、以用户视角逐屏走查与脏态隔离 UI↔落盘体检（`webui-ux-walk.ts` + `ux-walk-dirty-seed.ts`、`pnpm walk` / `pnpm walk:dirty`，支持 `--lang`/`--scheme`、`evaluateWindowDragRegions` 与 `evaluateCrossPanelConsistency`）及服务/参数辅助（`probe-service.ts` 优先 built `lib/bin.js`、`probe-utils.ts`、`prefix-proxy.ts`）。

| 脚本 | 证明什么 |
|---|---|
| `cdp-driver.ts` + `explore-kit.ts` | 零外部依赖的通用 CDP 原语与 `Network.enable`/`failedRequests`、`getNavigations()`、`setColorScheme()`，外加 Cabinet 一键页体检（`auditCurrentPage`、`sweepFocusRingClips`、`withPageStyle`、`safeClick` 跳过 macOS 原生 `pickDirectory` 阻塞弹窗） |
| `webui-preflight.ts` | 交付给用户的 URL 能交换 token、`/api/pluginInventory/list` 返回 `2xx`（`404` 响亮失败）、拉取 combo classic-script 并组起 boot graph；boot 主题契约成立（`const preference` 与深色媒体查询一致），并有一行 `theme:` 指明本页跟随浏览器还是被固定成单一配色 |
| `webui-shots.ts` | 某一屏真实渲染成什么样（截图 + 可选 DOM 轮廓） |
| `cdp:journeys` | 冻结回放下的 `J1–J12` 关键旅程经 `/dsh/` `prefix-proxy.ts` 子路径反代（含冷启 RPC 预算、3× `dropWebSockets()` 重连、并发双击单飞与零原生 `approval/asked` 授权断言）能走通并落盘 |
| `webui-ux-walk.ts` | 用户的整条点击路径能到达每个一级面（支持 `--lang <zh|en>`、`--scheme <light|dark>`），且不出现贴底滚动、缺 CSS 的 `dsha-*`、`session-` 截断、原始 `<!--` 注释泄漏、半透明告警胶囊、正文被悬浮输入遮挡、拖拽区遮挡控件（`evaluateWindowDragRegions`）、主动焦点环裁切（`.dsha-board-item`/`.dsha-reader-tab`）、`390×844` 移动端输入框压扁、英文暗色态 CJK 泄漏、跨面板角标漂移或控制台/网络报错；加 `--dirty-seed`（`pnpm walk:dirty`）则在 `runtime/e2e/runs/` 的隔离 home 预埋逾期/作废承诺、不可信冲突、待确认专事与边界交付物，加跑 UI↔落盘交互绊线（成功删现场，失败保留） |
