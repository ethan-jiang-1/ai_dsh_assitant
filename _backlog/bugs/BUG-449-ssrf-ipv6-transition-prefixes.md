---
status: 排查中
severity: P2
opened: 2026-12-06
---

# BUG-449：`cabinet-core` Layer 1 SSRF 守卫未覆盖 IPv6 过渡前缀（NAT64 / 6to4 / SIIT）与字面量 `198.18.0.0/15`

> 严重级别：P2（纵深安全边界缺口：特定双栈/NAT64 网络环境中可借 IPv6 过渡地址封装内网或云元数据 IPv4 绕过 Layer 1 同步拦截）｜发现：2026-12-06（DSH 0.2.2 SSRF 守卫对抗探索测试）｜状态：排查中

## 现象与现场证据

- 对新增的 `checkWebUrlSsrfSync()`（[ssrf.ts](../../packages/cabinet-core/src/ifc/ssrf.ts)）执行对抗性 URL 探针，以下 5 个特殊封装地址返回 `undefined`（被放行）：
  - `http://[64:ff9b::127.0.0.1]/`（RFC 6052 NAT64 well-known prefix 封装回环）
  - `http://[64:ff9b::7f00:1]/`（同上，hex 形式）
  - `http://[64:ff9b::169.254.169.254]/`（NAT64 封装云元数据）
  - `http://[2002:7f00:0001::1]/`（RFC 3056 6to4 封装 `127.0.0.1`）
  - `http://[::ffff:0:127.0.0.1]/`（RFC 2765 SIIT IPv4-translated prefix）
  - `http://198.18.0.1/`（RFC 2544 基准/代理 Fake-IP 字面量段 `198.18.0.0/15`）
- 注：常规回环/RFC 1918/CGNAT/云元数据/`::ffff:127.0.0.1`/十进制与八进制混淆/`localhost.`/嵌凭据 URL 均已正确拦截。

## 根因（读码确认）

- [ssrf.ts](../../packages/cabinet-core/src/ifc/ssrf.ts) `isPrivateOrReservedIpv6`（L96–118）仅解包了 `::ffff:0:0/96`（IPv4-mapped）与 `::/96`（IPv4-compatible），未覆盖 NAT64（`64:ff9b::/96` 与 `64:ff9b:1::/48`）、6to4（`2002::/16`）、SIIT（`::ffff:0:0:0/96`）、Teredo（`2001:0000::/32`）等特殊过渡前缀。
- `isPrivateOrReservedIpv4`（L44–54）出于兼容代理 Fake-IP 考虑未包含 `198.18.0.0/15`，但 Clash/Surge Fake-IP 仅作用于域名 DNS 解析结果（代理模式下 Layer 2 已跳过 DNS 预查），Layer 1 拦截字面量 IP `198.18.0.0/15` 不会误杀代理域名用户。

## 复现

1. 在仓库根目录运行 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm -e "import { checkWebUrlSsrfSync } from './packages/cabinet-core/src/index.ts'; for (const u of ['http://[64:ff9b::127.0.0.1]/', 'http://[2002:7f00:0001::1]/', 'http://[::ffff:0:127.0.0.1]/', 'http://198.18.0.1/']) console.log(u, checkWebUrlSsrfSync(u))"`。
2. 观察 4 个 URL 均输出 `undefined`（放行）。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在 `packages/cabinet-core/src/ifc/ssrf.ts` 中扩展 `isPrivateOrReservedIpv6`（拦截 `64:ff9b::/96`、`64:ff9b:1::/48`、`::ffff:0:0:0/96`、`2001::/32` Teredo、`2002::/16` 6to4 内嵌私网或整段非公网过渡前缀）并在 `isPrivateOrReservedIpv4` 补齐 `198.18.0.0/15`（RFC 2544）与 `192.0.2.0/24` / `198.51.100.0/24` / `203.0.113.0/24`（文档测试段），同步在 `security-tool-matrix.spec.ts` 补负控矩阵（代价：极小，纯核约 +15 行，不破坏任何代理域名场景）。
- 方案 B：对 IPv6 采取严格公网白名单（仅允许全局单播 `2000::/3` 中剔除 `2001:db8::/32`、`2001::/32`、`2002::/16`），其余非全局单播前缀一律拒绝（代价：需核对极少数未来新增 IANA 分配段，但安全面更紧、规则更简短）。
