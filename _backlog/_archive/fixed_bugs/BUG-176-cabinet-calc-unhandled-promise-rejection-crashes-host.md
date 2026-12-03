---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-176：`cabinet_calc` 沙箱内未处理的 Promise 拒绝冒泡到宿主进程，sealed 席位一行代码即可让整个 DSH 退出（可用性 DoS）

> 严重级别：P1（可用性/拒绝服务）｜发现：2026-12-03（BUG-137 修复时子进程实测）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm build` + `pnpm verify` 通过｜去向：none
> 可关闭：是

BUG-137 已把 `cabinet_calc` 的 `node:vm` 沙箱做到「拿不到宿主对象、污染不了宿主原型」。但沙箱里产生的 **未处理 Promise 拒绝** 仍然逃出 Realm，落到宿主进程的 `unhandledRejection`；DSH 的 `installFailLoud` 会因此 `exit(1)`。即 sealed 席位（或任何能调 `cabinet_calc` 的会话）用一行 code 就能打崩整个宿主。

## 现象与现场证据

2026-12-03 由 BUG-137 的修复代理在子进程内实测确认：

- `runOfflineCalc("Promise.reject(1); return 1")` 正常返回结果，但随后宿主进程收到 `unhandledRejection`；
- `(async () => { throw 1 })()` 同样在宿主进程触发未处理拒绝；
- 在 DSH 的 `installFailLoud` 生效的进程里，这等于一次 `process.exit(1)`。

这不是越权，也不是原型污染（那些已由 BUG-137 封死）：这是**可用性 DoS**。

## 根因（实测确认）

1. `packages/cabinet-core/src/ifc/calc.ts` 用 `vm.runInContext(..., { microtaskMode: 'afterEvaluate' })` 执行用户代码。`microtaskMode: 'afterEvaluate'` 在 `runInContext` 同步返回前排空微任务队列，V8 `HostPromiseRejectionTracker` 将未捕获的 Promise 拒绝记入宿主进程的待报队列；Node.js 随后在宿主事件循环 tick 检查点（即 `runOfflineCalc` 返回**之后**）触发 `process.emit('unhandledRejection')`。
2. 实跑子进程复现（`node --import tsx` 挂载 `process.on('unhandledRejection', () => process.exit(1))` 调用 `runOfflineCalc('Promise.reject(1); return 1', ...)`）：`runOfflineCalc` 先同步返回 `{ ok: true, result: 1, filesRead: [] }`，紧接着下一 tick 打印 `FATAL unhandledRejection: 1` 并 `exit(1)`。
3. 由于 DSH `installFailLoud` 已预先在宿主 `process` 注册了 `'unhandledRejection'` 监听，方案 A（在 `runOfflineCalc` 内再 `process.on`）不仅因异步触发窗口错位而赶不上拦截，也无法阻止已注册在前的 `installFailLoud` 监听执行 `exit(1)`；方案 C（编译前关键词过滤）无法封死原生微任务/异步路径且违背 BUG-137 不做 lexical 保证原则。只有**独立 `worker_threads` 隔离**（方案 B）能把 VM 事件循环与 `unhandledRejection` 检查点物理隔绝在可销毁 Worker 线程内，同时保留 `runOfflineCalc` 原有同步签名与 `CALC_BOOTSTRAP` Realm 加固。

## 复现

1. 任选一个 `session-*` 会话，调用 `cabinet_calc`，`code` 为 `Promise.reject(1); return 1`。
2. 观察宿主进程日志：出现 `UnhandledPromiseRejection`，进程在 `installFailLoud` 下退出。

## 修复方案（选定：方案 B —— 一次性 `worker_threads` 隔离 + 同步 `Atomics` 桥）

- **选定方案 B**：保持 `runOfflineCalc(code, allowedReadRoots, cwd, options): OfflineCalcResult` 公开同步签名、`cabinet_calc` 工具 schema 与 `BUG-137` Realm 加固不变量完全不变，将每次 `vm.createContext` / `CALC_BOOTSTRAP` / `compileFunction` / `runInContext` 移入一次性 `node:worker_threads` `Worker`（`eval: true` 自闭 JS 串，兼容源码、`tsx`、Vitest 与 `tsdown` 打包产物）：
  1. **宿主只留文件读桥**：`readText` 与路径围栏（`resolveCanonicalSync` / `isInsideDir` / `.credentials` & `~/.ssh` 硬拒 / `filesRead`）留在宿主侧，通过双槽 `SharedArrayBuffer`（`Atomics.wait`/`notify`）+ `MessageChannel`（`receiveMessageOnPort`）以纯字符串 JSON 信封同步桥接；
  2. **Worker 内吸收与降级未处理拒绝**：Worker 顶层监听自身线程的 `process.on('unhandledRejection')` 与 `uncaughtException`（用无 getter 安全提取器 `safeDescribeReason` 读取原因，防 `{ get message() { while(true){} } }` 越过 VM 超时），并在 `vm.Script.runInContext` 结束后经 `setImmediate` 排空一次 Worker 自己的 `unhandledRejection` 检查点：若出现未处理拒绝，降级为 `{ ok: false, error: 'unhandled promise rejection: ...' }`；
  3. **超时与清理**：Worker 内 `vm` 保持 `{ timeout: timeoutMs }`；宿主 `Atomics.wait` 加外层超时兜底（`timeoutMs + WORKER_OVERHEAD_MS`），无论成功、异常或超时均立即 `worker.terminate()` + `port.close()` + `unref()`，且宿主监听 `worker.on('error')` 防意外崩溃传播。
- **方案 A（未选）**：Node `EventEmitter` 会按注册顺序调用所有监听，后装的 `process.on('unhandledRejection')` 无法阻止已先安装的 DSH `installFailLoud` 执行 `exit(1)`，且异步 tick 触发窗口与同步返回签名冲突。
- **方案 C（未选）**：lexical 禁用 `Promise`/`async`/`await` 非硬保证，且会误伤合法局部 Promise 链。

## 修好定义

1. `runOfflineCalc("Promise.reject(1); return 1", ...)`、`(async () => { throw 1 })()`、`return (async () => { throw new Error('boom') })()`、`Promise.resolve().then(() => Promise.reject('late'))` 均返回 `{ ok: false, error }`（错误含拒绝原因/提示），**绝不**向宿主 `process` 触发 `unhandledRejection` 或 `uncaughtException`。
2. 在挂载了严厉 `process.on('unhandledRejection', () => process.exit(1))` 的独立子进程中执行上述全部 payload，子进程等待事件循环排空后仍以退出码 `0` 存活。
3. 恶意拒绝原因（如 `Promise.reject({ get message() { while (true) {} } })`）不会挂死宿主，仍在超时边界内安全返回 `ok: false`。
4. 互补正例与现有行为不变：已处理的拒绝 `Promise.reject('x').catch(() => {}); return 42` 仍返回 `{ ok: true, result: 42 }`；`readText` / `readCsv` 与 `filesRead` 记录、越界路径与凭据拒绝、`BUG-137` 逃逸/原型污染/动态 `import()`/`while (true) {}` 超时、以及 `BUG-165` RFC 4180 CSV 用例全部保持绿。
5. 公开签名 `runOfflineCalc(code, allowedReadRoots, cwd, options): OfflineCalcResult` 与 `cabinet_calc` 工具 schema 零改动，`packages/dsh-smart-assistant` 构建产物 `lib/` 打包后独立通过。

## 验收证据

- **代码改动**：[calc.ts](../../../packages/cabinet-core/src/ifc/calc.ts) 将 `node:vm` Realm 执行移入每次调用一次性创建并在结束/超时即终止的 `node:worker_threads` `Worker`（`eval: true` + `execArgv: []`，兼容 `tsx`、Vitest 与 `tsdown` 打包产物）：
  - 宿主侧保留 `readText` 与全部路径/凭据围栏检查（`resolveCanonicalSync`、`isInsideDir`、`filesRead`），经双槽 `SharedArrayBuffer`（`Atomics.wait`/`notify`）+ `MessageChannel`（`receiveMessageOnPort`）以纯字符串 JSON 信封同步桥接；
  - Worker 顶层注册 Worker 局部 `process.on('unhandledRejection')` 与 `uncaughtException`，经无 getter 的 `safeDescribeReason` 提取原因，并在 `vm.Script.runInContext` 后以 `setImmediate` 排空一次 Worker 自己的 `unhandledRejection` 检查点，将未处理拒绝降级为 `{ ok: false, error: 'unhandled promise rejection: ...' }`；
  - 保留 `BUG-137` 全部 Realm 加固（`CALC_BOOTSTRAP`、动态 `import()` 拒止、`codeGeneration: { strings: false, wasm: false }`、`microtaskMode: 'afterEvaluate'`、内建原型冻结与去 `.constructor`）与 `BUG-165` RFC 4180 CSV 解析；`finally` 统一关闭双端口并 `worker.terminate()` + `unref()`。
- **测试改动**：
  - [bug-176-calc-unhandled-rejection.spec.ts](../../../tests/core/bug-176-calc-unhandled-rejection.spec.ts)（`spec` 车道）：覆盖直接拒绝、`async` 抛错、返回被拒 Promise、`Promise.resolve().then(...)` 链式拒绝、无限循环 getter 拒绝原因、`readText` 后拒绝（同时验证 `filesRead` 记录）、以及互补正例（已 `.catch` 的拒绝、微任务延迟 `.catch`、`readCsv` 算术）；
  - [bug-176-calc-unhandled-rejection.e2e.ts](../../../tests/core/bug-176-calc-unhandled-rejection.e2e.ts)（`e2e` 车道）：在挂载严厉 `process.on('unhandledRejection', () => process.exit(1))` 守卫的子进程内执行全部拒绝 payload，等待事件循环排空后验证退出码 `0` 与全部结果 `ok: false`。
- **关键坑点记录（红→绿）**：首版未传 `execArgv: []` 时，在 `node --import tsx` 子进程中 Worker 会继承 `--import tsx` 导致 `Atomics.wait` 死等 15s 超时；补上 `execArgv: []` 后子进程全量 5 条 payload 约 0.45s–0.56s 通过。
- **验证命令与结果**：
  - `node checks/test/run.mjs --lane spec tests/core/bug-176-calc-unhandled-rejection.spec.ts tests/core/ifc-and-calc.spec.ts tests/core/bug-165-calc-csv-rfc4180.spec.ts tests/composition/ tests/host/real-loop-replay-and-chaos.spec.ts tests/host/scenario-transcript.spec.ts` → 全绿；
  - `pnpm typecheck` 仅在并发分支未跟踪文件 `tests/host/route-invariants-matrix.spec.ts` / `tests/host/security-tool-matrix.spec.ts` 报 4 处类型错；`pnpm --filter cabinet-core run typecheck && pnpm --filter dsh-smart-assistant run typecheck && pnpm exec tsc -p tsconfig.scripts.json && pnpm build` → exit 0；
  - `pnpm test:e2e && pnpm test:checks && pnpm verify` → 全绿。
