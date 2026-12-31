---
status: 已结
opened: 2027-01-01
---

# 推敲：幕僚角色三席点击的一致预期——点席进该席 1v1，例行记录不算 1v1

> 立卡：2027-01-01 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — `pnpm check` 1950/1950 + `verify` 17/17、三席 CDP E2E 一致、routine 隔离/就绪竞态回归全绿

**问题与期望结果：** 用户截图指出左栏「幕僚角色」三席点击后出现的内容不一样：机要秘书 / 调研与情报官
落到空白专席引导页，财务与数据官直接落进 2026-12-01 的「[Routine: 桌台表格离线核验]」长对话。
同一类入口出现两种页面，预期不成立。期望：点任一幕僚角色 = 打开该席的 1v1 对话；没有和该席真正
聊过时三席都显示同一套空白专席引导；后台例行执行记录不再占用 1v1 会话。另：页面刚加载、session
list 未就绪时点角色行会弹「原会话已归档或不存在」且不跳转（BUG-1123），应一并消除。

**当前情况：** `openRoleDirect → openSeatDirectAndClose` 三席同一处理器，都是打开
`seat.currentSessionId`；差异来自该会话的 `blank`。机要 / 调研的 1v1 无 user/assistant 消息
（blank=true）；财务的 1v1 在 2026-12-01 00:35 被已启用的 desk-inbox 例行
`inbox-finance-check` 写入了一整轮（`turn/start` 把 DSH `sessionListMetadata.blank` 翻成 false）。
`runRoutineNow` 与 schedule sync 都用 `ensureSeatSession` → 例行直接写进席位 1v1 根会话。
（详细取证：`_backlog/_archive/research/261228-role-click-feedback-divergence/`）

**未决问题：** 无。用户已定调：行为要有预期、合理、一致。

**下一步：** 把例行执行记录从席位 1v1 会话里分出去（独立「例行」会话）→ 复位现有 finance
routine-only 1v1 → 修 BUG-1123 的 session-list 就绪竞态 → 测试/文档/验证 → 归档。

## 已知与未决

- 已读 `docs/contracts/product.md`（「幕僚角色」扁平两行 + 事项快捷跳转菜单；「我的幕僚」保留懒启
  1v1 直连）、`_backlog/_archive/research/261228-role-click-feedback-divergence/`、`state-route.ts`
  的 `seatBlankById`、`routine-coordinator.ts`、DSH `list-metadata.ts`（blank 由 `turn/start` 翻转）。
- 不改 `vendor/dsh`：blank→hero 的整屏切换是上游硬律（U1/U2），不能伪造 turn/start 或垃圾消息。
- 行副标题取「参与的第一件在办事项」，点行却是 1v1；这一认知差也要靠文案或行为说明收口。

## 方案与取舍

- **A（选）**：例行执行记录迁出 1v1。为每席建独立「例行」会话（标题 `例行 · <席位名>`），
  `runRoutineNow` 与 schedule sync 都改用该会话；`<cabinetHome>/shared/routine-sessions.json`
  记 seatId → sessionId。`seat.currentSessionId` 的 1v1 只留给用户对话 → 三席 blank 状态一致。
- **B**：只改文案（行副标题写明「1v1 对话」/「未开启」），不改行为。治标，财务点进去仍是一段
  不请自来的例行长文，否决。
- **C**：把角色行点击改成打开副标题里的在办事项。与「1v1 直连」既有语义冲突，且三席不再
  「点幕僚 = 找这个幕僚」，否决。
- 旧数据：已有 routine-only 的 1v1 一次性复位（archive 旧 1v1 → 新空白 1v1）；不删，可回看。
- 提前点击：session list 未就绪时角色行 disabled（BUG-1123，已先落一条 client 守卫）。

## 验收标准

1. 点任一「幕僚角色」行都打开该席 `currentSessionId` 的 1v1；三席走同一入口、同一套页面规则。
2. 没有人类 1v1 的席位（即使被例行写过）显示与空白专席相同的引导页（已参与 N 件在办 + 事项直达 + 开场卡）。
3. 例行执行（desk-inbox / manual / schedule）不再写进 `seat.currentSessionId` 的 1v1；改走独立「例行」会话。
4. 已有 routine-only 1v1 的旧数据被复位（finance），复位后可回看旧记录。
5. session list 未就绪时角色行不可点，不再出现「原会话已归档或不存在」误报（BUG-1123）。
6. 回归测试 + `pnpm check` / `pnpm verify` 绿；文档同步；相关卡归档。

## 切片台账

| 切片 | 状态 | 证据 |
|---|---|---|
| S1 立卡 + 三席 E2E 取证 + 根因 | 完成 | CDP 实点三席；session/list blank=true/true/false；财务 1v1 日志的例行 turn；`261228` 调研 |
| S2 例行执行与 1v1 会话隔离 | 完成 | `routine-sessions.ts` sidecar；`ensureRoutineSession`（seat-lifecycle）；`runRoutineNow` 与 schedule sync 改走例行会话；state-route 把例行会话排除出分话题；新增 `routine-coordinator.spec.ts`「dedicated routine session…」 |
| S3 旧数据（finance routine-only 1v1）复位 | 完成 | `/api/cabinet.seat rotate finance`：旧 `session-85015704…` → 新 `session-d54a1508…`；`seatBlankById.finance` 由 false → true；旧会话归档可回看 |
| S4 BUG-1123 提前点击竞态修复 + 回归测试 | 完成 | action-board `sessionSummaryReady`（需 `sessionsById[directSid]` 才可点）+ `action-board-and-native-ux.spec.ts` 新用例 34/34；CDP 立即看 disabled=true、就绪后可点；BUG-1123 已修并归档 |
| S5 文档 + 全量验证 + 收口归档 | 完成 | product.md / data-model.md / atlas 更新；`pnpm check` 235 文件 1950/1950 + verify 17/17；issue 与 BUG-1123 归档 |

## 最终情况

- 三席点击一致：CDP 实测 secretary / research / finance 都打开各自 1v1 并显示同一套空白专席
  引导（已参与 1 / 3 / 7 件在办 + 事项直达 + 开场卡）。
- 例行执行走独立「例行」会话（`shared/routine-sessions.json` 映射）；runRoutineNow 与 schedule
  sync 都不再写 `seat.currentSessionId`；state-route 不把例行会话当分话题。
- finance 旧 1v1（含 2026-12-01 例行记录）已 rotate 归档，新 1v1 为空白。
- BUG-1123：session list 未就绪时角色行 disabled；就绪后正常，无 unknown-session toast。
- 验证：`pnpm check` 235 文件 1950/1950 + verify 17/17；E2E 复验三席 + readiness。
- 顺带修复 0.5.1 版本 bump 的 prompt_sha 副作用：patch 文件头版本注释恢复原文本（pin 不刷）。

## 下一步

已收口。
