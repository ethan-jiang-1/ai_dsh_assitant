# probes/ —— 证据与只读观察面（V2）

> 面：show ｜ 合同见 [`docs/policy.md`](../docs/policy.md)
> **装：** 面向真实浏览器的只读取证与 Web 首屏预检脚本。
> **不装：** 阻断提交或发版的裁决门禁（→ `checks/`）、持久改写仓库或生成物的工具（→ `tools/`）、运行态状态（→ `runtime/`）。

缺 Chrome 或缺可用 home 一律报 `BLOCKED`（exit 2），绝不冒充 PASS。

## 目录分组

| 目录 | 用途 |
|---|---|
| [`cdp/`](cdp/README.md) | 单页 Chrome DevTools 协议驱动、Web 首屏预检（`webui-preflight.mjs`）、截图/DOM 取证（`webui-shots.mjs`）、全路径与脏态体检走查（`webui-ux-walk.mjs` / `pnpm walk` / `pnpm walk:dirty`）与冻结回放式 CDP 旅程（`webui-frozen-journeys.mjs` / `pnpm cdp:journeys`） |
| [`diagnose/`](diagnose/README.md) | 离线只读多席现场还原与反模式体检探针（`pnpm diagnose [--cabinet] [--json]`） |
