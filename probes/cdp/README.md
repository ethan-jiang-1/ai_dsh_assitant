# probes/cdp/ —— CDP 驱动、首屏预检与截图取证

> 面：show
> **装：** 底层无头 Chrome DevTools 协议驱动（`cdp-driver.mjs`）、Web 首屏预检（`webui-preflight.mjs` + `preflight-core.mjs`）、整页/视口截图与 DOM 抽取（`webui-shots.mjs`）、零 Key 冻结回放端到端 CDP 旅程（`webui-frozen-journeys.mjs` + `frozen-journeys-core.mjs`）、以用户视角逐屏走查与 UI 健康体检（`webui-ux-walk.mjs` + `pnpm walk`）及服务/参数辅助（`probe-service.mjs`、`probe-utils.mjs`）。

| 脚本 | 证明什么 |
|---|---|
| `webui-preflight.mjs` | 交付给用户的 URL 能交换 token、拉取 combo classic-script 并组起 boot graph |
| `webui-shots.mjs` | 某一屏真实渲染成什么样（截图 + 可选 DOM 轮廓） |
| `cdp:journeys` | 冻结回放下的 5 条关键旅程能走通并落盘 |
| `webui-ux-walk.mjs` | 用户的整条点击路径能到达每个一级面，且不出现贴底滚动、缺 CSS 的 `dsha-*`、`session-` 截断、正文被悬浮输入遮挡或控制台/网络报错 |
