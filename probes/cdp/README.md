# probes/cdp/ —— CDP 驱动、首屏预检与截图取证

> 面：show
> **装：** 底层无头 Chrome DevTools 协议驱动（`cdp-driver.mjs`）、Web 首屏预检（`webui-preflight.mjs` + `preflight-core.mjs`）、整页/视口截图与 DOM 抽取（`webui-shots.mjs`）、零 Key 冻结回放端到端 CDP 旅程（`webui-frozen-journeys.mjs` + `frozen-journeys-core.mjs`）及服务/参数辅助（`probe-service.mjs`、`probe-utils.mjs`）。
