---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-148：`/api/cabinet.seat` 的 `create` / `clone` 在 `cabinet.yaml` 校验与提交前先写盘，失败时在磁盘残留孤儿 `advisors/<id>/{SOUL,MEMORY}.md`

> 严重级别：P2（失败请求产生磁盘副作用与状态码语义失真）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑路由确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
向 `POST /api/cabinet.seat` 提交非法参数（如 `cabinet-external` 配 `confidential` 密级或非法十六进制 `color`）并被拒绝时，磁盘上仍会留下孤儿 `advisors/<id>/{SOUL,MEMORY}.md` 目录；若目标 ID 恰好存在历史残留目录，甚至会在校验失败前被提前覆盖。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`（CASE 3）实测输出：

1. `POST /api/cabinet.seat { action: "create", id: "ghost-seat", displayName: "Ghost", preset: "cabinet-external", clearance: "confidential" }`：
   - 返回 HTTP `409`（`refusing to write invalid cabinet.yaml: ... external-tier preset cannot hold confidential clearance`）；
   - `manifest` 中无 `ghost-seat`（`Seat in manifest?: false`），但磁盘已写入 `<cabinetHome>/advisors/ghost-seat/SOUL.md` 与 `MEMORY.md`（`Leaked on disk SOUL.md / MEMORY.md: true true`）。
2. `POST /api/cabinet.seat { action: "clone", sourceSeatId: "chief", id: "ghost-clone", displayName: "Ghost Clone", color: "not-a-hex-color" }`：
   - 返回 HTTP `409`（`color must be a hex color string`），但磁盘已残留 `<cabinetHome>/advisors/ghost-clone/{SOUL,MEMORY}.md`（`true true`）。

## 根因（读码确认）

- [cabinet-routes.ts:329-338](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L329-L338)（`clone`）与 [cabinet-routes.ts:370-374](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L370-L374)（`create`）均先执行 `mkdirSync(advisorDir)` + `atomicWriteFileSync(SOUL.md / MEMORY.md)`，随后才调用 `host.commitManifest(...)` 触发 `validateCabinetManifest` 与乐观锁写盘；
- 同时 [cabinet-routes.ts:462-464](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L462-L464) 把所有参数校验异常与 `RevisionConflictError` 统一映射为 HTTP `409`，未区分 `400` 与 `409`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`。
2. 观察 CASE 3：`create` 非法 `(external, confidential)` 与 `clone` 非法 `color` 均返回 `409`，`cabinet.yaml` 无对应席位，但 `advisors/ghost-seat/` 与 `advisors/ghost-clone/` 均已落盘残留。

## 修复方案（候选，未选定）

- **方案 A（推荐：先校验 candidate manifest 再写盘，并区分 400 vs 409）**：在任何磁盘写入前先调用 `validateCabinetManifest(candidateManifest)`（失败直接返回 HTTP `400`、零磁盘写入）；仅在 `RevisionConflictError` 时返回 `409`，并在 `commitManifest` 失败时清理本次新建的空/新写 `advisorDir`。代价：需记录该目录本次是否为新建，避免误删历史同名目录。
- **方案 B（先 `commitManifest` 再写 `advisors/<id>`）**：先提交 `cabinet.yaml`，成功后写 `SOUL.md`/`MEMORY.md` 再 `reconcileSeats()`。优点：彻底免除失败残留；缺点：若 `commitManifest` 后写 `SOUL.md` 遇磁盘满需补偿回滚 `cabinet.yaml`。

> 落地：采用 **方案 A**。create / clone 在第一次落盘前构造 candidate manifest 并调用 `validateCabinetManifest`，失败返回 `400` 且 `advisors/<id>` 不存在；`commitManifest` 抛 `RevisionConflictError` 返回 `409`，其它提交失败返回 `500`。写入前对 `advisors/<id>/*` 做快照：新目录整体回滚删除，历史同名目录逐字节恢复旧内容（不误删）。
>
> 偏离说明：方案 A 还要求把**所有**参数校验异常从 `409` 改为 `400`。本次只把 `create` / `clone` 的新增预校验改为 `400`；`update` 的既有 `409` 契约保留（现有路由测试与前端错误提示依赖它），提交阶段的失败按 `RevisionConflictError → 409` / 其它 → `500` 区分，不再一律 `409`。

## 修好定义

- **先校验后写盘**：`action: "create"` / `"clone"` 在任何 `advisors/<id>` 目录或文件写入之前完成 candidate `cabinet.yaml` 校验；非法参数（如 `cabinet-external` + `confidential`、非法 `color`）返回 `400`，`cabinet.yaml` 不变、`advisors/<id>` 不存在。
- **提交失败零残留**：`commitManifest` 抛 `RevisionConflictError` 时返回 `409`；其它提交异常返回 `500`；本次新建的 `advisors/<id>` 目录被完整删除。
- **不误删历史目录**：目标 ID 已存在历史 `advisors/<id>/{SOUL,MEMORY}.md` 且提交失败时，文件恢复为请求前字节（而非删除），历史同名目录不被清空。
- **成功路径不变**：合法 create/clone 仍提交 manifest、`reconcileSeats()`、文件落盘与后续 `syncDispatchTools()` 行为与修复前一致。

## 验收证据

- 代码改动：`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`
  - 新增 `seatCandidateRejection`（写盘前 `validateCabinetManifest`）、`SeatArtifactSnapshot` + `writeSeatArtifacts` / `rollbackSeatArtifacts`（快照 + 回滚）；
  - `clone` / `create` 分支改为「构造 candidate → 预校验 → 写盘并快照 → commit，失败回滚」，并按 400 / 409 / 500 分流。
- 测试命令（本仓根目录）：

  ```sh
  node checks/test/run.mjs --lane spec tests/host/cabinet-routes.spec.ts tests/core/roster-and-rotation.spec.ts
  ```

- 断言内容（`tests/host/cabinet-routes.spec.ts` → `BUG-148: seat create/clone validate the candidate manifest ...`）：
  - `create {preset:"cabinet-external", clearance:"confidential"}` 返回 `400`，manifest 无该席位，`advisors/ghost-seat` 不存在；
  - `clone {color:"not-a-hex-color"}` 返回 `400`，`advisors/ghost-clone` 不存在；
  - 注入 `commitManifest → RevisionConflictError` 后 clone 到历史同名目录返回 `409`，`SOUL.md` / `MEMORY.md` 恢复为历史字节；
  - 同样注入下 create 新席位返回 `409` 且 `advisors/new-ghost` 目录不存在。
- 实跑结果：`2 passed (27 tests)`（`tests/host/cabinet-routes.spec.ts` 13 tests + `tests/core/roster-and-rotation.spec.ts` 14 tests）。
