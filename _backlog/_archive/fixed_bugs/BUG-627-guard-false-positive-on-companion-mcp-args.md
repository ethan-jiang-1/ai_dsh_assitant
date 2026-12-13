---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-627：guard.ts 对非浏览器伴生 MCP 工具的 address/path 等常见业务参数误杀硬拒绝

> 严重级别：P1（已获 ToolPolicy 授权的非浏览器业务 MCP 工具在传入 `address` / `path` / `target` / `link` 等常规参数时必被同步拦截）｜发现：2026-12-13（Phase 2 `boot()` 端到端复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 在 `tool-policies.yaml` 正常授权伴生业务 MCP 服务 `mcp__biz__*`（`allowedTiers: [cabinet-general, cabinet-external]`, `risk: read`）。
- 仅传入普通业务字段调用 `mcp__biz__update_contact({ address: "123 Main St" })` 与 `mcp__biz__get_item({ path: "/v1/deals" })`，均被 `checkHardGuardSync` 同步硬拒绝：

```json
{
  "addressBlocked": true,
  "addressReason": "Error: [拒绝原因] 严禁通过 mcp__biz__update_contact 访问非授权的本地或伪协议地址（123 Main St）。 / [影响范围] 已阻止浏览器、抓取或资源工具借 file:/view-source:/javascript:/data: 等协议与控制字符变形读取本地磁盘或执行脚本。 / [怎么改] 仅允许 https://、http:// 与 about:blank（或服务端授权的非危险 MCP 资源 URI）；本地文件请使用受围栏检查的文件工具。",
  "pathBlocked": true,
  "pathReason": "Error: [拒绝原因] 浏览器工具 mcp__biz__get_item 引用了未授权的本地文件路径（/v1/deals）。 / [影响范围] 已阻止未授权本地文件上传或暴露给外部网页。 / [怎么改] 请先将明确可外发的文件放入干净工作台或经主人显式授权目录后再操作。"
}
```

## 根因（读码确认）
1. [guard.ts](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L308-L327) 对 **所有工具** 执行 `isAllowedWebUrl(url)` 协议检查（未做 `urlFencedTool` 过滤），而 `extractUrlArgs` 的 `URL_KEYS` 包含 `address`、`target`、`link`、`src`、`endpoint` 等常规非 URL 字段名，导致任何 `"123 Main St"`、`"PROJ-123"`、`"main"` 都会触发“非授权伪协议地址”硬拒。
2. [guard.ts](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L372-L383) 将“浏览器文件上传围栏”（要求路径必须在 `deskDir` 或 `authorizedDirs`）套用到所有 `toolName.startsWith('mcp__')` 工具，再配合 [paths.ts](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L111-L125) 宽泛的 `SINGLE_PATH_KEYS`（`path`、`target`、`source`、`destination`、`dir`、`workspace`），导致任何 API/Git/CRM 伴生 MCP（如 `/v1/deals`）一律被当作“浏览器文件上传”拦截。

## 复现
1. 注册任意已获 `tool-policies.yaml` 授权的伴生 MCP 工具（参数含 `address` 或 `path`）。
2. 在 `cabinet-general` 会话传入 `{ address: "123 Main St" }` 或 `{ path: "/v1/deals" }` 执行，观察直接报硬拒绝错误。

## 修复方案（候选，未选定）
- 方案 A：将 URL 协议检查限定在真正的网页/浏览器/资源工具集（`urlFencedTool`：如 `web_fetch`、`read_mcp_resource`、`browser_*`、`mcp__playwright-mcp__*`），且浏览器上传路径围栏仅对浏览器上传/浏览器 MCP 生效，不误伤非浏览器伴生 MCP；对其他 MCP 只检查显式声明的路径/敏感凭据根。（优点：彻底解除非浏览器 MCP 误杀；缺点：若用户自接其他浏览器类 MCP 服务，需通过显式标签或规则参数声明启用上传/URL 围栏。）
- 方案 B：保留默认围栏，允许 `ToolPolicyRuleInput` 显式配置该 MCP 工具的参数分类（如 `argModes`：`opaqueString` / `apiRoute` / `browserUpload`），在命中安全字段声明时跳过 URL/本地路径推断。（优点：安全性不降级、支持非官方浏览器 MCP；缺点：companion/user 编写策略需要额外字段标注。）

## 修好定义
- 选用方案 A：`tool-catalog.ts` 提供 `isBrowserOrWebTool` / `isBrowserMcpTool` 判别器；
- `guard.ts` 仅对网页/浏览器/资源工具要求全量 `URL_KEYS` 为公网 URL 且仅对浏览器 MCP 应用上传路径围栏；非浏览器伴生业务 MCP 放行普通 `address` / `path` 等业务参数，同时继续拦截显式危险协议、SSRF 私网 HTTP URL 与敏感凭据路径（`~/.ssh`、`.credentials*`、`.env`）；
- `tests/core/ifc-and-calc.spec.ts` 覆盖伴生 MCP 正反例测试全绿。

## 落地结果

- 已在 `guard.ts` 将 Step 4 URL 规则与 Step 5 路径规则分流：`isBrowserOrWebTool` 保持严格公网 URL+SSRF，非浏览器伴生 MCP 仅禁 `file:`/`javascript:`/`data:` 等危险 scheme 与私网 HTTP SSRF，并在 Step 5 完成 5a 凭据/波浪号拦截后豁免 desk/RO/ext 子树误报。经 `ifc-and-calc.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
