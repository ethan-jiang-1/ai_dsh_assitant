---
status: 已修
severity: P0
opened: 2026-12-02
---

# BUG-137：`cabinet_calc` 的 `node:vm` 沙箱可经宿主函数 `constructor` 逃逸获取完整 `process`/`fetch`/`fs` 权限并污染宿主 `Object.prototype`

> 严重级别：P0（内密断网沙箱彻底击穿，任意代码执行与越权外发）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) §一.3 将 `cabinet-sealed` 档定位为**物理断网、无通用 Shell** 的内密核算席位，仅通过 `cabinet_calc` 提供离线确定性算术与受白名单约束的只读数据读取。实测证明任意 `cabinet-sealed` 席位只需一行 `readText.constructor("return process")()` 即可逃出 `node:vm` 沙箱，拿到宿主 `process`、`fetch` 与 `node:fs`，直接绕过 `allowedReadRoots`、`~/.ssh`/`.credentials` 硬拒与断网隔离，并可永久污染宿主 Node.js 进程 `Object.prototype`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-calc.ts` 调用真实 `runOfflineCalc`（修前实现，[calc.ts](../../packages/cabinet-core/src/ifc/calc.ts)）实测输出：

1. **获取宿主 `process` 与公网 `fetch`**：
   - 执行 `const HostFn = readText.constructor; const p = HostFn("return process")(); return { pid: p.pid, node: p.version, hasFetch: typeof HostFn("return fetch")() };`
   - 实际输出：`{ ok: true, result: { pid: 47615, node: 'v22.23.1', hasFetch: 'function' }, filesRead: [] }`。
2. **绕过 `allowedReadRoots` 与凭据守卫零审计读任意文件**：
   - 执行 `const HostFn = round.constructor; const fs = HostFn("return process.getBuiltinModule('node:fs')")(); return fs.readFileSync('<secret-outside-root>/sentinel.txt', 'utf8');`
   - 实际输出：`{ ok: true, result: 'OUTSIDE_ROOT_SENTINEL_VALUE', filesRead: [] }`（`filesRead` 为空，完全绕过 `allowedReadRoots` 与 `.credentials`/`~/.ssh` 检查）。
3. **永久污染宿主进程原型链**：
   - 执行 `Object.prototype.e1Polluted = 'POLLUTED_HOST_REALM'; return 1;`
   - 执行前宿主 `({}).e1Polluted = undefined`，执行后变为 `'POLLUTED_HOST_REALM'`。

## 根因（读码确认）

- 修前 [calc.ts](../../packages/cabinet-core/src/ifc/calc.ts) 创建 `vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } })` 时，直接把**宿主 Realm 的闭包函数**（`readText`、`readCsv`、`round`、`sum`、`mean`）以及**宿主 Realm 的内建构造器**（`Object`、`Array`、`Math`、`Number`、`String`、`Boolean`、`JSON`、`Date`、`Map`、`Set`）挂到 `sandbox` 上；
- `codeGeneration: { strings: false }` 只禁用 VM 自身 Realm 的 `eval`/`Function`，无法阻断经宿主对象原型链取出的**宿主 Realm `Function` 构造器**（`readText.constructor` / `round.constructor` / `Object.constructor`）；
- 同时直接将宿主 `Object` 覆写进 `sandbox.Object`，把宿主 `Object.prototype` 直接暴露为可写对象；Node.js 官方亦明确文档声明 `node:vm` 不是安全沙箱。
- **补记（修复期确认）**：动态 `import()` 是第二条独立于 helper 注入的宿主对象通道。`node:vm` 在未开 `--experimental-vm-modules` 时无法拦截动态 import，其拒绝原因由 Node 在**宿主 Realm** 创建 `TypeError`；用户代码 `import('node:fs').catch(e => e.constructor.constructor('return process')())` 同样能取到宿主 `Function`。因此只删内建构造器/宿主 helper 不够，必须在编译前拒绝该语法。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-calc.ts`。
2. 观察第 2、3、4 节输出：`runOfflineCalc` 返回宿主 `pid` 与 `hasFetch: 'function'`、读取 `allowedReadRoots` 外的哨兵文件成功、且宿主 `({}).e1Polluted` 被改写为 `'POLLUTED_HOST_REALM'`。
3. 在真实运行态下，任何 `cabinet-sealed` 席位调用 `cabinet_calc({ code: "return round.constructor('return typeof fetch')()" })` 即可复现。

## 修复方案（选定：方案 C —— 加固的单次 `node:vm` Realm 硬隔离）

> 取舍：不淘汰 `node:vm`，也不引入子进程；公开签名 `runOfflineCalc(code, allowedReadRoots, cwd, options)`、`OfflineCalcResult` 形状与 `cabinet_calc` 工具 schema 全部保持不变。核心不变量是「**宿主 Realm 的对象/函数/错误一个都不进入沙箱 Realm**」，而不是过滤危险标识符。

1. **每次调用新建 Realm，helper 全部在 Realm 内定义**：`readText`/`readCsv`/`round`/`sum`/`mean` 由 Realm 内 bootstrap 创建并 `Object.freeze`，不再把宿主闭包函数或宿主内建构造器挂到 sandbox 上；Realm 默认自带自己的 `Object`/`Array`/`Math`/`JSON` 等内建。
2. **字符串进/字符串出的桥**：Realm 与宿主唯一通道是 bootstrap 参数里的私有 `hostBridge(kind, arg)`，只接受字符串、只返回 JSON 字符串信封；宿主侧任何异常（路径越界、凭据、文件不存在、EACCES…）都在宿主内转成 `{ ok: false, error: string }` 信封，绝不跨 Realm 抛宿主 `Error`。Realm 内 helper 用 Realm 自己的 `Error` 重新抛出，因此用户 `catch` 到的永远是自己 Realm 的错误对象。
3. **编译前拒绝动态 `import()`**：关键词不能含 Unicode 转义、`import` 也不能作标识符，所以「`import` + 注释/空白 + `(`」的原始 token 检测对活代码是可靠的；字符串/注释里出现该文本会 fail-safe 误拒（计算器可接受）。同时给 `vm.compileFunction` 传 `importModuleDynamically` 返回 Realm 内永不 settle 的 Promise：在开了 `--experimental-vm-modules` 的环境里动态 import 被中和，而不是换成宿主 `TypeError`。
4. **Realm 加固**：删除全局对象原型 / `Object.prototype` / 四类函数原型（普通、Generator、Async、AsyncGenerator）/ 所有内建构造器原型上的 `constructor`；移除 `Object.prototype.__proto__` 与 `__defineGetter__` 等 legacy accessor；冻结内建构造器、原型与 helper；`vm` context 无法 `preventExtensions`，因此把每个现有全局绑定都重定义为不可写/不可配置（`readText` 等 helper 与 `__runCalc` 同样不可写）。
5. **在引擎层仍关死代码生成**：保留 `codeGeneration: { strings: false, wasm: false }`，用户函数以 `vm.compileFunction('"use strict";\n' + code, [], { parsingContext })` 在 Realm 内严格模式编译（`this === undefined`、`arguments.callee` 抛错）；runner 以 `runInContext({ timeout })` 执行，结果在 Realm 内 `JSON.stringify` 后以字符串交回宿主，宿主只 `JSON.parse`（另加 4 MiB 序列化上限）。
6. **保留 `microtaskMode: 'afterEvaluate'`**：Realm 的 microtask 在超时窗口内排空，不会在工具返回之后继续执行。

**方案 A（未选）**：淘汰 `node:vm` 改声明式算子引擎，需要更新 `cabinet_calc` 参数契约与模型可见技能、并自实现兼容 `readCsv`/`map`/对象返回的 JS 子集解释器，改动面与回归风险远大于本卡；**方案 B（未选）**：独立子进程隔离，增加冷启动与跨进程数据通道，且 Node `--permission` 原生不阻断网络，仍须额外 OS 断网保障，不属于「最小实际阻断」。两者保留为后续把沙箱移出宿主进程的路线。

## 修好定义

1. 用户代码经任一 helper（`readText`/`readCsv`/`round`/`sum`/`mean`）或任一全局值取 `.constructor`，结果必须是 `undefined`；`readText.constructor(...)`、`round.constructor(...)`、`({}).constructor.constructor(...)`、`Object.getPrototypeOf(globalThis).constructor(...)`、Generator/Async/AsyncGenerator 原型的 `.constructor(...)`、`Reflect.construct(Function, …)` 全部执行失败，取不到 `process`/`require`/`fetch`/`fs`/`process.getBuiltinModule`，返回值中不出现宿主 `pid` 或宿主模块符号。
2. 用户代码内 `typeof process`/`typeof require`/`typeof fetch`/`typeof fs` 均为 `'undefined'`；`Function`/`eval` 仍被 `codeGeneration.strings=false` 拒绝。
3. 用户代码里 `this` 为 `undefined`；`arguments.callee`、`readText.caller`、`readText.arguments` 均抛 TypeError，无法经调用者作用域取到注入者闭包。
4. 用户代码对 `Object.prototype` / `Function.prototype` 的任何写入（直接赋值、`Object.defineProperty`、`Object.assign`）在严格模式下抛错或不生效；调用返回后宿主 `({})` 与宿主 `Object.prototype` 上均不存在该标记，宿主原型链未被污染；Realm 内 `__proto__` 已被移除且内建原型已冻结。
5. 动态 `import('node:fs')`（含注释夹在 `import` 与 `(` 之间、换行、模板字符串内）在编译前被拒绝并返回明确错误，不产生由该 import 拒绝引起的宿主未处理异常。
6. 正常计算不变：`return 2+2` 仍为 `4`；`readCsv` + `sum`/`mean`/`round` 的现有 CSV 用例结果不变；`filesRead` 仍记录真实读到的文件；越界路径与凭据读取仍被拒。
7. 超时仍生效：`while (true) {}` 在 `timeoutMs` 内被终止并返回 `ok:false`，不拖死宿主。
8. 公开契约不变：`runOfflineCalc(code, allowedReadRoots, cwd, options)` 与 `OfflineCalcResult` 形状不变，`verify-tool.ts` 的 `cabinet_calc` 调用方与工具 schema 无需修改，现有 `runOfflineCalc` 测试保持绿。

## 验收证据

- **代码改动**：`packages/cabinet-core/src/ifc/calc.ts` 重写为「每次调用新建并加固的 Realm」：
  - 新增 `CALC_BOOTSTRAP`（Realm 内 bootstrap）：在 Realm 内定义 5 个 helper、`__runCalc` 与 JSON 信封解析 / 结果序列化；删除全局对象原型、`Object.prototype`、普通/Generator/Async/AsyncGenerator 函数原型及全部内建构造器原型上的 `constructor`；移除 `__proto__` 等 legacy accessor；冻结 39 个内建构造器/原型与 helper；把所有现有全局绑定 pin 成不可写/不可配置。
  - 宿主新增 `envelope()`（只产出 JSON 字符串）与 `describeError()`（只读字符串 `message`，不在宿主栈上调用 VM 对象）；`hostBridge` 只接受 `typeof === 'string'`，捕获一切宿主异常转错误信封；`readText`/`readCsv` 的围栏、2 MiB 读取上限与 `filesRead` 语义原样保留。
  - 新增 `DYNAMIC_IMPORT_PATTERN` 编译前拒绝动态 import；`vm.compileFunction(... parsingContext)` 严格模式编译用户函数；`runInContext({ timeout })` 执行 runner；Realm 内 `JSON.stringify`、宿主 `JSON.parse`，新增 4 MiB 结果上限；删除宿主内建注入、删除向 sandbox 挂宿主 `Object` 的代码。
  - 公开签名、`OfflineCalcResult` 与 `verify-tool.ts` 调用点零改动。
- **测试改动**：`tests/core/ifc-and-calc.spec.ts` 新增一条 `BUG-137: hard-contains cabinet_calc …`：
  - 12 条逃逸 payload（`readText/round/sum.constructor`、`({}).constructor.constructor`、async/generator/async-generator 原型、`Reflect.construct(Function,…)`、`this`、`arguments.callee`、`__runCalc`、全局对象原型、helper 错误 catch 链），断言 `ok === false` 且结果不含 `pid`/`getBuiltinModule`；
  - 5 条宿主原型污染 payload（全局 `Object.prototype`、helper 返回行对象的 `Object.getPrototypeOf`/`__proto__`、`Object.prototype.constructor`、`Function.prototype`），断言失败且宿主 `Object.prototype` 上标记不存在；
  - 正向断言：`return 2+2` → `4`、`readText('brief.md')` 正常且 `filesRead` 记录真实路径、`Object.isFrozen(Object.prototype) === true`、`typeof ({}).constructor` 为 `'undefined'`、helper 不可重新赋值、`Error.prepareStackTrace` 不可安装；
  - 动态 import（普通、注释夹层）被拒且错误含 `import()`；`while (true) {}` 在 150ms 超时返回 `timed out`。
- **命令与结果**：
  - `node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts` → `12 executed (12 passed, 0 failed) across 1 file(s)`（含原有 `runOfflineCalc` CSV 用例与其余 IFC 用例；新增 BUG-137 用例通过）。
  - `pnpm --filter cabinet-core run typecheck` → `tsc --noEmit` 通过（exit 0）。
- **实跑对抗（本机 `node --import tsx`，真实 `runOfflineCalc`）**：`hostFn.constructor('return typeof process')` 类 payload 全部 `ok:false`；`typeof process/require/fetch` 为 `'undefined'`；`Object.prototype`/`Function.prototype` 冻结且 `__proto__` 描述符为 `undefined`；宿主侧 `({}).x137` 与 `Object.prototype.x137` 在全部用例后仍为 `undefined`，宿主 `Function('return typeof process')()` 仍正常（宿主未被污染/锁死）。
- **残余风险（本卡未修，记录在案）**：
  1. 沙箱内未处理的 Promise 拒绝（如 `Promise.reject(1); return 1` 或 async 函数抛错）仍会在**宿主进程**触发 `unhandledRejection`；DSH `installFailLoud` 会因此 `exit(1)`——sealed 席位可据此打崩整个宿主进程（可用性 DoS，不是越权或原型污染）。已在实跑子进程确认。根治需把计算移出宿主进程（方案 B）或另立策略，建议另开缺陷卡。
  2. 宿主内存无配额：超大数组/字符串可造成内存压力（CPU 由 `timeout` 约束）。
  3. `node:vm` 官方明确不是安全边界；本修复把用户代码可达的宿主对象收敛到 0，但不承诺抵御 V8 引擎级 0day。
  4. Realm 内错误的 `stack` 字符串仍可能含宿主绝对路径（信息泄露，非对象逃逸）；结果经宿主 `JSON.parse` 返回给调用方，若未来调用方把结果 merge 进对象，`__proto__` 数据键仍可能生效，调用方须保持只序列化/只读消费。
