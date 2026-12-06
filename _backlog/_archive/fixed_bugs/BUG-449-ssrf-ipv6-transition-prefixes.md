---
status: 已修
severity: P2
opened: 2026-12-06
---

# BUG-449：`cabinet-core` Layer 1 SSRF 守卫未覆盖 IPv6 过渡前缀（NAT64 / 6to4 / SIIT）与字面量 `198.18.0.0/15`

> 严重级别：P2（纵深安全边界缺口：特定双栈/NAT64 网络环境中可借 IPv6 过渡地址封装内网或云元数据 IPv4 绕过 Layer 1 同步拦截）｜发现：2026-12-06（DSH 0.2.2 SSRF 守卫对抗探索测试）｜状态：已修（2026-12-06，方案 A 已落地）｜审查：agent — 机械全绿 + 对抗矩阵先红后绿｜去向：none

## 现象与现场证据

- 对抗探针实测 `http://[64:ff9b::127.0.0.1]/`、`http://[64:ff9b::169.254.169.254]/`、`http://[2002:7f00:0001::1]/`、`http://[::ffff:0:127.0.0.1]/` 与 `http://198.18.0.1/` 均绕过 `checkWebUrlSsrfSync()`。

## 根因（读码确认）

- [ssrf.ts](../../../packages/cabinet-core/src/ifc/ssrf.ts) `isPrivateOrReservedIpv6` 原仅解包 `::ffff:0:0/96` 与 `::/96`，未覆盖 NAT64 / 6to4 / SIIT / Teredo / 文档段；`isPrivateOrReservedIpv4` 未含 `198.18.0.0/15` 与 TEST-NET 文档段。

## 复现

1. 向 `checkWebUrlSsrfSync()` 传入上述 5 个 URL，原逻辑全部返回 `undefined`。

## 修复方案（已落地 · 方案 A）

- 在 [ssrf.ts](../../../packages/cabinet-core/src/ifc/ssrf.ts) 中扩展 `isPrivateOrReservedIpv6` 拦截 NAT64（`64:ff9b::/96` 解包校验、`64:ff9b:1::/48`）、SIIT（`::ffff:0:0:0/96` 解包校验）、6to4（`2002::/16` 解包校验）、Teredo（`2001::/32`）与文档段（`2001:db8::/32`）；扩展 `isPrivateOrReservedIpv4` 拦截 `198.18.0.0/15` 与 `192.0.2.0/24` / `198.51.100.0/24` / `203.0.113.0/24`。

## 修好定义与验证证据

- [security-tool-matrix.spec.ts](../../../tests/host/security-tool-matrix.spec.ts) 新增全部 12 项对抗向量（先红 `http://[64:ff9b::127.0.0.1]/` → 修复后 5/5 全绿），且代理域名兼容性单测持续绿灯。
- `pnpm check`（508/508 用例 + 17/17 门禁）全绿。
