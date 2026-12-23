---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-961：`//host` 前置隐形字符静默跳过 SSRF Layer 2 DNS 检查，双尾点 `example..` 绕过 `NO_PROXY` 匹配

> 严重级别：P1（Layer 2 DNS 重绑定防护被隐形字符或双尾点跳过）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/SSRF）｜状态：排查中

## 抓法
`pnpm exec tsx -e` 复现 `ifc-hooks.ts:313-316` 归一化流程及 `isUrlCoveredByOutboundProxy` 双尾点测试。

## 现象与现场证据
- `invisible // scanUrlArgs: {"values":["\u200b//rebind.example.com/secret"],"truncated":false}`
- `invisible // layer2 parseSsrfUrl(normCand): undefined`（Layer 2 直接 `continue` 跳过 DNS lookup）
- `new URL('http://example.com../').hostname === 'example.com..'`
- `isUrlCoveredByOutboundProxy('http://rebind.example../', { HTTP_PROXY: 'http://proxy:8080', NO_PROXY: 'rebind.example' })` → `true`（跳过 DNS 检查；而单点 `'http://rebind.example./'` 返回 `false`）。

## 根因（读码确认）
1. `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:313-316` 在剥离 `URL_INVISIBLE_CHARS_RE` 之前就判断 `rawUrl.trim().startsWith('//')`，导致前置零宽字符让 `parseSsrfUrl` 返回 `undefined` 并跳过检查。
2. `packages/dsh-smart-assistant/src/core/ifc/ssrf.ts:208-225,291` 使用 `.replace(/\.$/u, '')`（只去单点），与 Layer 1 `ssrf.ts:326` 及 Layer 2 `ifc-hooks.ts:320` 的 `.replace(/\.+$/u, '')` 不一致。

## 复现
1. 对 `mcp__*` 传入 `{ url: '\u200b//rebind.example.com/secret' }`，Layer 1 放行且 Layer 2 因 `parseSsrfUrl` 返回 `undefined` 跳过 `dnsLookup`。
2. 配置 `HTTP_PROXY=http://proxy:8080` 与 `NO_PROXY=rebind.example`，调用 `isUrlCoveredByOutboundProxy('http://rebind.example../', env)` 返回 `true`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`ifc-hooks.ts:314` 前先共享剥离 `URL_INVISIBLE_CHARS_RE`，`ssrf.ts` 中 `bypassesNoProxy`/`isLoopbackProxyHostname` 统一改为 `.replace(/\.+$/u, '')`。（代价：极小改动，双尾点向 fail-closed 跑 DNS 检查。）
- 方案 B：对 `extractUrlArgs` 抽出的候选若 `parseSsrfUrl` 无法解析则 fail-closed 拒绝。（代价：彻底杜绝 ParseGap，但可能对异常非 URL 文本产生少量误拦。）
