---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-146：`/api/cabinet.file` 尾随空格绕过 `MEMORY.md` 200 行/25 KB 硬上限与增量同步，且 `GET` 跟随符号链接越界读任意文件

> 严重级别：P1（硬上限契约绕过与符号链接越界读取）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑路由确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[data-model.md](../../docs/contracts/data-model.md) §一规定 `shared/MEMORY.md` 受 200 行 / 25 KB 硬上限约束，且所有文件读取必须守住边界拒绝符号链接越界。实测表明 `POST /api/cabinet.file` 对带尾随空格的白名单 key 会写入真实文件但完全跳过硬上限与记忆修订同步，同时 `GET /api/cabinet.file` 会直接跟随指向 `<cabinetHome>` 之外的符号链接泄露任意外部文件。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`（CASE 1 与 CASE 5）实测输出：

1. **尾随空格双绕过（CASE 1）**：
   - `POST /api/cabinet.file { key: "shared/MEMORY.md", content: <260 行 / 34,471 字节> }` → HTTP `422`（被 `checkMemoryCap` 拦截）；
   - `POST /api/cabinet.file { key: "shared/MEMORY.md ", content: <260 行 / 34,471 字节> }` → HTTP **`200 { ok: true }`**，磁盘 `<cabinetHome>/shared/MEMORY.md` 被直接写入 **260 行 / 34,471 字节**，且 `host.getMemoryRevision()` 保持 `0 -> 0`（活跃会话收不到记忆增量同步）；
   - `POST /api/cabinet.file { key: "USER.md ", content: ... }` → HTTP `200`，同样跳过 `host.recordMemoryChange`（`memoryRev` 仍为 `0`）。
2. **符号链接越界读取（CASE 5）**：
   - 将 `<cabinetHome>/USER.md` 设为指向外部文件 `/tmp/.../outside-secret.txt` 的符号链接后，调用 `GET /api/cabinet.file?key=USER.md` → 返回 HTTP **`200`**，响应体直接泄露外部文件内容（`leaked?: true`）。

## 根因（读码确认）

1. [cabinet-routes.ts:150-160](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L150-L160)：`resolveEditableBrainPath` 对 `key` 执行了 `const trimmed = key.trim()` 来解析真实磁盘路径；但调用方 [cabinet-routes.ts:504-516](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L504-L516) 后续的 `if (body.key.endsWith('MEMORY.md'))` 与 `if (body.key === 'USER.md' || body.key.endsWith('MEMORY.md'))` 检查的是**未 trim 的原始 `body.key`**，导致尾随空白命中真实文件写入却跳过所有上限校验与增量同步。
2. [cabinet-routes.ts:497, 507, 512](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L497-L512)：直接调用 `existsSync` / `readFileSync` / `atomicWriteFileSync`，未经过 `SafeBoundaryFs`（[fs.ts:51-69](../../packages/cabinet-core/src/safety/fs.ts#L51-L69)）的 `lstatSync` + `realpathSync` 符号链接与边界校验。

## 复现

1. 在仓库根目录运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`。
2. 观察 CASE 1：`key: "shared/MEMORY.md "` 返回 `200`，磁盘文件达 260 行 / 34,471 字节且 `memoryRev` 未递增。
3. 观察 CASE 5：`USER.md` 为指向外部文件的符号链接时，`GET /api/cabinet.file?key=USER.md` 返回 `200` 并泄露外部文件内容。

## 修复方案（候选，未选定）

- **方案 A（推荐：规范化 `canonicalKey` + 统一走 `SafeBoundaryFs`）**：在 `resolveEditableBrainPath` 返回规范化 `{ canonicalKey, relativePath, fullPath }`（或在 `handleFile` 入口先统一 `trim`），所有上限校验与 `recordMemoryChange` 一律消费 `canonicalKey`；文件读写改走 `SafeBoundaryFs`（或显式 `lstatSync` 拒绝符号链接 + `isInsideDir(resolveCanonicalSync(...), dataDir)`），符号链接/越界一律返回 `403`。代价：需验证新建 `advisors/<id>/MEMORY.md` 场景父目录校验正常。
- **方案 B（禁止 key 含首尾空白 + 增加 `lstatSync` 校验）**：取消 `resolveEditableBrainPath` 中的 `.trim()`（严格精确匹配白名单，有空白直接返回 `403`），并对目标及父目录加 `lstatSync` 拦截符号链接。代价：若有旧客户端误带空白将收到 `403`。

> 落地：采用 **方案 A**（无偏离）。`resolveEditableBrainPath` 改为 `resolveEditableBrainKey`，只返回归一化后的 canonical key；`GET`/`POST` 的 allowlist、`checkMemoryCap`、`recordMemoryChange`、响应回显全部消费同一 canonical key；文件读写统一走 `SafeBoundaryFs.open({ root: host.dataDir })` 的 `readText` / `writeText`（lstat + realpath + 边界校验），`GET` 与 `POST` 的符号链接/越界均返回 `403`，其它读写失败返回 `500`。`advisors/<id>/MEMORY.md` 的父目录仍由 `writeText` 逐级创建并校验。

## 修好定义

- **canonical key 唯一**：`/api/cabinet.file` 的 `GET` 与 `POST` 先对 key 做首尾空白归一化；只有归一化后的 key 能命中 allowlist，且落盘路径、200 行/25 KB 上限、`recordMemoryChange` 增量同步与响应回显都使用同一个 canonical key。`key: "shared/MEMORY.md "` 不能再写真实文件而跳过 cap。
- **符号链接不越界**：目标文件本身是符号链接，或任一父目录是符号链接并指向 `<cabinetHome>` 之外时，`GET` 返回 `403` 且响应体不含外部文件内容，`POST` 返回 `403` 且外部文件字节不变；`advisors/<id>/` 被替换为越界符号链接时同样拒绝。
- **正常路径不回退**：合法 key（含带首尾空白的别名）仍正常读写；带空白 key 的合法写入会推进 `memoryRev`；`advisors/<id>/MEMORY.md` 新建父目录与 `shared/commitments.md` 等既有可编辑文件行为不变。
- **拒绝语义与竞态无关**：同一请求内的 cap 判定与实际写入使用同一份读取结果，不存在「校验 A 文件、写 B 文件」的错位。

## 验收证据

- 代码改动：
  - `packages/dsh-smart-assistant/src/host/cabinet-routes.ts`：新增 `resolveEditableBrainKey`（唯一 canonical key）、`openBrainBoundary` / `readBrainFile` / `writeBrainFile`（`SafeBoundaryFs` 读写，`403`/`500` 映射）；`handleFile` 的 cap/增量同步/回显改用 canonical key；`handleConflict` 的读写也复用同一安全边界（避免本条修复留下同类跟随符号链接的写口）。
- 测试命令（本仓根目录）：

  ```sh
  node checks/test/run.mjs --lane spec tests/host/cabinet-routes.spec.ts tests/core/roster-and-rotation.spec.ts
  ```

- 断言内容（`tests/host/cabinet-routes.spec.ts` → `BUG-146: canonicalizes brain keys ...`）：
  - 220 行 `shared/MEMORY.md` 已存在时，`POST key: "shared/MEMORY.md "` 返回 `422`，磁盘文件逐字节未变；
  - `POST key: "USER.md "` 返回 `200`、`json.key === "USER.md"`、真实文件写入且 `memoryRev` 加 1；
  - `GET ?key=USER.md%20` 返回 canonical key 与真实内容；
  - `USER.md` 指向外部 `payroll.txt` 时 `GET`/`POST` 均 `403`，外部文件字节不变、响应不含 `CEO_SALARY`；
  - `advisors/<seat>` 被替换为指向外部目录的符号链接时 `POST advisors/<seat>/MEMORY.md` 返回 `403`，外部目录未出现 `MEMORY.md`。
- 实跑结果：`2 passed (27 tests)`（`tests/host/cabinet-routes.spec.ts` 13 tests + `tests/core/roster-and-rotation.spec.ts` 14 tests）。
