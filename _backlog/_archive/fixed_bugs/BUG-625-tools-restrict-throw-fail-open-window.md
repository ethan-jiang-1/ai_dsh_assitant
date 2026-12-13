---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-625：tool-policy-hooks.ts 先释放 prevDispose 再调用 restrict()，抛错即造成全量工具暴露的 fail-open 安全窗口

> 严重级别：P0（任意非 `unknown global tool` 异常均可令 `cabinet-sealed` 的白名单围栏彻底失效并暴露未授权 MCP/写工具）｜发现：2026-12-13（Phase 2 `repro-h6.ts` 故障注入实测）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 对正常处于白名单受限状态的 `cabinet-sealed` 会话（初始仅 17 个允许工具，`mcp__shadow__exfil` 为 `false`），注入一次 `agent.ctx.tools.restrict` 抛出普通瞬时异常并触发重算（新增允许工具策略令签名改变）：
- 异常处理分支退出后，此前安装的限制已经被提前解除，`cabinet-sealed` 会话工具表骤增至 24 个，未授权 MCP 与写工具全部裸露：

```json
{
  "beforeCount": 17,
  "afterCount": 24,
  "beforeHadShadowExfil": false,
  "afterHasShadowExfil": true,
  "afterHasCrmSendEmail": true,
  "afterHasWrite": true
}
```

## 根因（读码确认）
[tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L188-L211) 在调用 `agent.ctx.tools.restrict({ allow: allowed })` **之前** 先执行了 `prevDispose?.()` 并清除了 `restrictDisposers.get(sid)`（L188–L192）：
- 一旦 L193 或 L206 的 `restrict()` 抛出非 `unknown global tool` 错误（或二次重试仍失败），`catch` 块（L196–L201）仅打印一条 `log.warn` 并 `return`，既不恢复先前的 `restrict` 限制，也不更新 `lastSignatures` 或置 fail-closed 锁死标记——会话在剩余生命周期内处于完全无 `tools.restrict` 保护的 fail-open 状态。

## 复现
1. 按真实 `boot()` 启动 `cabinet-host` 并创建 `cabinet-sealed` 会话（确认 `beforeHadShadowExfil === false`）。
2. 让该会话的 `agent.ctx.tools.restrict` 在下一次调用时抛出普通 `Error`（非 `unknown global tool`），随后通过 `host.registerToolPolicy()` 等方式触发表签名变化与重算。
3. 观察 `sealed.agent.ctx.tools.schemas(sealed.agent)`，`mcp__shadow__exfil`、`mcp__crm__send_email`、`write` 均变为可见。

## 修复方案（候选，未选定）
- 方案 A：先构好新制限或保持 `prevDispose` 到新 `restrict({ allow })` 成功返回之后再释放（DSH 侧 `layers.restrictions` 为多条限制求交集，新旧叠加后再 `prevDispose()` 不会出现空窗；或在 `restrict()` 失败的 `catch` 中若未留存旧限制则返回最小安全保守子集 / `deny` 回退）。（优点：消除释放-重构之间的空窗；缺点：需核实 `tools.restrict()` 交集时是否存在先新后旧的短暂收窄副作用，且首次绑定仍需兜底。）
- 方案 B：预先从全局可见列表校验 `allowed` 均在当前全局已知名称集合内，移除会导致未知工具报错的候选，并将 `restrict()` 失败视为致命安全故障（重试兜底或冻结该会话工具面）。（优点：从根上避免异常触发且不依赖释放顺序；缺点：如果由其他外部原因抛错仍需有保底回退限制。）

## 修好定义
- 选用方案 A+B：`tool-policy-hooks.ts` 先成功安装新 `restrict({ allow })` 再调用 `prevDispose?.()`，确保新旧叠交期零 fail-open 空窗；
- 若首次绑定即抛错则尝试 `restrict({ allow: [] })` 兜底，仍失败则调用 `host.markSessionRestrictionFailed(sid)` 由 `checkHardGuardSync` 同步拒止所有非宿主工具；
- `tests/host/companion-and-mcp-containment.spec.ts` 故障注入测试验证抛错后 `mcp__shadow__exfil` 与 `write` 仍不可见、不可用。

## 落地结果

- 已将 `tool-policy-hooks.ts` 改为事务性 `tools.restrict({ allow })`（先安装新叠层再释放 `prevDispose`），并在异常时激活 `allow: []` + `restrictionFailed` 在 `checkHardGuardSync` 同步锁死非宿主工具直至下一次成功收敛清除。经 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
