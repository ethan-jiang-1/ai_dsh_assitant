---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-659：`BUG-649` 的档位切换裁剪不完整：`disableNativeTools` 里「源档合法、目标档不继承」的工具（如 `session_recall`）未被裁掉，UI 切档仍稳定 400

> 严重级别：P1（核心配置交互阻断：`cabinet-general` 席位只要声明过 `disableNativeTools: ['session_recall']`，就再也无法通过「我的幕僚」把档位切到 `cabinet-external` / `cabinet-sealed`，只能改 YAML）｜发现：2026-12-13（真实 Harness `handlePostSeat` 端到端，`probe-e-host2.ts` E5）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 542/542 + `pnpm verify` 17/17 ｜ 去向：none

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

## 修复方案（选定：方案 B 的严格版 —— 切档收敛，同档严格）

- **服务端兜底即真相**：`handlePostSeat` 在 **`preset` 发生变化**时，用既有的 `unsupportedNativeToolNames(ctx, nextPreset, caps)`（它本身就是 `restrictableNativeToolsForPreset` + 真实 `tools.schemas()` 的合成真相）判定哪些 `disableNativeTools` 条目在新档「既不可继承也不存在」，**幂等剔除**（只删不加），再走原有的严格校验；剔除结果经 `convergedDisableNativeTools` 回传 UI。`preset` 未变时保持「显式非法即 400」的旧契约，不放宽同档的严格性。
- **客户端删掉第二份真相**：`buildSeatToolsCapabilities` 不再维护 `GENERAL_ONLY_NATIVE_TOOLS` / `EXTERNAL_ONLY_NATIVE_TOOLS` 两份手写集合——那正是 `session_recall` 漂移的来源。客户端只保留「非列表项」的裁剪（`calc` / `sessionRecall`，这两个是字段语义而非工具名集合），切档合法性交给服务端唯一真源。
- 为什么不是纯客户端（方案 A 暴露工具清单给客户端）：那仍然是把同一事实送到两个地方计算，客户端多一份可漂移的投影；而服务端本来就是唯一执行者，收敛点放在这里零新增契约。

## 修好定义

- `cabinet-general` 席位声明 `capabilities.tools.disableNativeTools: ['session_recall']` 后，把 preset 切到 `cabinet-sealed` / `cabinet-external`（请求体照 UI 形态带 `capabilities`）返回 **200**，持久化后的席位不再含该项，响应带 `convergedDisableNativeTools: ['session_recall']`。
- 同一档位内提交一个该档不接受的 `disableNativeTools` 条目仍然返回 **400**（严格性不退化）。
- 客户端 `buildSeatToolsCapabilities` 不再按档位过滤 `disableNativeTools`（无第二份集合常量）；`calc` / `sessionRecall` 的非列表项裁剪保留。

## 修复落地

- 代码：[`state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts) 的 `preset` 变化收敛分支与 `convergedDisableNativeTools` 回传；[`cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) 删除两套手写常量与 `disableNativeTools` 过滤。
- 旧断言同步改正：[`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts) 的 BUG-649 用例原先断言「客户端会把 `ask_user_question` 裁掉」——那正是本卡的漂移点，现改为「客户端原样转发，服务端收敛」。
- 回归测试：[`tests/host/cabinet-routes.spec.ts`](../../../tests/host/cabinet-routes.spec.ts) 新增切档收敛 + 同档严格两条断言。
- 证据（2026-12-14）：core+host+client 59 文件 **542/542**；`pnpm verify` 17/17；lint/dup 干净。
