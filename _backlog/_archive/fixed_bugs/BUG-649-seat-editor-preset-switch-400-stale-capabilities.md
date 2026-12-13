---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-649：席位编辑器切换档位时未裁剪旧档位 `capabilities` 字段，导致默认专席降档编辑必现 HTTP 400

> 严重级别：P1（核心配置交互阻断：默认 `finance` / `secretary` 等席位携带 `calc: true` 或 `sessionRecall: true`，在 UI 席位编辑器中直接切换能力档位保存必失败）｜发现：2026-12-13（实机服务端 CDP 实测）｜状态：已修 ｜ 去向：[2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- 默认 `executive-cabinet` 蓝图中：`finance`（`cabinet-sealed`）显式声明 `capabilities.tools.calc: true`，`secretary` / `chief`（`cabinet-general`）显式声明 `capabilities.tools.sessionRecall: true`。
- [`cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L790-L798) 在档位下拉框 `onChange` 时仅裁剪了 `authorizedDirs`、`clearance`、`canDispatch`，**未裁剪 `existingCaps.tools` 内受物理上限约束的旧字段**；同时保存时第 [`459-465`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L459-L465) 行原样透传 `{ tools: { ...(existingCaps?.tools ?? {}), fsMode: draft.fsMode }, ... }`。
- 后端 [`state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L702-L713) 仅在请求体**完全省略** `'capabilities'` 键时才调 `clampCapabilitiesForPreset(existingCaps, nextPreset)`；只要请求体包含 `capabilities`（即 UI 永远会发的情况），就直接交由 [`validateSeatCapabilities`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L118-L137) 拒绝。
- 在实时跑起的 Web 服务（`cdp-explore.ts` `[CDP 5]` & `[CDP 7]`）中，以浏览器完全一致的 `saveSeat` 载荷请求切换 `finance` 档位至 `cabinet-external` 实测结果：
  - HTTP **`400`**（browser `failedRequests: ["http 400: http://127.0.0.1:52588/api/cabinet.seat"]`）：
    `"finance: cabinet-external seats cannot enable offline cabinet_calc (violates external isolation tier)"`
  - 同理，将默认 `secretary`（带 `sessionRecall: true`）在编辑器切向 `cabinet-external` 或 `cabinet-sealed` 也会命中 `"only cabinet-general seats may enable session_recall"` 被拒。

## 根因（读码确认）

- [`cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L459-L465,L790-L798) 与 [`state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L702-L713) 双方契约脱节：前端默认整包回写旧 `existingCaps.tools`，而后端仅在缺少 `capabilities` 字段时才做跨档降级裁剪，且两端都未过滤目标档不再支持的 `disableNativeTools`（如从 `cabinet-external` 切走时的 `web_search`）。

## 复现

1. 在「我的幕僚」中点击默认 `finance`（或 `secretary`）的「编辑」。
2. 将「能力档位」改为 `cabinet-external` 并把密级调为 `internal`（或从 `secretary` 改为 `cabinet-sealed`），点击保存。
3. 观察 `POST /api/cabinet.seat` 返回 HTTP 400 拒绝（无法完成保存，也无法在 UI 中撤销旧档特有开关）。

## 修复方案（候选，未选定）

- **方案 A**：在 [`cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L459-L465) 构建 `update` 载荷时，当 `draft.preset !== existingSeat?.preset` 自动裁剪掉新档物理不支持的字段（对 `cabinet-external` 移除 `tools.calc`、对非 `cabinet-general` 移除 `tools.sessionRecall`、从 `disableNativeTools` 滤除不属于新档的工具）；**同时**或优先由 [`state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L702-L716) 在用户显式切换 `preset` 时对沿用字段（或仅前端表单无法编辑的隐含开关）执行幂等物理收敛并记审计/警告，避免保留任何越级配置。（代价：如用户通过直接 API 调用故意传冲突的 `(preset=cabinet-external, calc=true)` 仍应 400 拒绝以保持契约严格，此时前端主动按档位裁剪是最准确的边界职责划分。）
- **方案 B**：在 Seat Editor 表单的高级设置区域显式暴露 `calc`、`sessionRecall` 等开关并随切换 `preset` 自动联动重置勾选态。（代价：UI 复杂度增加，但用户可明确看到并手动调节每一项细分开关。）

## 修好定义
- `cabinet-panel.tsx` 在席位编辑器切换 `preset` 并提交时，在保持零 `src/core` 运行时导入（满足 Gate 07b）前提下按目标预设物理边界自动裁剪 `tools.calc`、`tools.sessionRecall` 及不兼容的 `disableNativeTools`，同时保持服务端对直接提交冲突载荷返回严格 HTTP 400；
- `tests/client/cabinet-ui-slots.spec.ts` 与 `tests/host/cabinet-routes.spec.ts` 覆盖 UI 切档裁剪与直接 API 400/合法载荷对照。

## 落地结果
- 已在 [`cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) 落地方案 A（新增纯本地 `buildSeatToolsCapabilities` 并在前端 UI + 后端 HTTP 双向通过单测验证）；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui`（10 文件 125/125 + `walk:dirty`）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
