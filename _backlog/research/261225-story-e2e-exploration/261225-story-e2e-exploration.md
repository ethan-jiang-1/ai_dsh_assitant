---
topic: story-charter-e2e-exploration
intent: Story Charter 端到端探索 pilot 的设计、执行记录与下沉审计证据
---

# Story Charter 端到端探索 pilot

## 要回答的问题

1. 从合同 / 错误类别账本出发的 Story Charter，在隔离 e2e 世界里能不能找到 17 道门 + 八轮审计没抓到的产品缺陷？
2. 找到的缺陷最低能沉到哪一层？J1–J12 里哪些断言能下沉、哪些只能留在真浏览器？
3. 哪些做法值得固化成方法 / 规则（不新增门禁编号）？

## 基线数据（来自现有账本）

- 2026-12-25 Round-8：71 张卡，`source` = audit 36 / gate 24 / contract 11 / e2e 0 / runtime 0 / toolchain 0。
- 前七轮 343 张：`source: gate` 16 张全是门禁自身假绿，`source: e2e` 1 张（Agent 自建探针）。
- 错误类别 M1–M12：九类七轮全勤（M2 / M4 / M5 / M6 / M7 / M8 / M9 / M10 / M11）。
- 17 道门七轮产品缺陷发现率 0（见错误类别 note）。
- 四个 CDP 文件 4,531 行（`webui-frozen-journeys` 1,072、`frozen-journeys-core` 1,017、`webui-ux-walk` 1,512、`geometry-invariants` 930）。

## 方法（brief 的层 3，按本仓裁剪）

- 只读合同（`docs/contracts/*.md`）与错误类别账本写 Story Charter；不从实现源码反写预期。灰盒只决定先点哪，不决定对错。
- Charter 最小结构：前置状态、≥2 个互异跨步动作、前端可见预期、后端只读领域真态预期、≥1 个对抗变体、`derived_from_sut_code: false`。
- 在 `runtime/e2e/` 的隔离世界跑，不用用户 dev home。
- 撞见异常：先留证据（DOM / console / network / 磁盘 / 截图），再按 `report-bug` 建 `BUG-NNN` 卡（`source: e2e`）；修不修另说。
- 低频、不进阻塞 CI；先 pilot，不先造工具 / 门禁。
- 死线：两轮 pilot 没有新真 bug 或误报过半 → 停（记 rejected）。

## Story Charter（先写后跑）

> 以下 4 条在跑之前写定；来源是 `docs/contracts/*.md` 与错误类别账本，不是现行实现。`derived_from_sut_code: false`。

### SC-01 · 账本损坏后重新打开幕僚台（M4 fail-closed）

- **前置状态**：隔离 e2e home 有 2 个活跃事项（`matters.json` 合法），应用已进入主理人首屏。
- **动作**：① 模拟断电把 `cabinet/shared/matters.json` 写坏（截断 / 非法 JSON）；② 刷新页面，看左栏「手头的事」与主屏；③ 再尝试一次会写 matters 的操作（例如打开一个事项后归档）。
- **前端可见预期**：出现可读的损坏提示 / 错误态，不把损坏显示成「没有事项」。
- **后端只读真态**：`api/cabinet.state` 的 `matters` 不是静默空数组，或响应带错误；`matters.json` 的损坏字节不被空快照覆盖。
- **对抗变体**：`matters.json` 为 `null`、`[]`、合法 JSON 但 `matters` 字段不是数组。
- **依据**：data-model「matters.json 六档状态」+ M4「损坏账本/解析失败 fail-open 静默回落」历史类；`commitMatter` 已有拒绝覆盖的读码线索。

### SC-02 · 两个窗口改同一条记忆（M7 乐观锁）

- **前置状态**：`USER.md` 有一条可编辑记忆；同一 e2e home 开两个页面。
- **动作**：① 窗口 A 改这条并保存；② 窗口 B 仍持旧 revision 改同一条并保存。
- **可见预期**：B 收到冲突提示 / 可重载，不是静默覆盖。
- **领域真态**：最终 `USER.md` 不存在未提示的丢失更新。
- **对抗变体**：B 在 A 保存后立刻再保存；A 连续保存两次。
- **依据**：data-model「`revision` 乐观并发锁」+ M7。

### SC-03 · 空收件箱的 desk-inbox 例程「立即试跑」（M9 时序/副作用）

- **前置状态**：`routines.json` 里一条 `trigger: desk-inbox` 的例程；`desk/inbox/` 为空。
- **动作**：① 打开例行面板；② 点「立即试跑」；③ 再点一次。
- **可见预期**：提示「收件箱当前为空」，不启动专席。
- **领域真态**：不新增专席会话 / 运行记录；`lastTrigger` 是空收件箱的手动试跑。
- **对抗变体**：inbox 里放一个空文件后再试跑。
- **依据**：data-model「desk-inbox 类例程在 inbox/ 为空时不唤醒专席」。

### SC-04 · 归档带待拍板项的事项（M9 / M11）

- **前置状态**：dirty seed 的 active 事项 `mat-dirty-q4` 带 1 个 `pendingItem`；左栏「等你拍板」计数 1。
- **动作**：① 在事项卡点「办完归档」；② 展开「已归档」并重新打开该事项。
- **可见预期**：归档后「等你拍板」计数下降、不再出现在「手头的事」；恢复后计数回来。
- **领域真态**：`matters.json` status 与 `pendingItems` 一致，`api/cabinet.state` 的活跃事项不含它。
- **对抗变体**：归档后刷新页面；归档后立刻点另一个事项。
- **依据**：product P1 / data-model 状态机。

## 探索记录

### SC-01 · 账本损坏后重开（2026-12-25）

- 第 1 次（错误方法）：只 `page.reload()`，host 进程没重启，`matters` 仍 3 条 —— 读的是内存缓存，没测到损坏路径。作废。
- 第 2 次（正确）：停 host → 把 `shared/matters.json` 写坏 51 字节 → 重启 host → 新页面。
  - 损坏前：HTTP 200，matters 3，errorKeys []。
  - 损坏后：HTTP 200，matters 0，errorKeys []；DOM 无错误字样；左栏「手头的事」消失；文件未被覆盖。
  - 判定：静默空账 → **BUG-1088**（P1，source: e2e，M4，排查中）。
  - 报告：`runtime/tmp/scratch/story-pilot/out/sc01-report.json`；现场 `runtime/e2e/runs/story-sc01-20261225075903-fp59Nr`。
- 这条发现的最早可拦截层是 host 状态投影（`mattersError`）+ 客户端错误态；后续该补 host spec，而不是加 E2E。

### 跑现有 E2E 门禁时的附带发现（同一轮，非 Story Charter）

- BUG-1085（已修归档）：`pnpm e2e` J6 在 onboarding 退出期 inert 下菜单被关；默认 nice 12 次 9 次失败；修后 3/3 绿。
- BUG-1086（已修归档）：`pnpm walk:dirty` 冷启动点 composer 丢字；共享 `waitForAppInteractive()`；红 3/3 → 绿。
- BUG-1087（排查中）：walk:dirty 专席 1v1 后回主场失败 / session reference released。

### SC-02 / SC-03 / SC-04

尚未执行（下一轮）。

## 下沉审计

（待填）

## 结论

（待填）
