---
status: 修复就绪
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-674：Layer 2 SSRF DNS 拦截与 dsh-http-proxy 代理语义分叉（ParseGap）导致直连场景失效

> 严重级别：P0（直连模式下 DNS 重绑定与内网 SSRF 防护被环境变量整层关闭）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：对照 `ssrf.ts` 的 `hasOutboundHttpProxy` 与上游 `dsh-http-proxy` 的 `resolveProxyPolicy`，用 tsx 临时脚本输入 `ALL_PROXY=socks5://...` 与仅 `HTTPS_PROXY` 两组环境变量，实跑出两者语义分叉。

## 现象与现场证据
- 读码对照 [ssrf.ts](../../packages/dsh-smart-assistant/src/core/ifc/ssrf.ts#L160)、[ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L291-L343) 与上游 [policy.ts](../../vendor/dsh/packages/util/http-proxy/src/policy.ts#L110-L160)。
- 实跑 PoC（`P3_socks`）：`ALL_PROXY="socks5://127.0.0.1:1080"` 时 `hasOutboundHttpProxy(socksEnv)` 返回 `true`（关闭 Layer 2 DNS 拦截），但上游 `resolveProxyPolicy` 返回 `{ policy: { noProxy: "", source: "none" }, diagnostics: ["socks"] }`（拒绝 SOCKS 并直连）。
- 实跑 PoC（`P3_httpsOnly`）：`HTTPS_PROXY="http://127.0.0.1:8080"` 时 `hasOutboundHttpProxy(httpsOnlyEnv)` 返回 `true`（全量跳过），但上游 `resolveProxyPolicy` 返回 `{ httpProxy: undefined, httpsProxy: "http://127.0.0.1:8080" }`（`http://` 请求实际直连）。
- 读码同时确认：[ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L293-L305) 未校验 `NO_PROXY` 绕过列表，未覆盖非 web 分类的 `mcp__*`/`read_mcp_resource` HTTP URL 参数，且 `new URL(rawUrl.trim())` 未像 Layer 1 那样清洗不可见控制字符。

## 根因（读码确认）
- `hasOutboundHttpProxy` 仅粗粒度判断代理环境变量是否非空即全局关闭 Layer 2 DNS 检查，与上游 `resolveProxyPolicy`（按 scheme 校验、拒 SOCKS、合并 `NO_PROXY`）存在 ParseGap。

## 复现
1. 分别设置 `ALL_PROXY=socks5://127.0.0.1:1080` 或仅设 `HTTPS_PROXY=http://127.0.0.1:8080`。
2. 对比 `hasOutboundHttpProxy(env)`（返回 `true`）与 `resolveProxyPolicy(envLookup)`（实际直连或仅代理 https）。
3. 在 `NO_PROXY=*` 或上述环境组合下向解析至 `127.0.0.1` 的域名触发 `web_fetch`，观察 Layer 2 DNS 拦截被跳过。

## 修复方案（候选，未选定）
- 方案 A：宿主层直接复用 `@deepseek-ai/dsh-http-proxy` 的逐 URL 代理判定，仅在该具体 URL 真实命中有效 `http(s)` 代理且不在 `noProxy` 时跳过本地 DNS，并复用 Layer 1 URL 清洗函数（代价：需在 `host` 侧引入已在闭包内的 `@deepseek-ai/dsh-http-proxy`）。
- 方案 B：在 `src/core/ifc/ssrf.ts` 中对齐 `http(s):` 协议校验、分 scheme 代理检查与 `NO_PROXY` 匹配（代价：需用差分测试长期锁死与上游 `resolveProxyPolicy` 一致）。

## 修好定义

1. Layer 2 SSRF DNS 判定不再以「任意代理环境变量非空」整体跳过；ALL_PROXY=socks5://...（上游拒绝并直连）、仅 HTTPS_PROXY（http 直连）、NO_PROXY 命中域名时仍执行 DNS 解析并拦截私网结果；
2. 有效 http(s) 代理且不在 noProxy 时保持兼容（不误报）；
3. 回归测试覆盖上述 3 种环境组合。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/ssrf.ts` 新增 `parseSsrfUrl` 与 `isUrlCoveredByOutboundProxy`（四路镜像 dsh-http-proxy：scheme slot、ALL_PROXY 回退、NO_PROXY + loopback、SOCKS/invalid reject），删除 `hasOutboundHttpProxy` 粗判；`src/host/ifc-hooks.ts` Layer 2 逐 URL 判定是否真走有效 HTTP(S) proxy，DNS 检查条件扩展到全部 `mcp__*` 携带的 http(s) URL，并清洗不可见字符。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-674：SOCKS / 仅 HTTPS_PROXY / NO_PROXY / 合法 HTTP_PROXY 等 5 组 env 组合。
