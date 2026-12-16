---
status: 待修
severity: P2
opened: 2026-12-16
---

# BUG-668：正常切换会话流中间歇命中 `Sidebar Session opening failed: Session reference … is released`（vendor 右栏 teardown 竞态被 console.error 大声记出）

> 严重级别：P2（复查降级：功能无损——会话照常打开，仅 DevTools console 噪音；但 12 条冻结旅程的健康包络是 consoleProblems=0，真实用户快速切换会话时可复现该噪音）｜发现：2026-12-16（活体 CDP 探针 console 捕获 + vendor 读码定位）｜状态：待修（挂起：发射点在 vendor `ui-sidebar-right/session-view.ts:34`，`vendor/dsh` 只读铁律禁止就地修复；本仓侧无可靠绕行——时序避让无法区分「预期 release」与「真实打开失败」，掩盖后者会吞掉真故障信号。2026-12-16 收口评估，见 `_backlog/issues/261216-fix-030-exploration-p1-bugs.md`）

## 现象与现场证据

- 捕获现场（`runtime/tmp/scratch/explore-030/probe-newchat.ts` 的一次运行，`out/report-newchat.json` → `diagnostics.consoleProblems`）：
  ```
  console.error: Sidebar Session opening failed: Error: Session reference
  "session-96b61488-de0b-4c9c-a9a9-7470e0566586" is released
      at ClientSessionReference.release (http://127.0.0.1:59797/plugins/??@deepseek-ai/dsh-client-ui-user-questions/client.js,@dsh-dev/tab-diag/client.js,...)
  ```
- 触发序列（同一次探针内的已执行操作）：打开 dev 实例（停在旧会话）→ 点 Hero「Start anything right here」→ 在 composer 输入 `/`（斜杠命令菜单）→ 清空 → 点 Hero 再次点击 → 发送消息。错误出现在该序列途中；后续发送仍成功（`completed@3s`），即**错误未阻断当次流程，但说明 sidebar 开会话路径拿到了已 release 的引用**。
- 复现现状：专项复现探针（`probe-sessionref.ts`：连续切换 4 个侧栏会话 + Hero 点击）**未再现**（0 console error，`out/report-sessionref.json`）——错误是间歇性/时序性的。
- 对照：12 条冻结旅程（`pnpm cdp:journeys`，含会话切换与 WS 断连恢复）全程 `consoleProblems=0`，说明常规路径健康，问题在特定时序组合。
- 0.3.0 相关性（读码定位，假设级）：vendor 0.3.0 引入 `ClientSessionReference` 显式 `release()` 生命周期（错误栈即其 `release` 检查）；上游迁移指南有 `session-origin-rewind` / session store 拆包等会话生命周期变化（迁移手册 `00-index.md` 存储单向性节）。**根因待定位：释放后复用的引用持有点未知**（可能在侧栏打开路径、day-0 焦点逻辑（`src/client/panels/cabinet-panel.tsx` `maybeFocusPrimaryOnDay0`）或 composer 焦点恢复链）。

## 根因（读码确认 / 假设）

- 已定位发射点（第一手读码）：`vendor/dsh/packages/client/ui-sidebar-right/src/client/session-view.ts:34` —— `void this.reference.ready.catch((error) => { console.error('Sidebar Session opening failed:', error) })`。右栏会话视图挂载后等待 `ClientSessionReference.ready`；视图 unmount（快速切换会话/换挂载会话）导致引用被 `release()`，pending 的 ready 随后以 released 拒绝 → vendor 把这个**预期内的 teardown 竞态**当成错误大声记出。
- 本仓侧无法修 vendor 的 console 噪音（vendor 只读铁律）；可评估的绕行是本仓右栏打开时序避让（如 `openRightTabForSession` 的 mounted 订阅窗口），或接受噪音。
- 假设 1（已基本坐实）：预期 teardown 竞态被误报，非功能缺陷。
- 假设 2（未排除）：`ready` 也可能以真实打开失败（session store 错误）拒绝——若发生则该 console.error 是重要信号，不应消除。两类拒绝当前无法从日志区分。

## 复现

1. （已知可触发一次的序列，成功率未知）打开 dev 实例 → 停留在有历史的会话 → 点侧栏 Hero「Start anything right here」→ 在 composer 键入 `/` 呼出命令菜单 → 收起 → 再点 Hero。
2. DevTools Console（或 `@dsh-dev/tab-diag` 捕获）观察 `Sidebar Session opening failed: … is released`。
3. 稳定复现步骤待补（本卡第一任务）：建议以 CDP hook `console.error` 后批量随机化「切换会话 × Hero × slash 菜单」时序做穷举。

## 修复方案（候选，未选定）

- 方案 A：定位释放后复用的持有点，改为按需重新解析引用（代价：需先稳定复现并读 `dsh-api-session-controller` client 引用生命周期；若持有点在本仓 client（`src/client/**`）则本仓可修，若在 vendor 交互时序则只能本仓绕行）。
- 方案 B：在本仓侧栏会话打开入口对 released 引用做防御性重建 + 重试一次（代价：掩盖 upstream 时序问题，属绕行；需记录负知识）。
- 方案 C：先只加观测（tab-diag 环增补捕获点）收集频率与现场，不急修（代价：用户侧仍可能见错）。

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
