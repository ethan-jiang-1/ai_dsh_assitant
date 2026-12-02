---
status: 已修
severity: P0
opened: 2026-12-02
---

# BUG-142：编辑活跃席位能力档位失败时的回滚只还原 `preset` 导致校验失败或权限丢失，使外联会话永久获得 `confidential` 机密读权限

> 严重级别：P0（物理隔离击穿：外网会话永久提权至 `confidential` 机密级，且主理人可永久丢失主入口与派单权）｜发现：2026-12-02（RE-03 探索式测试 E2 路由故障注入确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) 与 [presets.md](../../docs/contracts/presets.md) 严禁具备外网能力的 `cabinet-external` 会话拥有 `confidential` 密级读权限。实测表明当用户经 `POST /api/cabinet.seat`（`action: "update"`）修改活跃席位能力档位且随后的会话轮转失败时，失败回滚仅恢复 `preset` 单个字段：对外联席升档场景会拼出非法的 `(cabinet-external, confidential)` 组合导致回滚校验报错被吞、外联会话永久滞留在 `cabinet-sealed + confidential`；对主理人席降档场景则会永久丢失 `primary: true` 与 `canDispatch: true`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`（CASE 2）实测输出：

1. **外联席升档失败后外网会话永久获得机密读权限**：
   - 更新前：`research` 为 `{ preset: 'cabinet-external', clearance: 'internal', sessionId: 'sess-2' }`（底层绑定带外网工具的真实会话 `sess-2`）；
   - 请求 `POST /api/cabinet.seat { action: "update", seatId: "research", preset: "cabinet-sealed", clearance: "confidential" }`，注入 `syncSeatPresetOrRotate` 失败，接口返回 HTTP `409`；
   - 失败后内存与磁盘 `cabinet.yaml` 永久停留在 `{ id: 'research', preset: 'cabinet-sealed', clearance: 'confidential', currentSessionId: 'sess-2' }`；
   - 紧接着以仍为外网会话的 `sess-2` 调用 `checkHardGuardSync(ctx, "read", { file_path: "<cabinetHome>/shared/confidential/board-merger.md" })` 返回 **`undefined`（直接放行读取机密文件！）**。
2. **主理人席改档失败后永久丢失主入口与派单权**：
   - 更新前：`chief` 为 `{ preset: 'cabinet-general', primary: true, canDispatch: true }`；
   - 请求 `POST /api/cabinet.seat { action: "update", seatId: "chief", preset: "cabinet-sealed", canDispatch: false }`，注入轮转失败返回 HTTP `409`；
   - 失败后 `cabinet.yaml` 中 `chief` 变为 `{ preset: 'cabinet-general', primary: undefined, canDispatch: false }`。

## 根因（读码确认）

- [cabinet-routes.ts:421-439](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L421-L439)：`handlePostSeat` 先将含新 `preset`、新 `clearance`、新 `canDispatch` 及被剥离的 `primary` 的完整 `updated` 写入 `cabinet.yaml`，再调用 `roster.syncSeatPresetOrRotate(seatId)`；
- 当 `syncSeatPresetOrRotate` 抛错进入 [cabinet-routes.ts:427-438](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L427-L438) 时，回滚仅写回单个字段：`cur.seats.map(s => (s.id === seatId ? { ...s, preset: existing.preset } : s))`；
- 对外联席同时升 `clearance: 'confidential'` 的场景，仅还原 `preset: 'cabinet-external'` 会违反 [store.ts:134-136](../../packages/cabinet-core/src/roster/store.ts#L134-L136) 的 `external-tier preset cannot hold confidential clearance` 校验，回滚抛错被第 433 行 `catch` 吞掉，造成永久越权状态；对主理人席则永久丢弃了 `existing.primary` 与 `existing.canDispatch`。

## 复现

1. 在仓库根目录运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`。
2. 观察 CASE 2 输出：HTTP 返回 `409`，但 `research` 留在 `cabinet-sealed + confidential + sess-2`，`checkHardGuardSync` 对机密文件返回 `undefined`（放行）。
3. 同一输出中观察 `chief` 的 `primary` 变为 `undefined`、`canDispatch` 变为 `false`。

## 修复方案（候选，未选定）

- **方案 A（推荐：先轮转再原子提交 + 全字段快照回滚）**：让 `syncSeatPresetOrRotate` 接收目标 `nextPreset`，在真正创建/切换新会话之后再一次性提交新 `preset` / `clearance` / `primary` / `canDispatch` / `currentSessionId`，彻底消除切换异步窗口内的短暂越权；任何失败路径均恢复完整 `existing` 席位快照（含乐观锁重试与 `syncDispatchTools`）。代价：需调整 `syncSeatPresetOrRotate` 接口签名并补齐故障注入单测（属 P0 安全面，按规程走 `等人拍板`）。
- **方案 B（最小改动：全字段还原 `existing`）**：将 [cabinet-routes.ts:430](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L430) 改为还原完整 `existing`（同时保留并发更新后的 `currentSessionId` 或做乐观锁重试）并同步调用 `roster.syncDispatchTools()`。优点：改动极小；缺点：在 `syncSeatPresetOrRotate` 异步执行窗口期内，旧会话仍短暂可见新 `clearance`。

> 落地：采用 **方案 A 的失败路径目标**（全字段快照回滚 + 乐观锁重试 + `syncDispatchTools` + 显式错误日志），但**未采用方案 A 的「先轮转再原子提交」半边**。偏离原因：该半边需要给 `syncSeatPresetOrRotate` 增加 `nextPreset` 参数并改造轮转/提交顺序，代码落在 `packages/dsh-smart-assistant/src/host/roster-bridge.ts`，超出本次修复允许改动的文件边界；因此以路由层「提交前整体过渡 + 失败后完整还原 previous 席位快照」闭合 P0 的永久越权与权限丢失。
>
> 残余风险：`syncSeatPresetOrRotate` 的异步窗口期内，旧会话仍会短暂看到新 `clearance`（方案 B 已知代价）。永久态（接口返回失败后的磁盘与内存 manifest）已被本次修复保证与更新前一致。

## 修好定义

- **失败后完整还原**：`POST /api/cabinet.seat`（`action: "update"`）在 `syncSeatPresetOrRotate` 失败时，恢复 `existing` 席位的**全部**字段——`preset`、`clearance`、`canDispatch`、`primary`、`canConsult`、`authorizedDirs`、`displayName`、`roleSummary`、`badge`、`color`、`skills`、`currentSessionId`——而不是只还原 `preset`。
- **外部档位绝不保留机密**：`cabinet-external` 席位升级为 `cabinet-sealed` + `confidential` 失败后，内存 `host.getManifest()` 与磁盘 `cabinet.yaml` 均为 `{preset: "cabinet-external", clearance: "internal"}`，绑定的外联会话不变；回滚不会再拼出 `(external, confidential)` 非法组合。
- **主理人权限不丢**：主理人席 `cabinet-general` + `primary: true` + `canDispatch: true` 降档失败后，`primary` 与 `canDispatch` 均恢复为 `true`，整条席位记录与失败前深相等。
- **回滚本身可靠**：回滚使用最新 revision 的乐观锁重试（最多 4 次），成功后调用 `roster.syncDispatchTools()`；回滚失败必须写 `error` 级日志（含 seatId 与原因），绝不静默吞掉；并发已重绑定的 `currentSessionId` 优先保留，不复活已归档会话。

## 验收证据

- 代码改动：`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`
  - 新增 `restoreSeatSpec`：读取最新 manifest、按 `existing` 还原完整席位、保留并发重绑定的 `currentSessionId`、`RevisionConflictError` 重试、`syncDispatchTools()`、失败显式 `error` 日志；
  - `update` 分支 `syncSeatPresetOrRotate` 的 catch 改为调用 `restoreSeatSpec`，回滚失败再补一条「manifest 可能与绑定会话不一致，需人工复核」的 error 日志。
- 既有回归：`maps only CabinetDomainError to 404 and logs error when preset rollback fails` 仍要求 `preset rollback failed` + 具体原因出现在 error 日志中，`restoreSeatSpec` 保持该日志契约（第二次 commit 注入失败时返回 409 且日志齐全）。
- 测试命令（本仓根目录）：

  ```sh
  node checks/test/run.mjs --lane spec tests/host/cabinet-routes.spec.ts tests/core/roster-and-rotation.spec.ts
  ```

- 断言内容（`tests/host/cabinet-routes.spec.ts` → `BUG-142: failed preset rotation restores the whole seat spec ...`）：
  - 注入 `syncSeatPresetOrRotate` 抛错后，`research` 的 `preset`/`clearance` 恢复为 `cabinet-external`/`internal`，`currentSessionId` 不变，磁盘 `cabinet.yaml` 重载后同样为 external+internal；
  - 同一故障下 `chief` 的 `preset` 恢复 `cabinet-general`、`canDispatch: true`、`primary: true`，整条席位记录与失败前 `toEqual`。
- 实跑结果：`2 passed (27 tests)`（`tests/host/cabinet-routes.spec.ts` 13 tests + `tests/core/roster-and-rotation.spec.ts` 14 tests）。
