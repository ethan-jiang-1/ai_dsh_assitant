---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-163：工作台搬家跳过已停用席位致重新启用后仍绑旧工作台会话；专事结案归档未清理关联派单致 `activeDispatches` 长期残留孤儿

> 严重级别：P2（停用席位跨搬家工作区裂脑、归档专事残留孤儿派单与路径边界小缺口）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑探针确认）｜状态：排查中

当席位先被停用再执行工作台搬家，或专事在存在中断/在途派单时结案归档，运行时状态与用户视角出现明显残留不一致；同批路由输入校验也暴露出 `parseAuthorizedDirs` 接受相对路径与 `toDeskDeliverableDir` 放行尾随 `..` 段的问题。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-04-fuzz-and-consistency.ts`（TEST C、TEST D、TEST F）实测输出：

1. **停用席位跨工作台搬家残留旧工作台会话（TEST C）**：
   - `finance` 在旧工作台 `<cabinetHome>/desk` 懒启创建会话 `sess-3`，停用后执行 `POST /api/cabinet.desk { action: "relocate", deskDir: ".../brand-new-desk" }`，随后重新启用 `finance`；
   - 实际：`finance.currentSessionId` 仍为 `"sess-3"`（`stillOldSession: true`），其绑定目录仍指向旧 `<cabinetHome>/desk` 而非新工作台 `brand-new-desk`。
2. **专事归档后关联派单残留在 `activeDispatches`（TEST D）**：
   - 存在 `matterId: "mtr-with-dsp"`、`status: "interrupted"` 的派单 `dsp-linked-1`；执行 `POST /api/cabinet.matter { action: "close-and-archive", matterId: "mtr-with-dsp" }` 后专事变为 `archived`，但 `GET /api/cabinet.state` 的 `activeDispatches` 仍持续返回 `dsp-linked-1`。
3. **输入路径边界小缺口（TEST F）**：
   - `POST /api/cabinet.seat { action: "update", ..., authorizedDirs: [{ path: "../relative-path", mode: "read" }] }` 返回 HTTP `200` 并解析为 `process.cwd()` 相对路径（违背 `store.ts:69` 要求绝对路径）；
   - `toDeskDeliverableDir("deliverables/foo/../../etc/passwd", "/tmp/desk")` 返回 `"deliverables/foo"` 而非 `undefined`。

## 根因（读码确认）

1. [rotation.ts:276-278, 345-348](../../packages/cabinet-core/src/roster/rotation.ts#L276-L278)：`executeDeskRelocation` 跳过 `disabled === true` 席位且不清除其旧 `currentSessionId` 或归档其旧会话（对比 [cabinet-routes.ts:417-420](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L417-L420) 改停用席位 `preset` 时已显式剥离 `currentSessionId`）。
2. [roster-bridge.ts:1924-1949](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1924-L1949)：`closeAndArchiveMatter` 未处理 `this.dispatches` 中 `d.matterId === matterId` 的未终结/中断派单。
3. [cabinet-routes.ts:74-85](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L74-L85)：`parseAuthorizedDirs` 缺少 `isAbsolute(expanded)` 校验；[deliverable-contract.ts:67-85](../../packages/cabinet-core/src/roster/deliverable-contract.ts#L67-L85) 未拒绝后续段中的 `..`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-04-fuzz-and-consistency.ts`。
2. 观察 TEST C（`stillOldSession: true`）、TEST D（归档后 `activeDispatches` 仍含 `dsp-linked-1`）与 TEST F。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：`executeDeskRelocation` 提交新 `deskDir` 时同步清除已停用席位的 `currentSessionId` 并在 Step 5–6 清理其旧日程/归档旧会话；`closeAndArchiveMatter` 同步终结或移除该 `matterId` 的未终结/中断派单并落盘 `dispatches.json`；`parseAuthorizedDirs` 要求 `isAbsolute(expanded)` 否则 400，`toDeskDeliverableDir` 拒绝任何含 `..` / `.` 段的路径。代价：需按 3 处小切片补齐单测。
- **方案 B（读取侧过滤）**：`getActiveDispatches()` 过滤已归档 `matterId`，并在重新启用席位时核对会话目录是否等于当前 `deskDir`。缺点：旧会话与假活跃单仍滞留磁盘。
