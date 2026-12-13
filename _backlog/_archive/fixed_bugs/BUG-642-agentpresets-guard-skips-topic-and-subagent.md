---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-642：`BUG-636` 顶栏 `agentPresets.select` 守卫遗漏 `primary-topic` 会话与主机绑定专席子代理

> 严重级别：P1（`d04bd41` 修复遗漏：主场话题会话可被切为 `ephemeral` 丢失主理人身份；绑定 `cabinet-sealed` 专席的子代理可被切换为 `cabinet-external` 产生机密+外网分裂态）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- `d04bd41` 在 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L349-L364) 包装了 `agentPresets.select` 以阻止顶栏切换已绑定席位/专事会话的档位，但其判定逻辑为：
  ```ts
  if (agent.session.header.origin !== 'subagent') {
    const sid = String(agent.id)
    const manifest = host.getManifest()
    const boundSeat = manifest.seats.find(s => s.currentSessionId === sid && s.disabled !== true)
      ?? (host.getMatterBySessionId(sid) !== undefined ? resolvePrimarySeat(manifest) : undefined)
    if (boundSeat !== undefined && agentPreset !== boundSeat.preset) { ... }
  }
  ```
- 运行 `probe-host-coordinators-and-routes.ts`（在真实挂载 `AgentPresets`、`cabinetHost`、`cabinetRoster` 的 Cordis 环境中实测）：
  - 主理人工作区话题会话（`topicRoleBefore: "primary-topic"`）调用 `ap.select(topicAgent, 'cabinet-sealed')` → **`ALLOWED`**，随后 `host.classifySessionRole(topicAgent)` 退化为 **`"ephemeral"`**（丢失主理人 `SOUL.md` / `remember_preference` / `cabinet_ask` 权限）；
  - 通过 `host.bindSubagentSeat(subSid, 'finance')` 绑定到 `cabinet-sealed`（`confidential`）的专席子代理（`origin: "subagent"`）调用 `ap.select(subAgent, 'cabinet-external')` → **`ALLOWED`**，导致 `resolveEffectiveSeat(subAgent)` 仍返回 `finance`（`confidential` 权限），而 `agent.ctx` 却挂载 `cabinet-external`（含 `web_search` / `web_fetch`）工具集；
  - 对照组 `chief` 根会话调用 `ap.select(liveChiefAgent, 'cabinet-external')` → **`BLOCKED`**。

## 根因（读码确认）

- [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L350-L355) 的 `guardedSelect` 直接跳过了所有 `origin === 'subagent'`（未检查 `host.getSubagentSeatBinding(sid)`），同时仅检查 `seat.currentSessionId === sid` 与 `getMatterBySessionId(sid)`，遗漏了 `host.classifySessionRole(agent) === 'primary-topic'` 的主入口话题会话。

## 复现

1. 启动挂载 `cabinet-host`、`cabinet-roster`、`AgentPresets` 的环境（或运行 `probe-host-coordinators-and-routes.ts` 中的 `[H3]` 用例）。
2. 分别对一个 `primary-topic` 会话调用 `agentPresets.select(topicAgent, 'cabinet-sealed')`，以及对一个 `bindSubagentSeat(subSid, 'finance')` 子代理调用 `agentPresets.select(subAgent, 'cabinet-external')`。
3. 观察两者均未被 `BUG-636` 守卫拦截且完成切换。

## 修复方案（候选，未选定）

- **方案 A**：将 `guardedSelect` 改为统一调用 `host.classifySessionRole(agent)` 与 `host.getSubagentSeatBinding(sid)`：对 `'bound-seat'`、`'matter'`、`'primary-topic'` 以及任何存在 `getSubagentSeatBinding(sid)` 的子代理，均以其解析席位的 `seat.preset`（`host.resolveEffectiveSeat(agent).preset`）锁死，禁止跨档切换。（代价：若用户确实想在纯匿名临时会话 `ephemeral` 切换档位不受影响，而所有幕僚体系内会话统一受保护。）
- **方案 B**：仅允许在「新开空白会话且非任何已入册角色（`ephemeral`）」或由宿主 `SeatLifecycleCoordinator.syncSeatPresetOrRotate` 内部令牌调用 `agentPresets.select`，其余全部在 `guardedSelect` 拒绝。（代价：需额外维护内部调用白名单或异步上下文标记。）

## 修好定义
- `roster-bridge.ts` 的 `agentPresets.select` 守卫基于 `host.classifySessionRole(agent)` 与 `host.resolveEffectiveSeat(agent)` 统一拦截 `'bound-seat'`（含已绑定专席子代理）、`'matter'` 与 `'primary-topic'` 会话的跨预设切换，仅放行 `'ephemeral'` 会话与同预设同步；
- `tests/host/ifc-taint-hardening.spec.ts` 覆盖 `primary-topic`、`bindSubagentSeat` 子代理拦截与 `ephemeral` 放行负控用例。

## 落地结果
- 已在 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 落地方案 A，统一通过 `classifySessionRole` 与 `resolveEffectiveSeat` 守卫上述四类会话并保留 HMR 清理与原参数签名；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
