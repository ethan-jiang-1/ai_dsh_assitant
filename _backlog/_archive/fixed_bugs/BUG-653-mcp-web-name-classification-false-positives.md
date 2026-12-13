---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-653：`isBrowserOrWebTool` 的 MCP 名称关键词匹配过宽，`*_search_*` / `*_fetch_*` 类业务 MCP 被当成公网工具：非 URL 参数撞 URL 白名单被硬拒、`confidentialRead` 下整工具被拒

> 严重级别：P1（`BUG-638` 修复引入的功能回归：正常业务伴生 MCP 调用被 URL 白名单/机密污点规则误杀，且错误文案指向「浏览器/抓取工具」造成误诊）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 58 spec 文件 528/528 + `pnpm verify` 17/17 + `probe-a` 36/36 ｜ 去向：none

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
- **同族第二出口（本轮探针新发现，A8-a）**：`BROWSER_MCP_NAME_RE` 同样对**整名任意分段**匹配 `edge`，于是业务工具 `mcp__knowledgeroot__edge_case_reader` 被 `isBrowserMcpTool` 判成浏览器工具，撞 5b 上传围栏被拒：

  ```json
  "A8-a": { "expectation": "ALLOW", "blocked": true,
    "detail": "[拒绝原因] 浏览器工具 mcp__knowledgeroot__edge_case_reader 引用了未授权的本地文件路径（…shared/HANDBOOK.md）" }
  ```

  同表对照 `A8-0`：`mcp__edge__lookup` / `mcp__chrome__lookup` / `mcp__safari__lookup` 判 true（正确），`mcp__crm__chromebook_inventory` 判 false（正确）—— 差别只在「服务名是 `edge`」还是「动作段里含 `edge_c…`」。该出口并入本卡修复。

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

## 修复方案（选定：方案 A，两个正则一起收口到单一分类函数）

- `tool-catalog.ts` 新增 `classifyMcpToolName(toolName)` 作为 `mcp__<server>__<action>` 语义的**唯一真源**，`isBrowserMcpTool` / `isBrowserOrWebTool` / `isMcpMutatingToolName` 都变成它的薄读取方（`tool-policy.ts` 不再第二次推断）。
- **浏览器/抓取判定按服务段**：`mcp__<server>__` 的 `<server>` 拆 `[-_]` 后按整 token 命中 `BROWSER_SERVICE_TOKENS`（`browser|playwright|chrome|chromium|cdp|devtools|edge|firefox|webkit|safari|puppeteer|selenium`）或 `WEB_SERVICE_TOKENS`（`fetch|web|http|url|curl|scrape|crawl|search|brave|tavily|exa|firecrawl|perplexity|serper|serp`）；动作段只有**整词**等于 `WEB_ACTION_NAMES`（`fetch|fetch_url|web_search|http_fetch|navigate|goto|open_url`）才升级。`mcp__playwright-mcp__` 前缀保持硬命中。
- 不选方案 B：它把围栏改成「实际传了 URL 才拦」，会放走 `target: '/v1/deals'` 这类伪协议形态，且没有解决「工具被整体定义为外联工具」引起的 `confidentialRead` 硬拒与错误文案。

## 修好定义

- `isBrowserOrWebTool` 对 `mcp__crm__search_deals`、`mcp__crm__fetch_contact`、`mcp__linear__search_issues`、`mcp__notion__search_pages`、`mcp__github__search_code`、`mcp__filesystem__search_files` 全部返回 `false`；对 `mcp__fetch__fetch`、`mcp__chrome__navigate`、`mcp__playwright-mcp__*`、`web_fetch`、`browser_*` 仍返回 `true`。
- `isBrowserMcpTool` 对 `mcp__knowledgeroot__edge_case_reader`、`mcp__crm__chromebook_inventory` 返回 `false`；对 `mcp__edge__lookup`、`mcp__safari__lookup`、`mcp__chrome__lookup` 仍返回 `true`。
- `checkHardGuardSync` 对业务 MCP 的 `{ target: 'D-99' }` / `{ uri: 'crm://deals/1' }` / `{ endpoint: '/graphql' }` / `{ link: 'acme' }` 全部放行；同一调用在 `confidentialRead` 会话里也放行；同一工具带 `{ path }` 不再触发浏览器上传围栏。
- 真浏览器/抓取工具的围栏一条不少：`mcp__chrome__navigate({ url: 'file:///etc/passwd' })` 与 `mcp__fetch__fetch({ url: 'http://127.0.0.1:8080/x' })` 仍被拒。
- `probe-a-ifc-mcp.ts` 的 `A2-*` 与 `A8-a` 由 FAIL 转 PASS（36/36）。

## 修复落地

- 代码：[`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts) 新增 `classifyMcpToolName` / `splitMcpToolName`（服务段 token 表 + 动作整词表），三个旧谓词改为薄读取方；[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts) 的 `channelKind` 推断改读同一函数。
- 回归测试：`tests/core/ifc-mcp-classification.spec.ts`（653 段 7 条）。
- 证据（2026-12-14）：`probe-a-ifc-mcp.ts` → `totalChecks: 36`、`"pass": false` 计数 **0**（此前 8 条 FAIL，其中 A2-a…e、A8-a 属本卡）；`tests/core/ifc-mcp-classification.spec.ts` 16/16；core+host+client spec 58 文件 **528/528**；`pnpm verify` 17/17。
- 残余取舍：动作名恰好是 `fetch`/`navigate` 的业务工具仍会被当成 web 通道（这是 `BUG-638` 要覆盖的真实浏览器/抓取形态）；若某服务把浏览器能力藏在业务动作名下，需由伴生源声明 `channelKind: 'browser'`。
