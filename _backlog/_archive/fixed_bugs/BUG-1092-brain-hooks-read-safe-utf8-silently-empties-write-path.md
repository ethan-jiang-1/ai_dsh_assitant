---
status: 已修
severity: P1
opened: 2026-12-26
source: audit
classes: [M4, M3]
---

# BUG-1092：`brain-hooks.ts` `readSafeUtf8` 在写路径上把读错/软链失败静默折叠为空串

> 严重级别：P1（记忆写入与巩固路径存在覆盖既有数据及绕过冲突检测风险）｜发现：2026-12-26（读码审计）｜状态：已修 ｜ 审查：agent — 新鲜上下文 4 枪对抗复核捕获全新 dataDir 与 post-LLM TOCTOU `trackDiskWrite` 未捕获拒绝并已就地修复，8 套测试 109/109 + lint + dup + verify 全绿 ｜ 去向：none

## 抓法
对照 [`docs/contracts/security.md`](../../docs/contracts/security.md) 与 M3/M4 fail-closed 契约，静态审计 [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 中记忆读写路径（关联调研 [M1](../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md)）。

## 最早可拦截层
- 层：—

## 现象与现场证据
- [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) `:122-129` 定义：
  ```ts
  function readSafeUtf8(path: string): string {
    if (!existsSync(path)) return ''
    try { return readFileSync(path, 'utf8') } catch { return '' }
  }
  ```
- 该辅助函数既绕过 [`SafeBoundaryFs`](../../packages/dsh-smart-assistant/src/core/safety/fs.ts)（无软链越界校验），又把 `EACCES` / `EMFILE` / `EISDIR` 等所有读错统一折叠为 `''`（与文件不存在混淆）。
- 其返回值直接喂给 5 处写前/巩固路径：`:349`（`remember_preference` 冲突比对）、`:623`（`revise_memory`）、`:847-848` 与 `:901`（`consolidateSessionNow` 读回 `freshMemory` 后传入 `parseAndApplyConsolidation` 并直接 `atomicWriteFile(memoryPath, applied.nextMemory)`）。

## 根因（读码确认）
写路径复用了一个 fail-open 的裸 `node:fs` 读函数 `readSafeUtf8`，未区分 `absent`（可初始化）与 `unreadable` / `escaped`（必须中止写入）。

## 复现
1. 令 `<cabinetHome>/advisors/<seat>/MEMORY.md` 处于临时不可读状态（如 `chmod 000`）或指向越界软链。
2. 触发 `consolidateSessionNow`（或对不可读的 `USER.md` / `shared/MEMORY.md` 触发 `remember_preference`）。
3. `readSafeUtf8` 返回 `''`；巩固流将既有记忆视为空文档并尝试以新内容覆写整文件，`remember_preference` 跳过与原内容的同主题冲突检测。

## 修复方案（已选定方案 A）
- 方案 A（已选）：删除 `readSafeUtf8` 及 `brain-hooks.ts` 顶部裸 `node:fs` 导入，在 `brain-hooks.ts` 全部 5 处记忆读路径与 3 处回退写路径统一走 `SafeBoundaryFs`（`readText` / `writeText`），仅 `ok` 与 `absent` 允许继续，`escaped` / `unreadable` / `corrupt` fail-closed 拒绝写入或中止巩固；同步将 `brain-hooks.ts` 从 `checks/gates/raw-fs-imports.baseline.json` 摘除。
- 方案 B（未选）：将所有记忆读写并入 `MemoryWriteFacade`（改动面跨协调器锁语义，留待后续需要时推进）。

## 修好定义
- 值域：`USER.md` / `shared/MEMORY.md` / `advisors/<seat>/MEMORY.md` 在 `absent`（不存在）时仍可正常初始化写入；在 `unreadable`（如目录替代文件或 `chmod 000`）时 `remember_preference` / `revise_memory` 返回 `status: 'rejected'`、`consolidateSessionNow` 在 LLM 前中止或写前抛 `CabinetDomainError` 不覆写（见 `tests/host/brain-boundary-and-receipts.spec.ts`：`fails closed when protected memory files escape or are unreadable on remember_preference and revise_memory`、`aborts background consolidation without overwriting when advisor memory or USER.md escapes or is unreadable`）。
- 表示：文件本身为符号链接、父目录（`shared/` 或 `advisors/<seat>/`）为符号链接指向 `<cabinetHome>` 外部目标均被 `SafeBoundaryFs` 统一判为 `escaped` 并拒绝，不跟随链接读写外部文件（同上两例覆盖叶节点与父目录软链）。
- 时序：写前读错或软链越界失败后，既不修改外部目标文件、不清空原内存/磁盘记忆、不提前推进 `lastReflectedCount` 水位线，修复权限/移除软链后再次调用仍可正常写入与巩固（同上 `aborts background consolidation...` 校验水位线未推进且外部目标未改）。
- 相反证据：`rg` 核对 `tests/host/cabinet-host-and-roster.spec.ts`、`tests/host/ifc-taint-hardening.spec.ts`、`tests/host/dream-coordinator-and-facade.spec.ts` 中现有 `remember_preference` / `revise_memory` / `consolidateSessionNow` 测试均为合法目录与文件，全部保持全绿，无合同冲突；`checks/gates/raw-fs-imports.baseline.json` 需同步删去 `brain-hooks.ts` 存量豁免（合同赢：M3 棘轮只降不升）。
- 升维：已直接升维至 L1（删除绕过 `SafeBoundaryFs` 的 `readSafeUtf8` 及全部裸 `node:fs` 导入）并由 Gate 2（L2 `raw-fs-imports` 棘轮）永久锁死。
- L1重构：消灭 `brain-hooks.ts` 中绕过 `SafeBoundaryFs` 的 `readSafeUtf8` 及全部 `node:fs` 裸导入，使该文件永久退出 `raw-fs-imports.baseline.json` 豁免名单，并修复 `service.ts` `trackDiskWrite` 的未捕获拒绝路径。

## 修复关联
- 改动：`packages/dsh-smart-assistant/src/host/brain-hooks.ts`（删除 `readSafeUtf8` 与 `node:fs`/`node:path`，5 处读与 3 处回退写统一走 `openExistingBoundaryOrAbsent` + `SafeBoundaryFs`）、`packages/dsh-smart-assistant/src/host/service.ts`（修复 `trackDiskWrite` `void work.finally` 未捕获拒绝）、`checks/gates/raw-fs-imports.baseline.json`（摘除 `brain-hooks.ts`）。
- 回归：`tests/host/brain-boundary-and-receipts.spec.ts`（覆盖空文件初始化、叶/父软链、`chmod 000`、`USER.md` 越界与 post-LLM TOCTOU 软链置换）。
