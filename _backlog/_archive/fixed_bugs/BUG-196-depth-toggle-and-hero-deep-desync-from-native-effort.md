---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-196：单档模型下「深想」切换与 Hero `MODE · DEEP` 快捷卡仍会与原生 `modelDirectories` effort 脱节谎报

> 严重级别：P1（思考深度切换谎报 / BUG-129 残留死角）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L20-L35) 的 `syncDepthToNative` 当模型只支持单一 `low` 档位（`efforts: [{ id: 'low' }]`、无 `'high'`）时，第 `29` 行回退取 `efforts[efforts.length - 1]`（仍是 `'low'`），随后第 `31` 行因 `target.id === current.reasoningEffort`（`'low' === 'low'`）直接返回 `{ ok: true, high: false }`，使左侧开关停在 `深想`（`data-depth="deep"`）而原生模型保持 `'low'`；同时 [`sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L190) 的 `MODE · DEEP` 快捷入口只写 `store.setTurnIntent`，完全不调 `syncDepthToNative`。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 3`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts
```

在绑定仅含 `efforts: [{ id: 'low' }]` 的 `modelDirectories` 后点击 `[data-testid="dsha-input-depth-deep"]`，`data-depth` 变为 `'deep'` 而原生 `reasoningEffort` 保持 `'low'` 且 `directory.select` 未被调用；在含 `low`/`high` 的模型上点击 `[data-testid="dsha-hero-starter-0"]`（`MODE · DEEP`），`turnIntent.depthMode` 变成 `'deep'` 而原生 `effort` 仍为 `'low'`。

## 根因（读码确认）

1. [`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L28-L33)：当 `deep === true` 时，`efforts.find(level => level.id === 'high') ?? efforts[efforts.length - 1]` 在 `efforts` 只有 `['low']` 时选出 `'low'`，随后 `if (target.id === current.reasoningEffort) return { ok: true, high }` 把“根本切不到高档”误报成 `ok: true`，跳过第 `50-53` 行的 `BUG-129` 回正逻辑。
2. `sidebar-slots.ts:190` 点击带 `deepMode: true` 的 Hero 起手卡时仅调用 `store.setTurnIntent(activeSid, { depthMode: 'deep' })`，未同步调用原生 `modelDirectories` 档位。

## 复现

1. 向客户端注册一个 `reasoning.efforts` 仅为 `[{ id: 'low' }]` 的 `modelDirectories` 服务，点击底部「深想」开关 → 开关显示 `深想` 而模型档位仍为 `low`。
2. 在支持 `low` + `high` 的 `modelDirectories` 下点击客厅 Hero `MODE · DEEP` 起手卡 → `turnIntent` 变为 `deep` 而右侧原生档位仍停在 `low`。

## 修复方案（候选，未选定）

- **方案 A（修正 `syncDepthToNative` 目标档校验 + 导出共用至 Hero 快捷卡）**：
  - 在 `syncDepthToNative` 中，当 `deep === true` 时要求真实存在非低档位（如 `efforts.some(e => e.id === 'high')` 或至少 `efforts.length >= 2 && target.id !== 'low'`），否则返回 `{ ok: false, high }`；
  - 将 `syncDepthToNative` 抽取导出并在 `sidebar-slots.ts` 点击 `deepMode` 起手卡时同步调用。
  - **代价**：两处入口共用同一不变式，但让 `sidebar-slots.ts` 轻度依赖 `composer-controls.ts` 的同步函数。
- **方案 B（当 `modelDirectories` 不支持 `'high'` 档位时直接在 UI 禁用「深想」按钮）**：
  - **代价**：能从交互前置防呆，但需订阅 `directory.store` 并在模型切换时响应式重渲染，且 Hero 起手卡仍需补齐同步逻辑。

## 修好定义

1. 单档 `low` 模型点击「深想」或 Hero `MODE · DEEP` 时均准确回滚为 `quick` 并提示原生档位不可切换；
2. 支持 `low`/`high` 的模型切换双侧一致。

## 验收证据

- [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) · [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts): 修复 `syncDepthToNative` 并共用 `applyTurnIntentWithSync`。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 BUG-196 单档模型拒绝与 Hero 回滚验证。
