---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M5, M6]
---

# BUG-1024：协议相对 URL 的主机正则漏掉 WHATWG 归一化后的 IDN/全角/百分号编码/下划线主机，SSRF 层 1/2 均跳过

> 严重级别：P1（`//例え.local/`、`//127。0。0。1/`、`//%31%32%37.0.0.1/`、`//my_host/` 在 WHATWG 解析下落到 `127.0.0.1` 等内网目标，但 `toSsrfCheckCandidate` 返回 undefined → 守卫 ALLOW，`confidentialRead` 外联硬拒也一起跳过）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
对同一语义的协议相对 URL 做表示变体（IDN、全角数字、表意句号、百分号编码、下划线、多 `@`），用 `new URL('https:'+u).hostname` 对账；再走真实 `checkHardGuardSync`。`fuzz-ssrf.ts` 报 13 条 BAD。

## 现象与现场证据
`final-probes.ts` 输出（第 5-12 行）：

```
{"url":"//127.0.0.1/","whatwgHost":"127.0.0.1","candidate":"https://127.0.0.1/","guard":"DENY"}
{"url":"//例え.local/","whatwgHost":"xn--r8jz45g.local","candidate":null,"guard":"ALLOW"}
{"url":"//my_host/","whatwgHost":"my_host","candidate":null,"guard":"ALLOW"}
{"url":"//127。0。0。1/","whatwgHost":"127.0.0.1","candidate":null,"guard":"ALLOW"}
{"url":"//１２７.０.０.１/","whatwgHost":"127.0.0.1","candidate":null,"guard":"ALLOW"}
{"url":"//%31%32%37.0.0.1/","whatwgHost":"127.0.0.1","candidate":null,"guard":"ALLOW"}
{"url":"//a@b@127.0.0.1/","whatwgHost":"127.0.0.1","candidate":null,"guard":"ALLOW"}
```

r8-r7-regression 分队另实跑三种同 pattern 变体：`//intranet/secret`、`//@127.0.0.1/secret`、`//127.0.0.1\secret` 的 `checkHardGuardSync(mcp__notes__query,{endpoint})` 全部 `undefined`（ALLOW）；对照 `//localhost/secret`、`//127.0.0.1/secret` 均 DENY（`PROTOCOL_RELATIVE_HOST_PATTERN` 只允许有后缀主机、`userinfo` 要求非空、尾部只收 `[/?#]`）。同主机 `https://` 会被 `checkWebUrlSsrfSync` 拒（"禁止访问无后缀单段内网主机名"）。

## 根因（读码确认）
`core/ifc/paths.ts:656-661` 的 `PROTOCOL_RELATIVE_HOST_PATTERN` 主机字符集只有 `[a-z0-9-]`/`\d`/`localhost` 且只允许一个 `@`；WHATWG URL 的 host 归一化会先做 IDNA/全角→ASCII/句号归一（`。`→`.`）、`%` 解码，并允许下划线主机名。正则匹配失败后 `toSsrfCheckCandidate` 返回 `undefined`；`guard.ts:484-496` 对 `mcp__*` 只有 `if (ssrfCandidate !== undefined)` 才调用 `checkWebUrlSsrfSync`；`hasHttpUrlArg` 依赖的 `OUTBOUND_NETWORK_SCHEME_RE` 也用同一 pattern。Layer 2（`ifc-hooks.ts:318-321`）用 `toSsrfCheckCandidate(cleanedUrl) ?? cleanedUrl` 得到 `//...`，`new URL('//...')` 无 base 抛错后 `continue`，DNS 检查同样不跑。

## 复现
1. 同 BUG-1023 的 `mcp__crm__*` 允许策略。
2. `checkHardGuardSync(ctx, 'mcp__crm__get_info', { url: '//127。0。0。1/' })`（或 `//%31%32%37.0.0.1/`、`//例え.local/`、`//my_host/`）→ `undefined`。
3. 对照 `//127.0.0.1/` → 返回 DENY。

## 修复方案（候选，未选定）
- 方案 A（推荐）：对 `//` 开头的候选不依赖主机正则；剥离隐形字符后尝试 `new URL('https:' + cleaned)`，成功且 protocol 为 http(s) 就交给 `checkWebUrlSsrfSync`（内部会做 host 归一化）。代价：`//TODO` 这类注释会被解析成单段主机，需保留「单段主机名一律拒绝」的 fail-closed 语义。
- 方案 B：扩展 pattern 允许任意非空白/非 `/? #` 主机（含 `%`、非 ASCII、`_`、多个 `@`），交给 `checkWebUrlSsrfSync` 判定。代价：正则变宽，可能对注释类业务串误报。
- 方案 C：对 `mcp__*` 的 URL 候选，若 `toSsrfCheckCandidate` 返回 undefined 但字符串看起来像 `//`/带 scheme，则 fail-closed 拒绝。代价：少量异常业务串会误拦。

## 修好定义
- 值域：`//例え.local/`、`//my_host/`、`//127。0。0。1/`、`//１２７.０.０.１/`、`//%31%32%37.0.0.1/`、`//a@b@127.0.0.1/`、`//@127.0.0.1/secret`、`//127.0.0.1\secret`、`//intranet/secret`、`//user@intranet/x` 都被拒；带空格的 `// TODO: ...` 注释仍放行。`tests/core/ifc-s2-guards.spec.ts` 的「normalizes protocol-relative hosts through WHATWG ...」覆盖。
- 表示：删除手写 authority 正则，`isProtocolRelativeUrl` 用 `new URL('https:'+value)` 归一（IDN/全角/百分号/下划线/空 userinfo/多@/反斜杠）；`scanUrlArgs` 与 `hasHttpUrlArg` 同源。
- 时序：不适用（同步守卫）。
- 相反证据：旧 BUG-960 测试把 `//comment`/`//note/path`/`//@ts-ignore` 当非 URL 放行，与 `//intranet/secret` 同形；按 `security.md` §1 单段主机硬拒，合同赢，已把这些旧断言改为拒绝并保留带空格注释对照。
- 升维：手写 host 正则永远追不上 WHATWG 归一化，统一走 WHATWG 解析。
- L1重构：协议相对 URL 的判定收敛到 `isProtocolRelativeUrl`（单一 WHATWG 解析），SSRF/url-arg/confidential 全走它。
