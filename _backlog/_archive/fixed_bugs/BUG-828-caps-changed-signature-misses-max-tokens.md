---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-828：`capsChanged` 的 modelProfile 签名漏掉 `maxTokens`：只改 maxTokens 的活会话更新 200 而不是 409

> 严重级别：P2（违反「能力/密级变更需先开启新篇章」守卫：manifest 已写 2000，活会话的 agent/request 闭包仍是旧 1000；用户以为生效，实际旧会话用旧值）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r7-*.spec.ts 8/8 绿（修前 8 红） ｜ 去向：none

## 抓法

合同定向：`state-and-seat.ts:771-777` 的 `capField('modelProfile')` 只拼 reasoningEffort|modelHint，漏 maxTokens；路由探针。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-max-tokens.ts
```

## 现象与现场证据

```
create 200 {"modelProfile":{"reasoningEffort":"inherit","maxTokens":1000}}
maxTokens-only update -> 200 ... "modelProfile":{"reasoningEffort":"inherit","maxTokens":2000} ... "currentSessionId":"sess-2"
manifest maxTokens -> {"reasoningEffort":"inherit","maxTokens":2000}
reasoningEffort update -> 409 rotation_required ...
```

- `state-and-seat.ts:772`：`if (key === 'modelProfile') return \`${reasoningEffort ?? ''}|${modelHint ?? ''}\``（无 maxTokens）。
- `roster-bridge.ts:1056-1063` 的 agent/request 闭包在 bindPrimaryEffort 时捕获 maxTokens；`if (this.effortDisposers.has(sid)) return` 不重绑。
- 相反证据：`cabinet-routes.spec.ts` 的 BUG-649 只覆盖 preset 变更；全 tests 无 rotation_required/maxTokens 断言。

## 根因（读码确认）

- modelProfile 的字符串签名丢字段 → capsChanged=false → 跳过 409 守卫 → 200 提交 manifest，活会话仍旧闭包。

## 复现

1. create 席位 `capabilities:{modelProfile:{reasoningEffort:'inherit',maxTokens:1000}}`，ensureSeatSession。
2. update 同席位 `maxTokens:2000` → 200（对照改 reasoningEffort → 409）。
3. 读 manifest maxTokens=2000；活会话 agent/request 闭包仍 1000。

## 修复方案（候选，未选定）

- 方案 A：capField('modelProfile') 签名补 maxTokens（代价：最小）。
- 方案 B：整个 modelProfile 直接 JSON.stringify 比较（代价：键序不同误判，需规范化）。
- 方案 C：不只修签名，还把 maxTokens 变更接到重绑 listener 路径（与 BUG-829 一起）。

## 修好定义

- **值域**：`tests/host/round4-r7-seat-routes.spec.ts` → `BUG-828: capsChanged includes modelProfile.maxTokens so a live maxTokens-only update is 409`。该 `it()` 覆盖：live 会话 `maxTokens` 1000 → 2000 仅此项变更 → 409 `rotation_required` 且 manifest 仍 1000；删除 `maxTokens` → 409；`reasoningEffort`-only 对照仍 409；rotate 到空白会话后同 payload → 200 且 manifest 落 2000。非法 `maxTokens`（<64 / >262144 / 非整数）仍由 `validateSeatCapabilities` 400（未改，旧路径）。
- **表示**：同一 `it()`：比较走 `resolveEffectiveCapabilities` 的有效能力签名，`modelProfile` 的 `reasoningEffort` / `modelHint` / `maxTokens` 全部参与；`reasoningEffort: 'inherit'` 与省略按有效值同一判定。
- **时序**：同一 `it()`：409 后 manifest 未变（无半提交）→ `rotate` → 同 payload 200 并落盘；与 BUG-827 的空白会话放行一致。
- **相反证据**：`tests/host/cabinet-routes.spec.ts > BUG-649 (host): rejects direct invalid preset+capabilities pairs with 400 while succeeding once clamped`；`tests/host/dream-coordinator-and-facade.spec.ts > uses 3-tier model fallback (agentDefaultModel when cold, modelProfile hint when configured) with lowest reasoning effort & >= 2048 maxTokens`；`docs/contracts/presets.md`「`maxTokens` 经 `agent/request`（`prepend: true`）生效」。

## 修复落地（2026-12-21）

变更：
- `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`：`capsChanged` 改比较 `resolveEffectiveCapabilities` 的有效能力签名，`maxTokens`（及 `modelHint`）纳入比较（同时消掉 BUG-827 的缺省 fsMode 误判）。

回归：
- `tests/host/round4-r7-seat-routes.spec.ts > BUG-828: capsChanged includes modelProfile.maxTokens so a live maxTokens-only update is 409`：修前红（`expected 200 to be 409`：maxTokens-only 更新被放行）→ 修后绿。
- 相邻 suite：同 BUG-827 的 12 文件 93 passed；`tsconfig.host.json` typecheck ok。
