---
status: 排查中
severity: P1
opened: 2026-12-03
---

# BUG-176：`cabinet_calc` 沙箱内未处理的 Promise 拒绝冒泡到宿主进程，sealed 席位一行代码即可让整个 DSH 退出（可用性 DoS）

> 严重级别：P1（可用性/拒绝服务）｜发现：2026-12-03（BUG-137 修复时子进程实测）｜状态：排查中

BUG-137 已把 `cabinet_calc` 的 `node:vm` 沙箱做到「拿不到宿主对象、污染不了宿主原型」。但沙箱里产生的 **未处理 Promise 拒绝** 仍然逃出 Realm，落到宿主进程的 `unhandledRejection`；DSH 的 `installFailLoud` 会因此 `exit(1)`。即 sealed 席位（或任何能调 `cabinet_calc` 的会话）用一行 code 就能打崩整个宿主。

## 现象与现场证据

2026-12-03 由 BUG-137 的修复代理在子进程内实测确认：

- `runOfflineCalc("Promise.reject(1); return 1")` 正常返回结果，但随后宿主进程收到 `unhandledRejection`；
- `(async () => { throw 1 })()` 同样在宿主进程触发未处理拒绝；
- 在 DSH 的 `installFailLoud` 生效的进程里，这等于一次 `process.exit(1)`。

这不是越权，也不是原型污染（那些已由 BUG-137 封死）：这是**可用性 DoS**。

## 根因（读仓确认）

1. `packages/cabinet-core/src/ifc/calc.ts` 用 `vm.runInContext(..., { microtaskMode: 'afterEvaluate' })` 执行用户代码。`microtaskMode: 'afterEvaluate'` 只会排空 **当前 script 执行结束时** 的微任务队列；后续由 Promise 回调新排的拒绝（例如 `Promise.reject(1)` 的拒绝在队列里无人 `.catch`）仍由宿主事件循环处理。
2. `node:vm` 的 Realm 不提供独立的事件循环，因此「Realm 内未处理拒绝」没有天然的隔离点；宿主也没有为 `cabinet_calc` 安装 `process.on('unhandledRejection')` 的降级拦截。
3. 结论：靠 lexical 过滤（删除 `Promise` 全局等）得不到硬保证——用户仍可 `(async()=>{})()`、`queueMicrotask`、`await` 语法产生拒绝；真正的边界是进程/worker 隔离或宿主级拒绝拦截。

## 复现

1. 任选一个 `session-*` 会话，调用 `cabinet_calc`，`code` 为 `Promise.reject(1); return 1`。
2. 观察宿主进程日志：出现 `UnhandledPromiseRejection`，进程在 `installFailLoud` 下退出。

## 修复方案（候选，未选定）

- **方案 A（宿主级拒绝拦截 + 标记来源）**：在 `installOfflineCalc` 的调用边界内临时安装 `process.on('unhandledRejection')` 处理器，把来源标记为 `cabinet_calc` 的拒绝降级为一次拒绝结果并在抽干后移除监听。代价：Node 进程级钩子是全局的，需保证与其他插件的处理器共存、且不吞掉非本工具的拒绝。
- **方案 B（worker / 子进程隔离）**：把 `cabinet_calc` 放进一次性 `worker_threads`（或子进程）里执行，超时/异常/拒绝都终止 worker，宿主只收结果。代价：每次计算有启动开销，需处理序列化与超时；这是 BUG-137 方案 B 的范围，最彻底。
- **方案 C（权宜缓解）**：编译前拒绝 `Promise`、`async`/`await`、`queueMicrotask` 等标记，并在结果返回前主动 `await` 一个空微任务队列。代价：只能降低概率，不是硬保证；与 BUG-137 的「不做 lexical 保证」原则冲突。
