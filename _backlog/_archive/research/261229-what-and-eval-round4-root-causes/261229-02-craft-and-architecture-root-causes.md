---
topic: 硬功夫与架构深层根因——18/19 无类型路由、23.5K 伪薄宿主与客户端无序并发
intent: 用文件级代码实证定位 M8、M7、M9、M11 屡修屡犯的三处结构性病灶并给出 L1 根治方案
---

# 02 · 硬功夫与架构深层根因

> 对应思想：`mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how/what-to-build.md`（锁死持久化数据结构、公开 Schema 与硬不变量）与 `02-deep-modules-and-layout/`（公开面即测试面、Deletion Test、Replace Don't Layer）。

`M8`（36/108，33.3%）、`M9`（27/108，25.0%）、`M11`（16/108，14.8%）与 `M7`（13/108，12.0%）之所以在 Round 2 之后依然高频复发，根源是生产代码里仍有三处**靠人脑记契约**的软结构。

## 病灶 1 · M8 头号制造机：18/19 条 `/api/cabinet.*` HTTP 路由仍是无类型隧道

### 一手证据

- 宿主 [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 注册了 **19** 条 `/api/cabinet.*` 端点（`state` / `seat` / `seat-direct` / `desk` / `file` / `memory-item` / `dream` / `conflict` / `memory-proposal` / `growth` / `inbox` / `dispatch` / `turn-intent` / `pin-memory` / `routine` / `matter` / `commitments` / `deliverable` / `source`）。
- 共享层 [`packages/dsh-smart-assistant/src/shared/cabinet-api.ts`](../../../packages/dsh-smart-assistant/src/shared/cabinet-api.ts)（228 行）仅覆盖 **`GET /api/cabinet.state`（1/19）** 的 `CabinetStateWireShape` 与 5 个三态投影器。
- 其余 18 条路由的两端处于「各自盲拼」状态：
  - 宿主侧仅依赖 `src/host/routes/request-schema.ts` 的 `checkOptionalFields` 做浅层字段类型校验，响应则用无返回值约束的 `jsonRes({ ok: true, ... })` 拼装；
  - 客户端 [`packages/dsh-smart-assistant/src/client/contract/api.ts`](../../../packages/dsh-smart-assistant/src/client/contract/api.ts) 实测保留 **10** 处 `Record<string, unknown>` / 强转出口，包括 `mutateSeat(payload: Record<string, unknown>): Promise<Record<string, unknown>>`（第 288–291 行）、`postDreamAction(...): Promise<Record<string, unknown>>`（第 474–475 行）、`createRoutine(routine: Record<string, unknown>)`（第 352 行）、`matterOp`（第 376 行）、`growthOp<T = Record<string, unknown>>`（第 490 行），其余路由则靠手写内联响应泛型与宿主隔空对齐。
- 后果：任一端改名、增删可选字段、修改 `errorCode` 或更改 `action` 判别分支时，`pnpm typecheck` **100% 绿灯**，缺陷只能等用户点到或事后审计才暴露。

### L1 根治方案

- 新增 browser-safe、零 Node/DSH 依赖的 `packages/dsh-smart-assistant/src/shared/cabinet-routes-contract.ts`，为 19 条端点声明端到端判别联合（Request / Response / ErrorCode）与单源 endpoint map。
- 宿主路由 handler 改为返回受该 contract 约束的 typed helper（`jsonRes<EndpointResponse<...>>`）；客户端 `CabinetClientStore` 改为经 typed `callEndpoint(path, req)` 调用，消除全部 `Record<string, unknown>` 隧道。
- 编译期即互锁双端：任何字段/动作/错误码漂移在 `pnpm typecheck` 阶段立刻炸红，从源头铲除 M8。

## 病灶 2 · M7/M9 制造机：`src/host/` 23.5K 行伪薄适配层与 `src/core/` 公开面泄露

### 一手证据

1. **宿主仍背负重型状态机与并发账本**：
   - 全仓生产文件共有 **14 个超过 1,000 行**，前 9 大文件里有 **8 个住在 `src/host/`**：
     - `dispatch-coordinator.ts`：1,839 行（约 49 方法 / 49 私有成员）
     - `seat-lifecycle.ts`：1,601 行（约 32 方法 / 30 私有成员）
     - `matter-coordinator.ts`：1,550 行（约 32 方法 / 43 私有成员）
     - `service.ts`：1,409 行（约 78 方法 / 24 私有成员）
     - `growth-coordinator.ts`：1,367 行
     - `dream-coordinator.ts`：1,207 行
     - `ifc-hooks.ts`：1,145 行
     - `host-fs-gateway.ts`：1,137 行
   - 全 `src/host/` 共散落 **50 处 `new Map()` / `new Set()` / `KeyedSerialQueue`** 可变内存状态（`matter-coordinator.ts` 6、`seat-lifecycle.ts` 5、`state-route.ts` 5、`dream-coordinator.ts` 5、`ifc-hooks.ts` 4、`tool-policy-hooks.ts` 3、`service.ts` 3）。
   - 状态转移、回滚计划、幂等裁决与 Cordis 事件 / DSH 会话 / 磁盘 I/O 缠在同一类里，导致任何时序/取消/乱序/重启故障都必须搭整套 `RealCabinetHarness` 才能测，无法用纯函数状态机穷举边界。

2. **`src/core/` 公开导出仍显著溢出（违背「公开面即测试面」）**：
   - Round 2 虽拆了 8 个域入口并清除了 2 条类型环，但按 TS Compiler API 实测（覆盖 8 域入口 + `core/types.ts`）总导出仍达 **526 个**（不含 `core/cli.ts` 8 个）：
     - `roster` 106（prod 85 / testOnly 18）
     - `types` 95（prod 63 / testOnly 4 / 外部零消费 **28**）
     - `ifc` 93（prod 61 / testOnly 26 / 外部零消费 **1**）
     - `brain` 50（prod 31 / testOnly 17）
     - `verify` 48（prod 31 / testOnly 16 / 外部零消费 **1**）
     - `dream` 40（prod 35 / testOnly 5）
     - `growth` 38（prod 29 / testOnly 9）
     - `safety` 37（prod 22 / testOnly 15）
     - `knowledge` 19（prod 10 / testOnly 9）
   - 合计：**367** 生产使用、**119（22.6%）仅被 `tests/` 消费、30 在 core 外部零消费**。这些仅供测试用的公开导出制造了「实现改一点、大量浅测跟着碎」的脆耦合，并放大了 M12。

### L1 根治方案（严守 Deletion Test）

- **不盲拆高内聚真深模块**：明确不动 `dream-coordinator.ts`、`ifc-hooks.ts` 与 `memory-write-facade.ts`（见 [`CODING_STANDARDS.md`](../../../CODING_STANDARDS.md) §1 Deletion Test）。
- **只把三座高频缺陷工厂的纯状态核沉入 `src/core/`**：
  1. `dispatch-coordinator.ts` → 抽出纯状态转移与结算/中断/防抖计划核；
  2. `matter-coordinator.ts` → 抽出纯生命周期、待拍板合并与回滚计划核；
  3. `seat-lifecycle.ts` → 抽出纯轮转/搬家/CRUD 事务与补偿步骤计划核。
  宿主协调器退回薄 I/O 适配壳（执行磁盘写、Cordis 事件、DSH session/schedule 调用），状态不变量直接由毫秒级纯核状态机矩阵穷举。
- **收缩 `src/core/` 导出面**：清零 30 个外部零消费导出，按 *Replace, Don't Layer* 将 119 个 test-only 导出压降 **≥50%**（合并覆盖后删旧浅层单测）。

## 病灶 3 · 客户端 M7/M9/M11 制造机：53 处 `useEffect` 缺统一并发原语

### 一手证据

- `src/client/` 共 **19,518 行**，含 4 个千行级文件（`memory-hub-panel.tsx` 1,104L、`cards.tsx` 1,041L、`action-board.tsx` 1,029L、`sidebar-slots.tsx` 1,017L）。
- 全客户端实测 **53 处 `useEffect(`**（`memory-hub-panel.tsx` 15、`action-board.tsx` 11、`routines-panel.tsx` 8、`cabinet-panel.tsx` 8、`composer-controls.tsx` 8）、**34 处直接异步 `store.*` 调用**（`getDreamDetails` / `readDeliverable` / `readSource` / `readFile` / `searchKnowledge` / `growthOp` / `mutateSeat` / `postDreamAction`）。
- 并发与卸载保护原语（`AbortController` / `inFlight` / `singleFlight` / `requestId` / `seqRef` / `mountedRef` / `disposed`）全客户端仅零散手写 **12 处**（例如 `memory-hub-panel.tsx` 内靠手工 `loadSeqRef`、`kbSeqRef`、`aliveRef` 各自拼装）。
- 直接后果：2026-12-27 单次 UI 探索就一次性暴露 `BUG-1105` / `BUG-1108`（局部动作错误污染看板全局错误）/ `BUG-1109`（relocate 成功后卸载守卫错位）/ `BUG-1115`（重开 reader 重置选中子文件）/ `BUG-1116`（旧响应覆盖新详情）/ `BUG-1117`（双击抵消标记）/ `BUG-1118` / `BUG-1120`——同一类异步竞态缺陷被逐个组件反复踩中。

### L1 根治方案

- 在 `src/client/contract/` 新增两个极薄、可复用的并发原语：
  1. `useVersionedAsync`：内置单调 seq、`AbortController` 取消、unmount 写守卫与**独立本地错误槽**（绝不越权污染全局看板 error）；
  2. `useKeyedSingleFlight`：按 key 防重入双击锁（区分并行不同 key 与串行同 key）。
- 一次性迁清五大高频异步面板/组件（`memory-hub-panel`、`dream-tab`、`reader-tab`、`cabinet-panel`、`action-board`），删除各自手抄的 `seqRef`/`aliveRef` 样板，并在 `tests/client/` 配确定性乱序 Promise（后发先至 + 卸载后 resolve + 局部失败隔离）不变量套件。
