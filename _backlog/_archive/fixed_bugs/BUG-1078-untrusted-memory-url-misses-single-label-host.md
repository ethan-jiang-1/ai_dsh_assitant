---
status: 已修
severity: P2
opened: 2026-12-25
source: contract
classes: [M2, M6]
---

# BUG-1078：`hasUntrustedUrl` 漏单段主机名的协议相对 URL，污点记忆提案可写入裸内网 URL

> 严重级别：P2（BUG-970 的外源 URL 禁限在 `//intranet/x`、`//user@intranet/x` 上不触发；`normalizeMemoryBullet` / `validateMemoryTextSafety` 放行，污点记忆提案可把协议相对内网地址写进 `USER.md` / `shared/MEMORY.md`）｜发现：2026-12-25（Round-8 对抗审计 · r8-r7-regression）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
`hasUntrustedUrl(s)` 与 `validateMemoryTextSafety(s, { untrustedContext: true })` / `normalizeMemoryBullet(bullet, { untrustedContext: true })` 对同一主机的 scheme 写法与协议相对写法对拍。

## 现象与现场证据
```
$ pnpm exec tsx runtime/tmp/scratch/round8/r8-r7-regression/probe-memory-url-single-label.ts
"见 //localhost/x" hasUntrustedUrl= true validate= "Untrusted context memory proposals may not embed raw URLs."
"见 //evil.com/x" hasUntrustedUrl= true ...
"见 //intranet/x" hasUntrustedUrl= false validate= null
"见 //intranet:8080/x" hasUntrustedUrl= true ...
"见 //user@intranet/x" hasUntrustedUrl= false validate= null
"见 //127.0.0.1/x" hasUntrustedUrl= true ...
"见 https://intranet/x" hasUntrustedUrl= true ...
normalizeMemoryBullet untrusted //intranet => {"ok":true,"bullet":"内网地址 //intranet/secret 的用法"}
```

## 根因（读码确认）
`core/brain/proposals.ts:37-46` 的 `UNTRUSTED_URL_RE` 的协议相对分支只有 `localhost`、带点主机（`[a-z0-9-]+\.[a-z]{2,}`）、IP/`0x` 数值、IPv6、`host:port` 五类；`//intranet/x` 是单段主机且没有端口 → 不匹配；`//user@intranet/x` 也不匹配。`:67-70` 的 `hasUntrustedUrl`、`:74-86` 的 `validateMemoryTextSafety`、`:99-106` 的 `normalizeMemoryBullet` 因此放行。BUG-970 把 host 放宽到了「可选 userinfo + localhost/带点主机/数值/IPv6/端口」，但没有覆盖单段主机（`security.md` §1.1 要求硬拒单段主机名）。

## 复现
1. `hasUntrustedUrl('见 //intranet/x') === false`（对照 `见 //localhost/x` 为 true）。
2. `normalizeMemoryBullet('- 内网地址 //intranet/secret 的用法', { untrustedContext: true })` → `{ ok: true, bullet: ... }`。
3. 把同一内容用 `https://intranet/secret` 或 `//localhost/x` 写 → 返回 `{ ok:false, error:'Untrusted context memory proposals may not embed raw URLs.' }`。

## 修复方案（候选，未选定）
- 方案 A：把协议相对分支的单段主机补上：`\/\/(?:[^/\s?#]*@)?[a-z0-9-]+(?=[/?#\s]|$)`，并回归 `//comment` 类误报。代价：小。
- 方案 B：与 `toSsrfCheckCandidate` 同源：把「像 URL 的 token」交给一个共享的 URL 归一化/判定函数（`new URL('https:' + s)` 成功即视为 URL），别维护第二套主机正则。代价：中。
- 方案 C：对外源 untrustedContext 的记忆文本直接禁 `//` 开头 token（比 URL 语义更保守）。代价：小，可能误伤。

## 修好定义
- 值域：`//intranet/x`、`//user@intranet/x` 现在 `hasUntrustedUrl=true`、`validateMemoryTextSafety` 拒、`normalizeMemoryBullet` 拒绝；`//localhost/x`、`//evil.com/x`、`https://intranet/x` 原拒；带空格注释仍不匹配。`tests/core/brain-and-verify.spec.ts` 的「treats single-label protocol-relative hosts as untrusted URLs ...」覆盖。
- 表示：`UNTRUSTED_URL_RE` 增加单段主机协议相对分支 `\/\/(?:[^/\s?#]*@)?[a-z0-9-]+(?=[/?#\s]|$)`。
- 时序：不适用（同步记忆写入校验）。
- 相反证据：BUG-970 的修好定义未含单段主机；无测试要求 `//intranet` 放行。
- 升维：URL 判定正则必须覆盖协议相对单段主机（与 SSRF 同源方向）。
- L1重构：`hasUntrustedUrl` 单一正则补全主机分支，`validateMemoryTextSafety`/`normalizeMemoryBullet` 共用。
