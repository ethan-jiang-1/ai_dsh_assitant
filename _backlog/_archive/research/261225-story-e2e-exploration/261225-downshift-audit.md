---
topic: story-e2e-downshift-audit
intent: J1–J12 断言→最低可测层审计表、下沉候选与首批样张
---

# J1–J12 断言 → 最低可测层 审计

问题：这些 E2E 断言里，有多少可以搬到更便宜、更快的层？
判据：**最低能看见该失败类的层**（`docs/testing.md` §五 五级台阶）。下沉后必须能用同一回归打红；不能打红的不算下沉。

## 总表

| 旅程 | 主要断言（摘要） | 失败类 | 最低可测层 | 更低层已有资产 | 只能留在真浏览器 |
|---|---|---|---|---|---|
| J1 | 打开事项 → matter view / session switch；`matters.json` non-archived | 路由 / 状态 | host + client | `tests/host/cabinet-routes-real-http.spec.ts`、`matter-*.spec.ts`、`tests/client/cabinet-ui-slots.spec.ts` | 点击链路、真实会话切换 |
| J2 | Reader 打开 + 来源行高亮 | markdown / citation | core + client | `tests/core/verify-reader.spec.ts`、reader client specs | 右栏真壳挂载、滚动高亮 |
| J3 | untrusted proposal → Memory Hub → NRiskConfirm → 落盘 | IFC / state | host + client | `ifc-taint-hardening.spec.ts`、`ui-risk-and-concurrency-invariants.spec.ts` | dock 点击到 panel 的 wiring |
| J4 | routine 开关 + 立即试跑 + finance replay turn | routine state | host | `matter-reconcile-and-routine-rmw.spec.ts`、`coordinator-failure-matrix.spec.ts` | 面板点击、回放 UI |
| J5 | close & archive → UI transition | state machine | host | `matter-reconcile-and-routine-rmw.spec.ts` | 过渡 / 文案 |
| J6 | deep + delegate → 选财务 → 回合后清回自动 | client state | client happy-dom | `cabinet-ui-slots.spec.ts`（delegate 选择） | 原生 Menu 打开、onboarding inert（BUG-1085） |
| J7 | 原生 timed ask_user_question chip 预高亮 / 原地确认 | native UI | host + scenario transcript | `scenario-transcript.spec.ts` | 原生芯片渲染 / 点击 |
| J8 | 快捷键 A/N/K；archive/reopen sync；专席 surface | client + host | `tests/client/action-board-and-native-ux.spec.ts` 等 | 真键盘事件、跨面同步 |
| J9 | citation scroll；`Page.reload()` hydration | persistence | core citation + scenario transcript | `verify-reader.spec.ts` | 真 reload、滚动 |
| J10 | Brand guard、Alt+Meta+A 保护、后台轮询 | client | `slot-runtime-integration.spec.ts`（BUG-398 polling） | 真键盘、后台轮询 |
| J11 | Memory Hub FTS5 搜索、skills 导出 | core knowledge | `knowledge-and-ifc.spec.ts` 等 | 面板挂载、下载 |
| J12 | `/dsh/` 前缀、3× WS drop、reconnect、double-click | browser-only | 无更低层 | 全部 |

## 结论（第一遍）

- 业务规则几乎都有更低层资产；J1–J12 的剩余价值集中在**真浏览器接线**：真实点击 / 键盘、原生 Menu / Modal、几何、`/dsh/` 反代、WS 断流重连、reload hydration、后台轮询。**不建议再把这些断言复制进 E2E。**
- 本轮没有找到「删掉一条 E2E 而仍保住同一失败类」的干净候选；因此第一批没有做删除式迁移（宁缺毋滥）。
- **首批样张**：`probes/cdp/app-ready.ts` 的 `waitForAppInteractive()` —— 把两处 E2E 冷启动的「固定 delay 赌运气」变成显式条件等待，并共享给 frozen journeys 与 walk（BUG-1085 / BUG-1086）。这是 E2E 资产自身的减脆；与 `docs/testing.md`「裸 sleep → 前置→后置显式等待」同向。
- **下一批候选（未做）**：J12 的 cold-boot RPC 预算目前只在 CDP 里；可加 host 级 boot 计数测试（先确认进程内 harness 能数 `/api/cabinet.state`）。

## 附：审计发现的质量缺口

- J12 的「concurrent double-click single-flight」段只 click 两次 quick 按钮就记绿，**没有断言**单飞（只有最终 0 409 / 0 failedRequests 的兜底）。标题声称的失败类并没有被观察到；这是 M12 类测试质量问题，记在此供后续修。
