---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-659：`BUG-649` 的档位切换裁剪不完整：`disableNativeTools` 里「源档合法、目标档不继承」的工具（如 `session_recall`）未被裁掉，UI 切档仍稳定 400

> 严重级别：P1（核心配置交互阻断：`cabinet-general` 席位只要声明过 `disableNativeTools: ['session_recall']`，就再也无法通过「我的幕僚」把档位切到 `cabinet-external` / `cabinet-sealed`，只能改 YAML）｜发现：2026-12-13（真实 Harness `handlePostSeat` 端到端，`probe-e-host2.ts` E5）｜状态：排查中

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-e-host2.ts` 的 `E5` 段（`secretary`，`cabinet-general`）：

  ```json
  "E5": {
    "seatId": "secretary", "preset": "cabinet-general",
    "status": 400,
    "ok": false,
    "error": "disableNativeTools cannot restrict non-inherited or unavailable tool(s) on cabinet-sealed: session_recall, schedule_create, web_search; use dedicated capability switches for host tools or select tools inherited by this tier."
  }
  ```

- 按修复后客户端 [`buildSeatToolsCapabilities`](../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L173-L199) 的逻辑**原样裁剪**后再发同一请求，仍然 400：

  ```json
  "E5ClientClamp": {
    "clampedList": ["session_recall"],           // schedule_create / web_search 被裁掉，session_recall 留下
    "status": 400,
    "ok": false,
    "error": "disableNativeTools cannot restrict non-inherited or unavailable tool(s) on cabinet-sealed: session_recall; ..."
  }
  ```

  即「客户端裁剪」放过了 `session_recall`，而服务端 `unsupportedNativeToolNames` 判定它在 `cabinet-sealed` 上不可继承 → 400。

- 对照 `probe-d-host.ts` D12/D13：`finance`（带 `calc: true`）切到 `cabinet-external` 时，旧载荷 400、按新客户端裁剪后的载荷 200 —— 说明修复只覆盖了 `calc` / `sessionRecall` / 两个硬编码集合（`GENERAL_ONLY_NATIVE_TOOLS`、`EXTERNAL_ONLY_NATIVE_TOOLS`）里的工具。

## 根因（读码确认）

- 客户端 [`cabinet-panel.tsx`](../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx#L173-L199) 的 `buildSeatToolsCapabilities` 用**两套手写常量**做裁剪：
  - `GENERAL_ONLY_NATIVE_TOOLS = ['schedule_create','schedule_list','schedule_view','schedule_edit','ask_user_question']`
  - `EXTERNAL_ONLY_NATIVE_TOOLS = ['web_search','web_fetch']`
  未覆盖 `session_recall`（`cabinet-general` 专属、`tool-catalog.ts` 已标为仅 general 可继承），也未覆盖 `cabinet_calc` 之外的 host-own 与 tier-extra 差异。
- 服务端 [`state-and-seat.ts`](../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L517-L532) 的 `unsupportedNativeToolNames` 以 `restrictableNativeToolsForPreset(preset)` 为唯一真相（[`capabilities.ts`](../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L49-L51) → `RESTRICTABLE_NATIVE_TOOLS_BY_TIER`）；客户端的硬编码集合与该单一真相是**两份会漂移的事实**，`session_recall` 即漂移点。
- 同理 [`state-and-seat.ts`](../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L702-L717) 只在请求体**省略** `capabilities` 时才走 `clampCapabilitiesForPreset`（[`state-and-seat.ts`](../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L172-L201)），而 UI 永远会带 `capabilities`，所以服务端兜底裁剪在真实 UI 路径上不生效。

## 复现

1. 在 `<cabinetHome>/cabinet.yaml` 给非主入口的 `cabinet-general` 席位（默认蓝图里的 `secretary`）加：
   ```yaml
   capabilities:
     tools:
       disableNativeTools: [session_recall]
   ```
2. 打开「我的幕僚」→ 编辑 `secretary` → 能力档位改为 `cabinet-external`（或 `cabinet-sealed`）→ 保存。
3. 观察 `POST /api/cabinet.seat` 返回 400：`disableNativeTools cannot restrict non-inherited or unavailable tool(s) ...: session_recall`；界面无法完成切档，也没有任何「移除该禁用项」的入口。
4. 或跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-e-host2.ts` 看 `E5` / `E5ClientClamp`。

## 修复方案（候选，未选定）

- **方案 A（单一真相）**：把 `restrictableNativeToolsForPreset` 的结果通过 `/api/cabinet.state`（或已有的 seat schema 端点）暴露给客户端，`buildSeatToolsCapabilities` 直接按「目标档可继承工具集合」过滤，删掉两套手写常量。（代价：`state` 载荷增加一个字段；客户端需要按目标档现算而非用常量。）
- **方案 B（服务端兜底）**：在 [`state-and-seat.ts`](../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L702-L717) 里，当 `preset` 发生变化时，对传入 `capabilities` 中**新档不可继承**的 `disableNativeTools` 条目执行幂等剔除（仅剔除、不新增），而不是直接 400；若剔除后仍有非法项再报错。同时补一条审计/日志说明发生了收敛。（代价：与现有「显式冲突必须 400」的契约存在张力，需要明确「切档时收敛、同档时严格」的分界。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
