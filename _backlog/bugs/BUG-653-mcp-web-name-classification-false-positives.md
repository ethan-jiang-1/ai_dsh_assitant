---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-653：`isBrowserOrWebTool` 的 MCP 名称关键词匹配过宽，`*_search_*` / `*_fetch_*` 类业务 MCP 被当成公网工具：非 URL 参数撞 URL 白名单被硬拒、`confidentialRead` 下整工具被拒

> 严重级别：P1（`BUG-638` 修复引入的功能回归：正常业务伴生 MCP 调用被 URL 白名单/机密污点规则误杀，且错误文案指向「浏览器/抓取工具」造成误诊）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：排查中

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts` 实测分类表：

  ```json
  [
    { "name": "mcp__crm__search_deals",      "isBrowserOrWebTool": true, "isBrowserMcpTool": false },
    { "name": "mcp__crm__fetch_contact",     "isBrowserOrWebTool": true, "isBrowserMcpTool": false },
    { "name": "mcp__linear__search_issues",  "isBrowserOrWebTool": true, "isBrowserMcpTool": false },
    { "name": "mcp__notion__search_pages",   "isBrowserOrWebTool": true, "isBrowserMcpTool": false },
    { "name": "mcp__github__search_code",    "isBrowserOrWebTool": true, "isBrowserMcpTool": false },
    { "name": "mcp__filesystem__search_files","isBrowserOrWebTool": true, "isBrowserMcpTool": false }
  ]
  ```

- 这些工具带业务参数时被 **URL 白名单** 硬拒（ToolPolicy 已授权、档位正常）：

  ```json
  "A2-a": { "blocked": true,
    "detail": "[拒绝原因] 严禁通过 mcp__crm__search_deals 访问非授权的本地或伪协议地址（D-99）。 / [影响范围] 已阻止浏览器或抓取工具借 file:/view-source:/javascript:/data: 等协议与控制字符变形读取本地磁盘或执行脚本。" }
  "A2-b": { "blocked": true, "detail": "...（crm://deals/1）..." }
  "A2-c": { "blocked": true, "detail": "...（/graphql）..." }
  "A2-d": { "blocked": true, "detail": "...（acme）..." }
  ```

  即 `{ target: 'D-99' }` / `{ uri: 'crm://deals/1' }` / `{ endpoint: '/graphql' }` / `{ link: 'acme' }` 全被当作 URL 校验。

- 持有 `confidentialRead` 污点的普通会话里，业务检索工具被整体定义为外联工具而硬拒：

  ```json
  "A2-e": { "blocked": true,
    "detail": "[拒绝原因] 当前会话已持有 confidentialRead 机密污点，严禁继续调用公网、浏览器或含 HTTP(S) 外链参数的工具 mcp__crm__search_deals。" }
  ```

  （对照 `A3-g`：同样污点下 `mcp__crm__export_deal({ note: 'hello' })` 放行 —— 差别只在工具名含 `search`。）

- 连带影响：`host/ifc-hooks.ts` 的异步 DNS SSRF 前置检查已改为按 `isBrowserOrWebTool(exec.name)` 触发，这些业务 MCP 的 `endpoint: 'https://crm.corp.internal/...'` 之类企业内部地址会在 guard 同步 SSRF 检查里被 `.internal` / 私网规则拒绝（同一根因的第二个出口）。

## 根因（读码确认）

- [`tool-catalog.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L584-L585) 新增的 `WEB_MCP_NAME_RE` 把 `fetch|web|http|https|url|curl|scrape|crawl|search|brave|tavily|exa|firecrawl|perplexity` 当作 **任意位置的分段** 匹配 **整个工具名**（含 `mcp__<server>__` 前缀之后的 action 段），于是 `mcp__crm__search_deals`、`mcp__filesystem__search_files` 这类**本地/业务**工具被升级成 web 工具。
- [`tool-catalog.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L610-L614) 的 `isBrowserOrWebTool` 直接用它返回 `true`，随后 [`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L305-L310) 的 `isPublicWebOrBrowser`、[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L375-L420) 的 section 4 URL 白名单、[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L316-L324) 的 `confidentialRead` 硬拒全部按「pubic web/browser」处理。
- `extractUrlArgs`（[`paths.ts`](../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L186-L199)）把 `target` / `uri` / `link` / `src` / `address` / `endpoint` 这些**通用业务字段名**都算 URL 键，因此业务 ID 也被送进 `isAllowedWebUrl`（仅允许 `https?://` 与 `about:blank`）。
- `BUG-638` 的真实目标是「补上 `mcp__fetch__fetch` / `mcp__chrome__*` 这类**浏览器/抓取服务**」，实现却用宽泛英文关键词匹配 action 段，把 `search` 等业务动词一并命中。

## 复现

1. 在 ToolPolicy 中为 `mcp__crm__*` 授权 `allowedTiers: ['cabinet-general','cabinet-external']`、`risk: 'read'`。
2. 以干净 `cabinet-general` 席位上下文调用 `checkHardGuardSync(ctx, 'mcp__crm__search_deals', { target: 'D-99' })` → 返回 `[拒绝原因] 严禁通过 ... 访问非授权的本地或伪协议地址（D-99）`。
3. 在同一上下文（或 `confidentialRead: true` 的上下文）调用 `checkHardGuardSync(ctx, 'mcp__crm__search_deals', { target: 'D-99' })` → 后者直接命中「confidentialRead 严禁继续调用公网、浏览器或含 HTTP(S) 外链参数的工具」。
4. 也可直接跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts` 看 `A2-*` 段。

## 修复方案（候选，未选定）

- **方案 A**：把 `WEB_MCP_NAME_RE` 收缩为**服务名优先**的匹配：只对 `mcp__<server>__` 的 `<server>` 段做关键词匹配（`fetch|browser|chrome|http|web|scrape|crawl|search-engine…`），或要求**整段 action 名**是 `fetch` / `web_search` / `fetch_url` / `http_fetch` 之一；业务 action（`search_deals`）不再升级为 web 工具。（代价：`mcp__fetch__fetch` 这类 action 名恰好是 `fetch` 的仍覆盖；若某服务把浏览器能力放在业务名 action 下，需由伴生声明 `channelKind: 'browser'`。）
- **方案 B**：保留名称推断作「可能外联」的粗分类，但把 URL 白名单/`confidentialRead` 硬拒限定为「**实际传入了 URL 形态参数**」（`extractUrlArgs` 的结果里存在 `https?://` 或危险 scheme）而非「任意外联参数名」，同时对非 URL 值只做 scheme 检查。（代价：`mcp__fetch__fetch({ url })` 仍受围栏；`mcp__chrome__navigate({ url: 'chrome://settings' })` 仍被拒；误杀不再发生，但 `target: '/v1/deals'` 这类伪协议形态不再被提前拦截。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
