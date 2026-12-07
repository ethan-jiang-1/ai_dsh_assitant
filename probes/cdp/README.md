# probes/cdp/ —— CDP 驱动、首屏预检与截图取证

> 面：show
> **装：** 底层无头 Chrome DevTools 协议驱动（`cdp-driver.mjs`，含 `evalFn`/`waitFor`/`fillControl`/`pressShortcut`/`drainDiagnostics` 通用原语）、薄探索工具箱（`explore-kit.mjs`，含 `auditCurrentPage`/`sweepFocusRingClips`/`safeClick` 原生系统弹窗防死锁守卫）、Web 首屏预检（`webui-preflight.mjs` + `preflight-core.mjs`）、整页/视口截图与 DOM 抽取（`webui-shots.mjs`）、零 Key 冻结回放端到端 CDP 旅程（`webui-frozen-journeys.mjs` + `frozen-journeys-core.mjs`）、以用户视角逐屏走查与脏态隔离 UI↔落盘体检（`webui-ux-walk.mjs` + `ux-walk-dirty-seed.mjs`、`pnpm walk` / `pnpm walk:dirty`）及服务/参数辅助（`probe-service.mjs`、`probe-utils.mjs`、`prefix-proxy.mjs`）。

| 脚本 | 证明什么 |
|---|---|
| `cdp-driver.mjs` + `explore-kit.mjs` | 零外部依赖的通用 CDP 探索原语（`evalFn`、`waitFor`、`fillControl`、`pressShortcut`、`drainDiagnostics`）与 Cabinet 一键页体检（`auditCurrentPage`、`sweepFocusRingClips`、`safeClick` 跳过 macOS 原生 `pickDirectory` 阻塞弹窗） |
| `webui-preflight.mjs` | 交付给用户的 URL 能交换 token、拉取 combo classic-script 并组起 boot graph；boot 主题契约成立（`const preference` 与深色媒体查询一致），并有一行 `theme:` 指明本页跟随浏览器还是被固定成单一配色 |
| `webui-shots.mjs` | 某一屏真实渲染成什么样（截图 + 可选 DOM 轮廓） |
| `cdp:journeys` | 冻结回放下的关键旅程（含 `/dsh/` 子路径反代）能走通并落盘 |
| `webui-ux-walk.mjs` | 用户的整条点击路径能到达每个一级面，且不出现贴底滚动、缺 CSS 的 `dsha-*`、`session-` 截断、原始 `<!--` 注释泄漏、半透明告警胶囊、正文被悬浮输入遮挡、主动焦点环裁切（`.dsha-board-item`/`.dsha-reader-tab`）、`390×844` 移动端输入框压扁或控制台/网络报错；加 `--dirty-seed`（`pnpm walk:dirty`）则在隔离临时 home 预埋逾期/作废承诺、不可信冲突、待确认专事与边界交付物，加跑 UI↔落盘交互绊线 |
