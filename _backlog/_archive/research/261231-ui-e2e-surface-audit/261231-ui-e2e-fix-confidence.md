---
topic: UI 巡检发现的修复信心评估
intent: 在不改源码的前提下，用二轮实验判定三条已确认发现是否具备高信心修复条件，并给出最小修法与回归测试
---

# UI 巡检发现：修复信心评估（二轮实验）

> 日期：2026-12-31 ｜ 基线：`1930786e`
> 范围：只改 `_backlog`；实验脚本与日志在 [experiments/](experiments/)
> 结论：**F1、F2、F3 三条现在都有高信心修**。F3 在本轮用调用栈 + 对照实验把根因从“时序猜测”收敛到了 `maybeFocusPrimaryOnDay0` 的重试守卫。候选 L1–L9 不在这份信心承诺里——其中多数是产品取舍或尚未复现的线索。

## 1. 一张表

| 发现 | 根因是否定死 | 最小修复面 | 信心 | 还需产品拍板？ |
|---|---|---|---|---|
| F1 记忆加载中误报空态 | 是：`fileReady[key] === undefined` 直接落空态分支 | `MemoryRememberedView` 的 card 分支 + `showUserCard` 条件；一处等待态文案 | 高 | 否（文案可定） |
| F2 席位表单取消后校验横幅残留 | 是：`openDraft(undefined)` 不清 `notice`；重开还会污染新表单 | `cabinet-panel.tsx` 的 `openDraft` 边界清 form-scoped notice | 高 | 否 |
| F3 空白专席刷新回主理人 | 是：`maybeFocusPrimaryOnDay0` 的 450ms 重试 `shouldOpen()` 不再检查 known session | 重试守卫与初始守卫共用 `known` 判断；补 reload 回归 | 高（附一条未定细节） | 否（刷新保持专席） |
| T1–T3 测试假红/盲区 | 是 | walk 等待 + reload 断言 | 高 | 否 |
| L1/L4/L6/L7/L8 | 否/取决于取舍 | — | 不承诺 | 是 |
| L9 偶发看板错误横幅 | 未复现 | — | 无 | 先复现 |

## 2. F1：高信心

**已有实验**：在页内把 `api/cabinet.file` 响应延后 2.5s，打开「记忆」350ms 时页面写“还没有记住的个人偏好…”，2.6s 后同一面板出现 3 条；期间无 loading/aria-busy。见 `experiments/` 上轮产物与主报告 [04-memory-loading-350ms.png](assets/04-memory-loading-350ms.png)。

**根因**：`memory-remembered-view.tsx` 的 `renderMemoryCard` 只有 `cardFailed (false)` / `items.length === 0` 两路；`fileReady[key] === undefined`（尚未加载）被当成空。`showUserCard` 也会因另一文件为空而被带出来。`filesReq.loading` 在 `memory-hub-panel.tsx` 建了但没消费。

**最小修法（不碰 core/host）**：
1. 在 `MemoryRememberedView` 的 `renderMemoryCard` 中，把 `fileReady[key] === undefined` 单独判为 loading（例如 `正在读取记忆…`），**放在 `cardFailed` 与 `items.length === 0` 之前**；
2. `showUserCard` 补上 `|| fileReady['USER.md'] === undefined`，避免共享记忆先加载完时用户卡根本不出现；
3. 现有 `edit source`/quick add 已经由 `isReady` 禁用，不改写权限。
刷新已有内容时不要求清空；保持旧内容 + 不显示假空态即可。

**需要补的测试**：`tests/client/memory-hub-redesign.spec.ts` 加一个 deferred `api/cabinet.file` 用例，断言首次渲染是 loading 而非空态、resolve 后出现条目；浏览器 walk 的 `v55-memory-meta-hidden-by-default` 要等文件 ready 并增加 loading 断言。

**残余**：只影响文案与展示，不影响数据；无产品拍板点。

## 3. F2：高信心

**已有实验**：`experiments/f2-reopen-1.log`：
- 校验失败后 `beforeCancel = 授权目录须为绝对路径或 ~/ 开头。`
- 取消后 `afterCancel` 仍是同一句；
- 重新点「新增专席」后，`afterReopen.notice` 仍是旧句，且新表单的目录输入已经 `aria-invalid=true`（旧 `banner.field === 'dir'` 污染了新表单）。

**根因**：`openDraft(next)` 在 `next == null` 时只 `setDraft(undefined)`；`notice` 还在，`banner` 仍从 `notice` 取。这个 `notice` 是 panel 级 state，不属于具体 form 实例。

**最小修法**：`openDraft` 入口清 form-scoped `notice`（`setNotice(undefined)`），或者把 notice 按 draft key 绑定；优先做前者。注意不要顺手 `clearErr()`——那会同时 `store.setError(undefined)`，可能抹掉另一个数据加载错误；本表单校验走的是 `setNotice`。

**需要补的测试**：在 `tests/client/cabinet-ui-slots.spec.ts` 现有席位表单用例后补：无效目录保存 → 取消 → 无 `dsha-cab-notice` → 重新打开 → 无旧 notice、目录 `aria-invalid` 不为 true；另保留“成功保存显示成功提示”的回归。

**残余**：无产品拍板；注意别把与表单无关的 `store.error` 一起清掉。

## 4. F3：根因定死，高信心

### 4.1 这轮实验怎么把根因钉死的

1. **session id 轨迹**（`experiments/f3-session-1.log`）：刷新后 `dsh.sessions.current` 先由 DSH 恢复为专席 `5f85…`（约 300ms），约 350ms 后变成主理人 `e0ca…`；surface 同步经历 `lobby → specialist → lobby`。
2. **调用栈**（`experiments/f3-owner-3.log`，已把 `Error.stackTraceLimit` 提到 80）：第二次 `setItem` 的栈是 `Proxy.openSession → Proxy.replaceMain`，最深的业务帧来自 `dsh-smart-assistant/client.js`，抓到的服务端 bundle 行是：
   ```
   if (shouldOpen()) ctx.uiWorkspace?.openSession(sid);
   ```
   即 `maybeFocusPrimaryOnDay0` 的 450ms **重试路径**，不是 DSH 原生 `restoreSelection`。
3. **对照实验**（`experiments/f3-nonblank-1.log`）：给同一个机要秘书专席发一条消息使 `blank=false`，刷新后 surface 停在 `specialist`、没有切回主理人、console 无错。反向说明触发条件是“专席仍 blank”。
4. **代码路径**：初始守卫有 `known`（座位/事项/分话题）检查；450ms 重试的 `shouldOpen()` 只有 `cur == null || sessions.byId[cur]?.blank === true`，丢掉了 `known`。空白专席刚好满足 `blank === true`。

### 4.2 最小修法与边界

- 把初始守卫和重试守卫共用同一个 `isKnownSession(st, sid)`（座位 currentSessionId / matter sessionId / primaryTopicSessionIds）；重试时 `cur` 若是 known 就不再 `openSession(primary)`。
- 保留 BUG-397 的对照：**未绑定**空白会话（`sess-unbound-blank`）仍要回主理人；**已绑定**空白专席不回。现有测试已覆盖“mounted known/unknown”分支，但没有覆盖“初次 mounted 为空、首次 openSession 抛错、450ms 内 DSH 挂上了 known blank”的组合。
- 需要补的测试（建议在 `tests/client/cabinet-ui-slots.spec.ts` 的 BUG-397 附近）：
  - 初始 `mounted` 为空、第一次 `openSession` 抛错；定时器到点前把 `mounted` 改成已绑定空白专席且 `byId[that].blank=true`；推进 450ms 后 `opened` 仍为空；
  - 同一路径若是 `sess-unbound-blank`，推进后仍应打开主理人；
  - 浏览器旅程：`直接对话` → 空白专席 → `Page.reload()` 后 `dshaSurface === 'specialist'`（J9 当前只断言 ∈ lobby/matter/specialist，抓不到这个回归）。
- **不要**为了这个修 `vendor/dsh`；问题在我们自己的 day0 重试守卫。修完后上述 `Sidebar Session opening failed` 的 console error 也应随切换消失（非空白对照实验已无该错）。

### 4.3 仍未知的一点（不阻塞）

- 首次 `openSession(primary)` 为什么抛错进入 450ms 重试，目前只看到“抛了”没抓到异常文本；它被 try/catch 吞掉。已知的是**真正把会话切走的是重试路径**，所以修复边界不依赖这个异常文本。若要追求 100% 根因，可以下轮用 CDP pause-on-caught-exception 抓；不影响现在对 F3 的修复信心。

## 5. 还不会现在承诺修的候选

- **L4/L6/L7**：先要产品确认“复制本机链接 / 新建主按钮跳对话 / 关闭草稿不提醒”是否是预期；没有预期就无法定义修好。
- **L1/L8**：toast 的跨页/延迟语义可以改，但先要确认是全局 toast 的既定行为还是缺陷；不是 F1–F3 的阻塞项。
- **L9**：只出现一次、未复现且 console/network 无错；无信心修，先补复现手段（记录 `store.error` 来源）再说。
- **T1–T3**：有信心修，属于测试/探针面，按仓库规则需要单独改 `probes/` 与测试文件；当前只留在 backlog，不动。

## 6. 结论

如果现在获准修，我会按 **F1 → F2 → F3** 的顺序做三小刀，每刀先补失败测试再改：
- 没有需要再做的产品实验来支撑 F1/F2；
- F3 的根因已由调用栈与对照实验确认，唯一未定的是被吞掉的首次异常文本，不阻塞修；
- 修完必须重跑干净态/脏态 walk、12 条冻结旅程与 `pnpm verify`，并在 J9 补空白专席 reload 的精确 surface 断言。
