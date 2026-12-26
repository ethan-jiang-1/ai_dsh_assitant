---
status: 已结
opened: 2026-12-27
closed: 2026-12-27
---

# 收口：活跃缺陷分批清剿（BUG-1098..1120）

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 21/21 缺陷卡已修并归档；5 批 fresh-context 对抗复核均补测后 PASS；`pnpm check` 1683/1683 + verify 17/17

**问题与期望结果：** 用户要求系统化扫描 `_backlog/bugs/` 现有 21 张活跃缺陷卡，按共享机制分批修复；批次容量尽量大以摊薄测试、验证与审查成本，同时保持高质量修复。
**当前情况：** 21 张卡（20 P1 + 1 P2）均处于 `排查中`，已有复现与根因线索，但都没有 `## 修好定义` 与回归测试；`261227-ui-e2e-story-exploration` 的 S3 留下测试下沉与修复未做。
**未决问题：** 各卡根因以读码确认与 e2e 证据为主，动码前仍须在最低真实边界重放红测；若根因或路径被证伪，按卡翻回 `排查中` 并保留撤回记录。
**下一步：** 依次执行 `## 切片台账` 的 B1–B5；每批内先逐卡翻 `修复就绪`，红测 → 修复 → 绿测 → 兄弟面清扫 → 独立对抗审查 → `pnpm verify`，再同变更归档整批卡。

## 外部结果三要素

- **触发**：用户点名 `_backlog/bugs`，要求系统化扫描、按批修复并 setup goal 推进。
- **用户/维护者得到**：21 张活跃缺陷全部按共享机制分批修复、回归与归档；每批有红绿证据、独立审查与验证记录。
- **完成条件**：验收标准 1–5 全满足；活跃 `_backlog/bugs` 清零、索引一致、`pnpm check` / `pnpm verify` 绿。

## 验收标准

1. B1–B5 每批的每张卡都从 `排查中` 走到 `修复就绪` → `修复落地` → `已修` 并归档；卡内 `## 修好定义` 五轴齐全（值域 / 表示 / 时序 / 相反证据 / 升维）并含所需的 L1 重构声明。
2. 每张卡至少一条永久回归测试，先在最低真实边界见过红，修复后转绿；红/绿命令与测试 id 记在卡内 `## 修复关联`。
3. 每批完成兄弟面扫描与独立 fresh-context 对抗复核（`commit-adversarial-review`），结论记在卡或本卡；发现的新缺陷当场建 `BUG-NNN` 卡，不吞。
4. 每批跑对应边界测试与 `pnpm check`；最终全量 `pnpm check` 绿并记证据。
5. 归档同变更完成：`_backlog/bugs` 索引与 `_archive/fixed_bugs` 一致，`_backlog/issues` 台账与索引一致，`pnpm verify` 绿。

## 批次规划（按共享机制）

| 批 | 共享机制 / 面 | 卡 | 数量 |
|---|---|---|---|
| B1 | 席位/名册一致性：席位配置与快照在会话、草稿、路由、停用四条消费面保持同一份权威 | BUG-1100, BUG-1106, BUG-1113, BUG-1119 | 4 |
| B2 | 宿主生命周期 fail-closed：启动、删除、恢复、归档的失败与并发不得留下分叉 | BUG-1099, BUG-1101, BUG-1104, BUG-1110 | 4 |
| B3 | DREAM 与记忆状态机：排队、supersede、请求新鲜度与「忘掉」语义 | BUG-1098, BUG-1102, BUG-1103, BUG-1107, BUG-1116 | 5 |
| B4 | 阅读器与客户端异步反馈：回执归属、子文件选择、双击单飞、局部错误通道 | BUG-1108, BUG-1114, BUG-1115, BUG-1117 | 4 |
| B5 | 客户端面板交互与搬家：逐项确认、面板守卫、顶栏提醒、noop 响应 | BUG-1105, BUG-1109, BUG-1118, BUG-1120 | 4 |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| B1 · 席位/名册一致性 | BUG-1100, BUG-1106, BUG-1113, BUG-1119 | 已完成 | 4 张卡已归档；边界 spec 25 passed；fresh-context 对抗复核补测后 PASS；`pnpm check` 全绿（1659 passed，verify 17/17）；详见各卡「修复关联」 |
| B2 · 宿主生命周期 fail-closed | BUG-1099, BUG-1101, BUG-1104, BUG-1110 | 已完成 | 4 张卡已归档；边界 spec 30 passed，sibling host specs 18 passed，host lane 403 passed；fresh-context 对抗复核补测后 PASS；`pnpm check` 全绿（1665 passed，verify 17/17）；详见各卡「修复关联」 |
| B3 · DREAM 与记忆状态机 | BUG-1098, BUG-1102, BUG-1103, BUG-1107, BUG-1116 | 已完成 | 5 张卡已归档；5 个 B3 spec 文件 71 passed，sibling client/host 复核通过；fresh-context 对抗复核补测后 PASS；`pnpm check` 全绿（1673 passed，verify 17/17）；详见各卡「修复关联」 |
| B4 · 阅读器与客户端异步反馈 | BUG-1108, BUG-1114, BUG-1115, BUG-1117 | 已完成 | 4 张卡已归档；ui-risk + verify-receipts 35 passed，client lane 247 passed；fresh-context 对抗复核补测后 PASS；`pnpm check` 全绿（1679 passed，verify 17/17）；详见各卡「修复关联」 |
| B5 · 客户端面板交互与搬家 | BUG-1105, BUG-1109, BUG-1118, BUG-1120 | 已完成 | 4 张卡已归档；client specs 96 passed，client lane 251 passed；fresh-context 对抗复核补测后 PASS；`pnpm check` 全绿（1683 passed，verify 17/17）；详见各卡「修复关联」 |
| B6 · 收口复验 | 全量 `pnpm check` / `pnpm verify`，活跃 bugs 清零与索引一致 | 已完成 | `pnpm check` 1683 passed、verify 17/17；`_backlog/bugs` 活跃清单归零；21 张卡均进 `_archive/fixed_bugs/`；索引一致 |

## 约束

- 不改 `vendor/dsh`；不放松断言、不加 sleep/retry；临时文件只落 `runtime/tmp/`，测试只落 `runtime/e2e/`。
- 每批共享修复先看单一 owner 能否一次消除同类机制；禁止只修单调用点而留兄弟入口。
- 卡内 `去向` 默认 `none`；只有出现持久权衡或被证伪的诱人绕行才写 note。

## 收口记录

- 21 张缺陷卡全部按 B1–B5 修复并归档：B1（BUG-1100/1106/1113/1119）、B2（BUG-1099/1101/1104/1110）、B3（BUG-1098/1102/1103/1107/1116）、B4（BUG-1108/1114/1115/1117）、B5（BUG-1105/1109/1118/1120）。
- 每批均先红后绿并留下 `## 修复关联`；5 批独立 fresh-context 对抗复核发现的问题已在同批补修（测试缺口、兄弟面与一处 dup/atlas/pin 刷新），复核结论 PASS。
- 收口验证：`pnpm check` 215 文件 1683 用例通过、verify 17/17；`pnpm cdp:journeys` 12/12 绿、`pnpm walk:dirty` green；`_dist` 已随源码重导；`vendor/dsh` 零改动。
- 去向：none（无持久决策需要新 note；缺陷 why 与回归留在各归档卡）。
