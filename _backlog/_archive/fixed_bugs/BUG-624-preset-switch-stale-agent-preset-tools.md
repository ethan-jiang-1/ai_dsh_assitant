---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-624：tool-policy-hooks.ts 缓存初始 agentPresetTools，导致空白席位原地切换预设后丢失新预设工具

> 严重级别：P1（空白席位原地切档后新预设的 `web_search` / `web_fetch` 等工具被全部剥离）｜发现：2026-12-13（Phase 2 `createRealCabinetHarness` + `handlePostSeat` 复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 使用 `POST /api/cabinet.seat` 将空白席位 `revoketest` 从 `cabinet-general` 原地切换为 `cabinet-external`（`clearance: 'internal'`，`rotated: false, sameSession: true`）。DSH 成功在同会话通过 `ap.select` 切为 `cabinet-external`，但会话实际可见工具清单中 **没有** `web_search` 与 `web_fetch`：

```json
{
  "h4b_h5a_switchStatus": 200,
  "h4b_h5a_rotated": false,
  "h4b_h5a_sameSession": true,
  "h5a_hasWebSearchAfterSwitchToExternal": false,
  "h5a_hasWebFetchAfterSwitchToExternal": false
}
```

## 根因（读码确认）
1. [tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L166-L177) 的 `reconcileAgent` 仅在 `!agentPresetTools.has(sid)` 时做一次快照，把当时初始预设挂载出来的非全局工具写死进 `agentPresetTools`（初次在 `cabinet-general` 时收集的是 `schedule_*`、`ask_user_question` 等）。
2. 当 [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L357) 对零历史空白会话通过 `ap.select(seat.preset)` 原地换档时，`sid` 不变但预设层的工具集已替换为 `cabinet-external` 的 `web_search`/`web_fetch`。`computeAllowedInherited`（[tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L137-L159)）仍拿 `liveGlobals ∪ stale agentPresetTools` 构造 `allow` 白名单传给 `tools.restrict({ allow })`，直接把全局层注入或跨层匹配的 `web_search`、`web_fetch` 全数屏蔽。

## 复现
1. 创建一个空白 `cabinet-general` 专席并激活会话（触发一次 `reconcileAgent`）。
2. 通过 `POST /api/cabinet.seat` (`action: 'update'`) 将其 `preset` 改为 `cabinet-external`、`clearance` 改为 `internal`（确认返回 `rotated` 不为 `true`）。
3. 检查 `agent.ctx.tools.schemas(agent)`，可见 `web_search` 与 `web_fetch` 全部丢失。

## 修复方案（候选，未选定）
- 方案 A：取消一次性 `agentPresetTools` 冻结，改在每次需要重算前用已知非受控视角（或结合当前已知预设工具清单 + 在 `host.onSessionBindingChange` / 检测到预设变化时清理 `agentPresetTools.delete(sid)` 并在无旧 `restrict` 遮罩下重采样 `schemas(agent)`）刷新 `preset` 层工具集。（优点：原地切档及延迟挂载的预设工具都可正确刷新；缺点：若旧 `restrict` 仍在位会导致新采样缺工具，需在先清理或仅由 `restrict` 外层视图取得全量工具名。）
- 方案 B：利用 `@deepseek-ai/dsh-agent-preset-registry` 暴露的当前挂载预设工具集合（或直接用策略规则 + 全局/预设已知能力目录计算 `allow`），完全不再通过反向推断 `schemas(agent)` 来猜测预设工具。（优点：彻底消除“采样受旧 restrict 遮蔽”鸡生蛋问题；缺点：需确认上游 `agentPresets` 或 `tools` 服务是否有无过滤视图 API。）

## 修好定义
- `tool-policy-hooks.ts` 改为按当前真实挂载预设（`agentPresets.composedPreset` / `seat.preset`）缓存每预设工具集，同步并入 `RESTRICTABLE_NATIVE_TOOLS_BY_TIER[preset]` 并在切档时通过 `agentPresets.acquireScope(preset)` 无遮罩刷新自定义预设工具；
- `service.ts:observeAgent` 优先读取 `composedPreset`，`seat-lifecycle.ts` 在 `ap.select` 完成后触发 `notifySessionPresetChanged`；
- 宿主测试证明空白席位原地由 `cabinet-general` 切为 `cabinet-external` 后 `web_search` 与 `web_fetch` 立即出现在 `tools.schemas(agent)`。

## 落地结果

- 已在 `tool-policy-hooks.ts` 以 `presetToolsByPreset` + `acquireScope(preset)` 配合 `restrictableNativeToolsForPreset` 同步/异步刷新预设工具，并订阅 `agent-preset/selected` 与 `service.ts` 的 `notifySessionPresetChanged`（优先读取 `composedPreset(agent.ctx)`）。经 `ifc-taint-hardening.spec.ts`（`cabinet-sealed -> cabinet-external` 获 `web_search`）验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
