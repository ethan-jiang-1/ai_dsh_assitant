---
status: 已结
opened: 2026-12-03
毕业：做现在
去向：none
---

# 清零最后两项黄灯：发布 README 滞后修正与客户端 2984 LOC 结构瘦身

> 立卡：2026-12-03 ｜ 状态：已结 ｜ 可关闭：是 ｜ 结案：2026-12-03 ｜ 去向：none

> 目标：在 `4c0c50d`（12 维体检 `34/36`、10 绿 2 黄）的基础上，消除维 5（随包 [`packages/dsh-smart-assistant/README.md`](../../../packages/dsh-smart-assistant/README.md#L80) 误将 `pre-push Git hooks` 列为延后项）与维 8（客户端源码 `2984/3000` LOC 已触发 Gate 7b 90% 余量告警），推动全仓 12 维全部回归绿灯（`36/36`）。

## 外部结果三要素

- **服务对象与触发点**：接手本仓的开发维护者、发布验包用户，以及每次 `pnpm verify` / `pnpm verify:fast` 的 Gate 7b 检查。
- **可观察状态变化**：
  1. [`packages/dsh-smart-assistant/README.md`](../../../packages/dsh-smart-assistant/README.md#L80) 移除已落地 `pre-push Git hooks` 延后项描述，与 `pnpm install-hooks` 现状一致；
  2. [`packages/dsh-smart-assistant/src/client/`](../../../packages/dsh-smart-assistant/src/client/index.ts) 抽取共享 UI/状态 helper（[`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts) dispatch 状态谓词、[`chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) `svgBox`/`openSchedulesPanel`/`deliverableOrFallback`/`renderMatterPendingBlock`/扩展 `renderConflictDiffCard`、[`sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 统一 starter 卡片与菜单动作、[`cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 查表化错误映射与复用冲突卡、[`ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) `pill`/`dBtn` 与 [`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts)/[`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts) 状态表收敛），将客户端源码从 `2,984` 降至 **`2,634` LOC**（距离 3,000 硬上限留出 366 行 / 12.2% 余量，彻底消除 `warn gate 07b headroom`）；
  3. 同步修正瘦身过程中单测捕获的一处 React Hooks 顺序问题（`menuActionBtn`）与两处数组子元素 key 告警。
- **端到端验证条件**：`pnpm check` 全绿（且无 `warn gate 07b headroom`）、`pnpm cdp:journeys` 5/5 绿、`pnpm probe:gates` 全通过、`pnpm pack-parity` 与 `pnpm release-smoke` 通过、`vendor/dsh` 保持只读。

## 问题与期望结果

1. **维 5（黄）**：`packages/dsh-smart-assistant/README.md:80` 仍将 `pre-push Git hooks` 列为 `延后项`，而 `4c0c50d` 已交付 `pnpm install-hooks` 脚手架与测试。
2. **维 8（黄）**：`src/client/` 物理行数达 `2,984 / 3,000`（余量仅 16 行 / 0.5%），Gate 7b 90% 阈值（2,700）持续告警。

## 方案与取舍

| 候选方向 | 取舍 | 理由 |
|---|---|---|
| 删减注释/压成单行密文凑行数 | 弃用 | 违背代码可维护性与注释完整性底线，属于假瘦身 |
| 放宽 Gate 7b 3,000 行上限 | 弃用 | 3,000 行薄 UI 预算是 V5 架构契约，放宽会掩盖复杂度膨胀 |
| 抽取共享助手与查表收敛逻辑，把客户端压回 `< 2,700` | 采用 | 消除真实重复逻辑（shared starter renderer、conflict card 复用、dispatch predicates、`renderMatterPendingBlock`、`svgBox`、错误查表），既减行数又降耦合 |

## 切片台账

| ID | 范围与内容 | 状态 |
|---|---|---|
| `YL-S1` | 修正 `packages/dsh-smart-assistant/README.md` 过期 `pre-push Git hooks` 延后项描述（消维 5 黄灯） | 已落地 |
| `YL-S2` | 客户端真实去重与助手抽取（`src/client/` 从 `2,984` 降至 `2,634` LOC，消维 8 黄灯并保持零行为回归） | 已落地 |
| `YL-S3` | 全量门禁 + 浏览器 CDP + 发包验证 + 归档提交 + 12 维复评（确认 `36/36` 全绿） | 已落地 |

## 验收与实跑证据

- **Client LOC**：`packages/dsh-smart-assistant/src/client/` 总计 `2,634` LOC（较 `2,984` 净减 `350` 行，`<= 2,650` 目标达成）；
- **`pnpm check`**：`typecheck`（含 `tsconfig.scripts.json` + `tsconfig.scripts.strict.json`）0 错、`pnpm test` `334 passed | 1 skipped`（53 通过文件 + 1 无 Key 自跳 `live` 文件）、`pnpm verify` `17/17` 全绿且**无 `warn gate 07b headroom`**；
- **`pnpm probe:gates`**：7/7 反向探针全红捕获符合预期；
- **`pnpm cdp:journeys`**：5/5 冻结浏览器旅程全绿（`consoleProblems=0, exceptions=0, assistantCalls=4, activeSessions=3`）；
- **`pnpm pack-parity` & `pnpm release-smoke`**：42 文件打包对等与真 Web 启动活跃（`/api/cabinet.state ok=true, seats=4`）全通过；
- **`vendor/dsh`**：`git -C vendor/dsh status --porcelain` 为空；
- **Agent Notes 体检**：局部结构瘦身与 1 行 README 同步无新跨阶段决策理由，依 `owner-first` 保留现有 12 篇 note（新建 0 / 修改 0 / 删除 0 / 冻结 0）。

## 仍未取

无（`YL-S1`～`YL-S3` 全部落地）。

可关闭：是
