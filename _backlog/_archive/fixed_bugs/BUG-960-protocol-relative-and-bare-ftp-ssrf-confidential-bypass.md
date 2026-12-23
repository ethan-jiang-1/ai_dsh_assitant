---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-960：协议相对 IPv4-mapped/十进制/十六进制/`localhost.` URL 与裸 `ftp:`/`ftps:`/`sftp:` 绕过 SSRF 与 `confidentialRead` 门控

> 严重级别：P1（`mcp__*` 工具可携带变体 URL 绕过 Layer 1 SSRF 硬拒及 `confidentialRead` 外联阻断）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/SSRF）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 实跑 `scanUrlArgs` 与 `checkHardGuardSync`（`mcp__notes__query`）。

## 现象与现场证据
- `scanUrlArgs` 对 `//[::ffff:127.0.0.1]/exfil`、`//2130706433/exfil`、`//0x7f000001/exfil`、`//localhost./exfil` 均返回 `{ values: [], truncated: false }`。
- `confidentialRead: true` 下 `checkHardGuardSync` 对上述 4 类协议相对地址均返回 `undefined`（放行），对照组 `http://127.0.0.1/` 返回拦截。
- 干净会话下 `ftp:127.0.0.1/secret`、`ftps:127.0.0.1/secret`、`sftp:127.0.0.1/secret` 均 `ALLOWED`（对照组 `ftp://127.0.0.1/secret`、`ws:127.0.0.1/ws` 均 `DENIED`）；而 `new URL('ftp:127.0.0.1')` 归一为 `ftp://127.0.0.1/`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/ifc/guard.ts:122-147,356-357,452,495` 与 `packages/dsh-smart-assistant/src/core/ifc/paths.ts:646-651`：`PROTOCOL_RELATIVE_HOST_RE`、`OUTBOUND_NETWORK_SCHEME_RE` 与 `EMBEDDED_SCHEME_RE` 未允许 IPv6 中带点号（IPv4-mapped）、单段十进制/十六进制 IPv4 及末尾带点 `localhost.`；`toSsrfCheckCandidate` 只处理了裸 `ws:`/`wss:`，漏了裸 `ftp:`/`ftps:`/`sftp:`。

## 复现
1. 在 `cabinet-general` 配置允许 `mcp__notes__*` 的 `ToolPolicySnapshot`。
2. `confidentialRead: true` 时调用 `checkHardGuardSync` 传入 `{ endpoint: '//[::ffff:127.0.0.1]/exfil' }`（或十进制/十六进制/`localhost.`）→ 返回 `undefined`。
3. `confidentialRead: false` 时传入 `{ endpoint: 'ftp:127.0.0.1/secret' }`（或 `ftps:`/`sftp:`）→ 返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `paths.ts` 与 `guard.ts` 共享统一 `PROTOCOL_RELATIVE_HOST_RE`（覆盖 `[0-9a-f:.]+`、`localhost\.?` 与十进制/十六进制/八进制 IPv4），并在 `toSsrfCheckCandidate` 像 `ws:` 一样归一化裸 `ftp:`/`ftps:`/`sftp:`。（代价：正则略宽，需配普通注释 `//comment` 防误报用例。）
- 方案 B：对剥离隐形字符后以 `//` 开头的候选直接用 `new URL('https:' + s)` 判定。（代价：从根上消除 regex/WHATWG ParseGap，但须避免把代码注释误拦。）
## 修好定义
- 值域：协议相对 `//[::ffff:127.0.0.1]`、`//[::ffff:7f00:1]`、`//2130706433`、`//0x7f000001`、`//localhost.`、`//user@127.0.0.1`、`//user:pass@127.0.0.1`、`//user@[::1]` 及裸 `ftp:`/`ftps:`/`sftp:` 全拦截（`tests/core/ifc-s2-guards.spec.ts` BUG-960）。
- 表示：SSOT `PROTOCOL_RELATIVE_HOST_RE` 与 `toSsrfCheckCandidate` 共享于 `paths.ts`/`guard.ts`/`ifc-hooks.ts`，不误拦 `//comment` 与 `//@ts-ignore`。
- 时序：干净与 `confidentialRead` 双态下 keyed 与 unkeyed 参数一致拦截。
- 相反证据：既有 SSRF/guard 测试全绿，对齐 `security.md` §1.1/§1.8。
