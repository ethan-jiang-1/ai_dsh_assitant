---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-182：`POST /api/cabinet.memory-proposal` 与 `POST /api/cabinet.commitments` 绕过 `SafeBoundaryFs`，可读写 `<cabinetHome>` 外任意符号链接目标

> 严重级别：P1（安全边界绕过 / 任意文件读写）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L944-L980) 的 `handleMemoryProposal` 与 [`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1212-L1232) 的 `handleCommitments` 未像 `handleFile` / `handleConflict` 那样通过 `SafeBoundaryFs`（`openBrainBoundary` + `readBrainFile` / `writeBrainFile`）访问磁盘，而是直接使用 `join(host.dataDir, ...)` 配合裸 `readFileSync` / `atomicWriteFileSync`，当 `<dataDir>/USER.md` 或 `<dataDir>/shared` 为符号链接时直接穿透边界读写外部文件。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch1.ts`（`TEST 2`）与 `runtime/tmp/explore-c2/repro-batch2.ts`（`TEST A`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch1.ts
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch2.ts
```

实际输出：

```text
GET /api/cabinet.file through symlinked shared/: 403 {"ok":false,"error":"shared resolves outside cabinet data directory, which this workspace refuses"}
POST /api/cabinet.commitments (cancel) through symlinked shared/: 200
outside commitments.md after cancel:
- [-] `cm-ext` 外部秘密承诺 ...

GET /api/cabinet.file?key=USER.md: 403
POST /api/cabinet.memory-proposal (confirm): 200 {
  ok: true,
  proposal: { ..., previousLine: '- **TestRule**：original' }
}
```

`GET /api/cabinet.file` 正确返回 `403`，但同一批符号链接在 `POST /api/cabinet.memory-proposal`（泄露外部文件旧行到 `previousLine` 并覆盖外部文件）与 `POST /api/cabinet.commitments`（返回 200 并改写 `<dataDir>/shared` 指向的外部 `commitments.md`）均穿透成功。

## 根因（读码确认）

1. [`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L944-L980) `handleMemoryProposal` 在 `confirm` 和 `revert` 分支直接拼接 `join(host.dataDir, target.targetFile)` 后调用 `existsSync` / `readFileSync` / `atomicWriteFileSync`，绕过了 `SafeBoundaryFs` 的 `realpath` 祖先与符号链接校验。
2. [`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1212-L1232) `handleCommitments` 同样直接拼接 `join(host.dataDir, 'shared', 'commitments.md')` 并裸调用 `readFileSync` / `atomicWriteFileSync`。

## 复现

1. 将 `<dataDir>/USER.md` 软链至 `<dataDir>` 外的文本文件（含 `- **TestRule**：original`），或将 `<dataDir>/shared` 软链至外部目录。
2. 对对应待审提案调用 `POST /api/cabinet.memory-proposal`（`action: 'confirm'` / `'revert'`），或对外部 `commitments.md` 中存在条目调用 `POST /api/cabinet.commitments`（`action: 'cancel'`）。
3. 观察接口返回 `200`，外部文件被读取（`previousLine` 回显）或被原地覆写，而 `GET /api/cabinet.file` 同一目标返回 `403`。

## 修复方案（候选，未选定）

- **方案 A（统一经 `openBrainBoundary` + `readBrainFile` / `writeBrainFile` 读写）**：
  - 将 `handleMemoryProposal` 与 `handleCommitments` 的磁盘读写全量切换至 `openBrainBoundary(host.dataDir)` 与 `readBrainFile` / `writeBrainFile`（与 `handleFile`、`handleConflict` 完全一致），并捕获边界异常返回 `403`。
  - **代价**：改动集中且复用现有 `SafeBoundaryFs` 契约，注意 `writeBrainFile` 的 `200` 行上限是否适用于 `commitments.md`（若 `commitments.md` 无 200 行限制应改用 `SafeBoundaryFs.open(host.dataDir)` 下的受控原子写而非强制套用 `MEMORY.md` 行数门）。
- **方案 B（在 `SafeBoundaryFs` 提供通用 `writeScopedText` 并由路由层强制经过）**：
  - 为 `SafeBoundaryFs` 增加不绑定 200 行上限的安全原子写原语供 `USER.md` / `commitments.md` 复用，同时让 `handleMemoryProposal`、`handleCommitments` 与 `handleConflict` 统一调用。
  - **代价**：在 `cabinet-core/src/safety` 或 `brain` 新增一个小辅助函数，职责边界比直接复用 `memory-guard` 更清晰。

## 修好定义

1. `USER.md` / `shared/MEMORY.md` / `shared/commitments.md` 为指向边界外文件的符号链接时，确认/撤回/延期/作废/改口径均被拦截并返错（不改写外部目标）；
2. 正常实体文件操作行为与返回完全不变。

## 验收证据

- [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts): 将 `handleMemoryProposal`（`confirm`、`revert`）与 `handleCommitments` 改走 `openBrainBoundary` + `readBrainFile` / `writeBrainFile`（`SafeBoundaryFs`）。
- [route-invariants-matrix.spec.ts](../../../tests/host/route-invariants-matrix.spec.ts): 新增 BUG-182 符号链接逃逸拒止与正常路径往返测试。
