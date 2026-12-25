---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M6]
---

# BUG-1023：`ftps:`/`sftp:` 反斜杠 authority 在改写成 `https:` 后换主机，绕过 SSRF 双层检查

> 严重级别：P1（`mcp__*` 工具携带 `ftps://evil.com\@127.0.0.1/` 时 WHATWG 解析主机是 `127.0.0.1`，但守卫改写成 `https:` 后 hostname 变成 `evil.com`，Layer 1 与 Layer 2 都放行）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
用 WHATWG `new URL(raw)` 的 `hostname` 对照 `toSsrfCheckCandidate(raw)` 后 `checkWebUrlSsrfSync` 的结果；再用真实 `checkHardGuardSync` + `compileToolPolicySnapshot` 走守卫。`fuzz-ssrf2.ts` 遍历 scheme × userinfo × host × suffix，只统计 `ftps/sftp` 等非 special scheme 的解析差分。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-ifc-security/final-probes.ts` 输出（第 1-4 行）：

```
{"url":"ftps://evil.com\\@127.0.0.1/","whatwgHost":"127.0.0.1","candidate":"https://evil.com\\@127.0.0.1/","candidateBlocked":false,"guard":"ALLOW"}
{"url":"sftp://evil.com\\@127.0.0.1/","whatwgHost":"127.0.0.1","candidate":"https://evil.com\\@127.0.0.1/","candidateBlocked":false,"guard":"ALLOW"}
{"url":"https://127.0.0.1/","whatwgHost":"127.0.0.1","candidate":"https://127.0.0.1/","candidateBlocked":true,"guard":"DENY"}
{"url":"ftp://127.0.0.1/","whatwgHost":"127.0.0.1","candidate":"http://127.0.0.1/","candidateBlocked":true,"guard":"DENY"}
```

`fuzz-ssrf2.ts` 另报 `ftps: 60, sftp: 120` 条同类绕过（含 `...@localhost/`、`...@[::1]/`）。

## 根因（读码确认）
`core/ifc/guard.ts:127-138` 对 `ftps|sftp` 取 scheme 后无条件改写成 `https://${rest}`。`ftps`/`sftp` 在 WHATWG 中不是 special scheme，`new URL('sftp://evil.com\\@127.0.0.1/')` 把反斜杠留在 userinfo 里、`hostname === '127.0.0.1'`；而改写后的 `https:` 是 special scheme，反斜杠被当作 `/`，`hostname === 'evil.com'` 且 userinfo 为空，于是 `checkWebUrlSsrfSync` 通过。`host/ifc-hooks.ts:316-325` 也先用同一 `toSsrfCheckCandidate` 再 `parseSsrfUrl`，所以 Layer 2 的 `dns.lookup` 也查的是 `evil.com`。

## 复现
1. 用 `compileToolPolicySnapshot` 注册允许 `mcp__crm__*` 的 `cabinet-external` 席位上下文。
2. `checkHardGuardSync(ctx, 'mcp__crm__get_info', { url: 'ftps://evil.com\\@127.0.0.1/' })` → `undefined`（ALLOW）。
3. 对照 `https://127.0.0.1/` 与 `ftp://127.0.0.1/` → DENY。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`toSsrfCheckCandidate` 对非 special scheme 不做 scheme 改写，直接以 `new URL(raw)` 取 `hostname` 后交给 `checkWebUrlSsrfSync` 的 host 判定（或统一用 WHATWG 解析结果构造 candidate，保留原始 authority）。代价：小改 + 差分 fuzz 回归。
- 方案 B：改写成 `https:` 前先拒绝含反斜杠的 authority；并对 `ftps`/`sftp` 的 userinfo/反斜杠直接 fail-closed 拒绝。代价：小，但可能误伤合法带 userinfo 的 URL。
- 方案 C：对非 http(s) 的 `mcp__*` URL 一律拒绝。代价：最保守，但可能挡住现有业务。

## 修好定义
- 值域：`ftps://evil.com\@127.0.0.1/`、`sftp://...@[::1]/`、`ftps://...@localhost/` 全部被 `checkWebUrlSsrfSync` 拒、`checkHardGuardSync` 返回拒绝；公网 `ftps://public.example.com/file` 仍允许。`tests/core/ifc-s2-guards.spec.ts` 的「checks the WHATWG host of non-http schemes ...」覆盖。
- 表示：`toSsrfCheckCandidate` 以原始拼写的 WHATWG host 为准，`ssrfCandidateFromParsedUrl` 保留 userinfo 重建 `https:` 候选；不再把非 special scheme 简单改写后重解析换主机。
- 时序：不适用（同步守卫）。
- 相反证据：旧实现把 `ftps/sftp` 改写成 `https:`；没有断言要求该改写保持原 host；对照 `https/ftp 127.0.0.1` 原本就拒。
- 升维：scheme 解析差分只能由 WHATWG 解析器统一判定，不能靠手写正则。
- L1重构：`toSsrfCheckCandidate` 统一以 WHATWG 解析结果为 host 判定源（`ssrfCandidateFromParsedUrl`），Layer 1/2 共用。
