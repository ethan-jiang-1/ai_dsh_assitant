---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-146：`/api/cabinet.file` 尾随空格绕过 `MEMORY.md` 200 行/25 KB 硬上限与增量同步，且 `GET` 跟随符号链接越界读任意文件

> 严重级别：P1（硬上限契约绕过与符号链接越界读取）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑路由确认）｜状态：排查中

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
