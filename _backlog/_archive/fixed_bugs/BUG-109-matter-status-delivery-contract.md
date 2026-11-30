---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-109：事项「已交付」与交付契约脱节——draft 文件被虚标 delivered，且派单目录靠散文正则可整条丢失

> 严重级别：P1（信任级）｜发现：2026-12-01（重启后 4 张派单全程盯审）｜状态：已修（审查：agent — 读码复核交付契约链路 + 全量 `node checks/test/run.mjs --all`（190 passed）与 `pnpm verify`（17 checks） ｜ 去向：none）

前科：[BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md)（已修）修的是「无文件也显示已交付」；
本卡是它没接的另一半：**有文件也不等于已交付**——交付文件自述 `draft`/`for review` 时，事项状态照样翻 `delivered`。
同时暴露同族新症状：`deliverableDir` 靠**从回复散文里正则抠**，抠不到就整条目录丢失，真实交付物在面板上不可见。
期望状态契约（draft → pending_confirm → confirmed → delivered，以文件自述为准）由主理人席
2026-11-30 缺陷单提出，见 `runtime/harness-home/cabinet/desk/cabinet-ux-defects-2026-11-30.md`（P1，信任级）。

## 症状 A（虚标）：文件自述 draft/for review，事项翻 delivered

2026-12-01 00:22–00:25（profile `dev`，本机盯审），`cabinet/shared/matters.json` 三条：

| 事项 | matter 状态 | 交付文件自述（文件首部） |
|---|---|---|
| mtr-96a33116 研发购置设备 | `delivered`（00:23:43） | `状态：draft（待主人拍板）`（00-结论摘要 L2） |
| mtr-b8fad59d 销售团队外出Party | `delivered`（00:22:39） | `for review（草案，待主人拍三个板）`（01-三档预算方案 L3） |
| mtr-bb7dc807 运营团队大型活动 | `delivered`（00:24:41） | `for review（待主人拍三块板）`（README L3） |

三张专事的交付文件全部自我声明「待主人拍板」，即 **0 项经确认**，面板却给出「已交付」完成信号。
这正是 11-30 缺陷单缺陷 1 的复发形态（当时 BUG-098 修复后判定收窄为「目录存在」，契约维度未接）。

## 症状 B（漏标）：deliverableDir 从回复散文正则抠，抠不到整条丢失

同一时段第 4 张派单（对照态，执行质量本身全程正常）：

- `dsp-b55a0640`（户外Party采购，→ 机要秘书）00:23:57 `done`，但 dispatch 记录
  **`deliverableDir` 缺失**，对应事项 `mtr-d1e5e5b8` 停在 `turned`、`deliverableDirs: []`。
- 而台面上**真实存在** `deliverables/2026-12-01-outdoor-party-procurement/`（01 主方案 27.9KB、
  02 照买清单、README，00:22–00:23 落盘，`verify_deliverable` VERIFIED OK figures=79）。
- 子席的 `present` 调用参数里明确带 `deliverables/2026-12-01-outdoor-party-procurement/…` 字面路径，
  但最终回复散文里没写 `deliverables/…` 字面量 → 正则落空。
- UI 后果：事项卡不显示「📎 N 份交付物」（[matter-cards.ts:73](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L73)）；
  派单行「右栏溯源阅读」按钮不出现（[session-views.ts:92](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L92)，
  依赖 `dispatch.deliverableDir`）。主人必须自己知道文件在哪。

## 现场证据（transcript 锚点）

- 户外Party 子会话 `412fce84…`：00:23:34 `verify_deliverable` VERIFIED OK（figures=79）；00:23:5x
  `present`（两文件，参数含字面路径）；最终回复（= dispatch `replyPreview`）通篇无 `deliverables/` 字面量。
- 另三张子会话的最终回复恰好各含字面路径（如运营单回复 `[2026-12-01-ops-major-event](deliverables/2026-12-01-ops-major-event/README.md)`）→ `deliverableDir` 记上、事项翻 `delivered`。
- 同一批派单、同一完成路径，仅因回复措辞差异产生 `delivered` vs `turned` 两种结论——状态由散文措辞决定。

## 根因（已确认，读码）

1. `packages/dsh-smart-assistant/src/host/roster-bridge.ts:437-464`（`syncMatterFromDispatch`）与
   `:466-487`（`handleMatterTurnEnd`）：`record.status === 'done'` 且 `hasLiveDeliverables` → fallback `'delivered'`。
2. `hasLiveDeliverables`（`:407-413`）仅判「声明目录里存在至少一个非点文件」（`dirHasFiles`）——
   **存在性 ≠ 交付契约**；文件内 `draft`/`for review` 自述完全未参与判定。
3. `deliverableDir` 唯一来源是回复散文正则 `/(deliverables\/[a-zA-Z0-9._-]+)/u`
   （`:658` 异步派单结算、`:2256` 同步派单结算）——`present`/`verify_deliverable` 工具调用参数里的
   真实路径与 `deliverables/presented` 事件均未被消费；`:445-447` 事项目录只能从该字段补充。
   字符集 `[a-zA-Z0-9._-]` 也意味着含中文/空格的目录名（席位按仓库惯例用中文名文件时所在的目录是
   ASCII slug，此处暂未踩雷，但同类脆弱）。

## 复现

1. `pnpm start` 起实例，客厅派一张会产出 deliverables 目录的专事；
2. 让子席最终回复**不带** `deliverables/<slug>` 字面路径（或复用本单：直接看 `dsp-b55a0640`）；
3. 查 `cabinet/dispatches.json`：该派单 `deliverableDir` 缺失；查 `cabinet/shared/matters.json`：事项 `turned`、`dirs: []`，面板无 📎；
4. 症状 A：任一张交付文件自述 `draft`，dispatch done 后事项即 `delivered`。

## 修复方案（已选）

1. `cabinet-core/roster/deliverable-contract.ts`（新）：契约状态纯解析 `classifyDeliverableTexts()`（显式 `状态/status` 行优先，其次全文标记；draft/review 与 confirmed 并存取最保守）＋ 路径归一 `toDeskDeliverableDir()` / `collectDeliverableDirs()`（绝对或相对路径 → `deliverables/<slug>`）。
2. `matters.ts`：`MatterStatus` 增 `pending_confirm`；`MatterRecord` 增 `deliverableState`；`resolveDeliveredStatus(hasFiles, state)` 收敛为唯一映射（draft/review → `pending_confirm`，无文件 → `turned`）。
3. `roster-bridge.ts`：订阅 `tool/call`（`present`/`verify_deliverable`/`write`/`edit` 参数）与 `deliverables/presented` 事件按会话累计交付目录，结算时写入 dispatch/事项；契约状态来自读盘，回复散文正则降为最后兜底。
4. 客户端 `matterStatusInfo` 增 `pending_confirm`「待你拍板」。
5. 测试：core 纯函数用例；host 复现两症状（draft 文件不翻 delivered；回复无字面路径仍记目录）。

## 修好定义（判据，非计划）

- **契约维度**：事项完成信号只允许来自交付契约状态（`draft` → 待主人确认 → confirmed/delivered），
  判定输入至少包含交付文件自述状态；文件显式 `draft`/`for review` 时，面板与 matters.json
  不得出现 `delivered`（11-30 缺陷单验收 1–3 全文适用）。
- **目录维度**：`deliverableDir` 改由工具事件（`present`/`verify_deliverable` 参数、`deliverables/presented`）
   或工作台扫描确定，不得依赖回复散文正则；验收：复现步骤 2 场景下 dispatch 记录目录、
   事项卡显示 📎、右栏溯源阅读可用。
- **回归判据**：现存 7 条 matters 读取不迁移不炸；BUG-098 原有用例（无文件 → turned）保持绿。

## 关联

- 前科：[BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md)（已修归档）——本卡是其判定残余；修复时两卡判据需合并考虑。
- 期望契约出处：`runtime/harness-home/cabinet/desk/cabinet-ux-defects-2026-11-30.md`（缺陷 1/2/3，含验收标准）。
- 本轮盯审四单执行质量本身无问题（skills 对口、cabinet_calc 确定性测算、verify 闭环、回流正常），
  缺陷集中在状态契约层，不影响交付文件内容。

## 修复落地（证据）

- `cabinet-core/roster/deliverable-contract.ts`（新）：`classifyDeliverableText` / `classifyDeliverableTexts`（显式 `状态/status` 行优先，draft/review 与 confirmed 并存取最保守）、`toDeskDeliverableDir` / `collectDeliverableDirs`（绝对/相对路径 → `deliverables/<slug>`，越界与穿越拒绝）。
- `matters.ts`：`MatterStatus` 增 `pending_confirm`；`MatterRecord.deliverableState`；`resolveDeliveredStatus(hasFiles, state)` 成为唯一映射。
- `roster-bridge.ts`：订阅 `tool/call`（`present` / `verify_deliverable` / `write` / `edit` 参数）与 `deliverables/presented`，目录**立即**写入执行中 dispatch 与事项；结算与回合结束读盘判定契约（README 优先、主文档次之），回复散文正则降为最后兜底。客户端 `matterStatusInfo` 增「待你拍板」。
- 证据：`tests/core/bug-109-114-contracts.spec.ts`（解析/归一/映射）；`tests/host/cabinet-host-and-roster.spec.ts`（`present` 参数 → `deliverableDirs`，draft README → `pending_confirm` + `deliverableState: review`）。
- 回归：BUG-098 原用例（无文件 → `turned`；无契约声明的 `# chat` → `delivered`）保持绿；旧 `matters.json` 以可选字段读取，不迁移不炸。
