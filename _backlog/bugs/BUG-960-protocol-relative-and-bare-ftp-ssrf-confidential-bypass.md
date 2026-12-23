---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-960：协议相对 IPv4-mapped/十进制/十六进制/`localhost.` URL 与裸 `ftp:`/`ftps:`/`sftp:` 绕过 SSRF 与 `confidentialRead` 门控

> 严重级别：P1（`mcp__*` 工具可携带变体 URL 绕过 Layer 1 SSRF 硬拒及 `confidentialRead` 外联阻断）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/SSRF）｜状态：排查中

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
