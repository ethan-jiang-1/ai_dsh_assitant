---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-897：ifc-hooks.ts Layer 2 SSRF 在 dnsLookup 抛错时静默 continue fail-open

> 严重级别：P1（SSRF DNS 重绑定 / fail-open）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:326-340`。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:326-333`：`try { addresses = await resolveAddresses(hostname) } catch { continue }`。
- 若预检阶段 DNS 临时抖动/超时，`web_fetch` 仍会被放行并由下游重新发起 DNS 解析（攻击者权威 DNS 可在第二次返回 `127.0.0.1` 或 `169.254.169.254`）。

## 根因（读码确认）
- Layer 2 安全检查未区分“确定离线/不存在”与安全失败，一律采用 fail-open `continue`。

## 复现
1. 令 `host.ssrfLookup` 对目标域名首次抛错（如 `ETIMEOUT` / `EAI_AGAIN`），随后实际请求返回内网 IP。
2. 观察 `tools/pre-execute` 跳过拦截并将调用放行至下游。

## 修复方案（候选，未选定）
- 方案 A：DNS 解析失败时 fail-closed 拒绝并返回清晰三段式原因（提示可重试或配置代理）（代价：极端离线测试场景需通过 `ssrfLookup` stub 处理）。
- 方案 B：仅在 `ENOTFOUND` 时放行让下游报网络错，对 `ETIMEOUT`/`EAI_AGAIN`/`ESERVFAIL` fail-closed（代价：若 DNS 先返回 NXDOMAIN 后立刻注册私网记录仍有窄 TOCTOU）。
