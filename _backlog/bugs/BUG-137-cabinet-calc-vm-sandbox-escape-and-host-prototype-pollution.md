---
status: 排查中
severity: P0
opened: 2026-12-02
---

# BUG-137：`cabinet_calc` 的 `node:vm` 沙箱可经宿主函数 `constructor` 逃逸获取完整 `process`/`fetch`/`fs` 权限并污染宿主 `Object.prototype`

> 严重级别：P0（内密断网沙箱彻底击穿，任意代码执行与越权外发）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：排查中

[security.md](../../docs/contracts/security.md) §一.3 将 `cabinet-sealed` 档定位为**物理断网、无通用 Shell** 的内密核算席位，仅通过 `cabinet_calc` 提供离线确定性算术与受白名单约束的只读数据读取。实测证明任意 `cabinet-sealed` 席位只需一行 `readText.constructor("return process")()` 即可逃出 `node:vm` 沙箱，拿到宿主 `process`、`fetch` 与 `node:fs`，直接绕过 `allowedReadRoots`、`~/.ssh`/`.credentials` 硬拒与断网隔离，并可永久污染宿主 Node.js 进程 `Object.prototype`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-calc.ts` 调用真实 `runOfflineCalc`（[calc.ts:63-148](../../packages/cabinet-core/src/ifc/calc.ts#L63-L148)）实测输出：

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

- [calc.ts:109-137](../../packages/cabinet-core/src/ifc/calc.ts#L109-L137) 创建 `vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } })` 时，直接把**宿主 Realm 的闭包函数**（`readText`、`readCsv`、`round`、`sum`、`mean`）以及**宿主 Realm 的内建构造器**（`Object`、`Array`、`Math`、`Number`、`String`、`Boolean`、`JSON`、`Date`、`Map`、`Set`）挂到 `sandbox` 上；
- `codeGeneration: { strings: false }` 只禁用 VM 自身 Realm 的 `eval`/`Function`，无法阻断经宿主对象原型链取出的**宿主 Realm `Function` 构造器**（`readText.constructor` / `round.constructor` / `Object.constructor`）；
- 同时直接将宿主 `Object` 覆写进 `sandbox.Object`，把宿主 `Object.prototype` 直接暴露为可写对象；Node.js 官方亦明确文档声明 `node:vm` 不是安全沙箱。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-calc.ts`。
2. 观察第 2、3、4 节输出：`runOfflineCalc` 返回宿主 `pid` 与 `hasFetch: 'function'`、读取 `allowedReadRoots` 外的哨兵文件成功、且宿主 `({}).e1Polluted` 被改写为 `'POLLUTED_HOST_REALM'`。
3. 在真实运行态下，任何 `cabinet-sealed` 席位调用 `cabinet_calc({ code: "return round.constructor('return typeof fetch')()" })` 即可复现。

## 修复方案（候选，未选定）

- **方案 A（推荐：淘汰 `node:vm`，改用受限无 `eval` 算式与声明式表格算子引擎）**：将 `cabinet_calc` 改为声明式计算管线（纯递归下降算式解析 + 受控表算子 `readCsv`/`filter`/`groupBy`/`sum`/`mean`/`round`），彻底移除 `node:vm` 任意 JS 执行。优点：从根源消灭一切 JS 沙箱逃逸与原型污染、零冷启动延迟、零第三方依赖；代价：需要更新 `cabinet_calc` 工具参数契约与模型技能说明（触及 `docs/contracts/security.md` 与模型可见契约，须按 P0 例外通道报批）。
- **方案 B（独立子进程隔离 + 预读纯 JSON 数据注入）**：由父进程按 `allowedReadRoots` 先行读盘并序列化为纯 JSON 传给独立无权限子进程（绝不跨 Realm 传宿主函数或构造器），启用 Node `--permission` 并冻结/剥离网络原语或结合 OS 断网策略，执行完即销毁子进程并加内存/CPU 限额。优点：保留 JS 计算脚本表达力且彻底隔离宿主进程与原型链；代价：增加子进程冷启动开销（~30–80ms），且 Node `--permission` 原生不阻断网络，必须配合可靠的无网隔离保障。
