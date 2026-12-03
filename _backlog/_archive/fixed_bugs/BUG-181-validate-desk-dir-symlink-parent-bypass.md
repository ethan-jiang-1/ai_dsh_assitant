---
status: 已修
severity: P0
opened: 2026-12-03
---

# BUG-181：`validateDeskDir` 对不存在目录未逐级解析符号链接祖先，可绕过路径围栏把 `shared/confidential/` 或 `~/.ssh/` 设为工作台

> 严重级别：P0（安全边界绕过 / 机密库与凭据目录暴露为可写工作台）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`store.ts`](../../../packages/cabinet-core/src/roster/store.ts#L304-L416) 的 `canonicalOrResolved` 对尚不存在的路径直接 `catch` 回退到未解析符号链接的 `path.resolve(abs)`，导致传入 `<symlink_to_confidential>/new-desk-sub` 或 `<symlink_to_ssh>/new-desk-sub` 时通过 `validateDeskDir` 校验。随后 `POST /api/cabinet.desk`（`relocate`）执行 `mkdirSync(host.deskDir, { recursive: true })` 并在 `<cabinetHome>/shared/confidential/new-desk-sub` 或 `~/.ssh/new-desk-sub` 内写入 `.cabinet-desk` 且将所有席位（含 `cabinet-external`）切换过去。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch2.ts`（`TEST B`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch2.ts
```

实际输出：

```text
=== TEST B: validateDeskDir & /api/cabinet.desk symlinked parent bypass ===
validateDeskDir(symlink-to-confidential/new-desk-sub): {
  ok: true,
  canonicalPath: '/Users/bowhead/ai_dsh_assitant/runtime/tmp/explore-c2/tb/link-to-conf/new-desk-sub',
  warnings: []
}
validateDeskDir(symlink-to-ssh/new-desk-sub): {
  ok: true,
  canonicalPath: '/Users/bowhead/ai_dsh_assitant/runtime/tmp/explore-c2/tb/link-to-ssh/new-desk-sub',
  warnings: []
}
POST /api/cabinet.desk relocate status: 200 { ... }
Marker created inside confidential vault?: true
```

## 根因（读码确认）

1. [`store.ts`](../../../packages/cabinet-core/src/roster/store.ts#L304-L311) 的 `canonicalOrResolved` 仅对完整目标路径调用一次 `realpathSync.native(abs)`；当末级子目录尚不存在（`ENOENT`）时，直接 `return abs`，完全未向上递归解析父目录中的符号链接。
2. 附带缺陷：[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1700-L1704)（`rotateSeat`）与 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1801-L1805)（`runRelocateDeskDir`）调用 `validateDeskDir` 时均未传 `dataDir: host.dataDir`，当用户通过 `cabinet-host.dataDir` 覆盖默认 `<dshHome>/cabinet` 时，连常规祖先防线也会脱靶。

## 复现

1. 建立符号链接 `link-to-conf -> <cabinetHome>/shared/confidential`（或 `link-to-ssh -> ~/.ssh`）。
2. 调用 `POST /api/cabinet.desk`（`{ action: 'relocate', deskDir: '<parent>/link-to-conf/new-desk-sub' }`）或直接调用 `validateDeskDir`。
3. 观察返回 HTTP 200，`shared/confidential/new-desk-sub/.cabinet-desk` 被创建，且全体席位工作目录切换至机密区。

## 修复方案（候选，未选定）

- **方案 A（`canonicalOrResolved` 向上寻找最近存在祖先做 `realpathSync.native` + 补齐 `dataDir`）**：
  - 在 `canonicalOrResolved` 中循环 `dirname()` 直到找到存在的最近祖先节点执行 `realpathSync.native`，再把未创建的后缀片段拼接回来；同时在 `roster-bridge.ts` 两处调用补传 `dataDir: host.dataDir`。
  - **代价**：纯路径语义修复，零额外系统限制（兼容 macOS `/tmp -> /private/tmp` 等系统根链接），只增加若干次 `realpathSync.native` 调用。
- **方案 B（`validateDeskDir` 中同时禁止路径末级以下包含用户自建符号链接片段）**：
  - 在方案 A 基础上，对相对于 `cabinetHome`/`userHome` 下的符号链接中间片段直接拒绝。
  - **代价**：需要区分系统级目录链接（如 macOS `/var`、`/tmp`）与用户恶意链接，误拒正常挂载卷的风险更高。

## 修好定义

1. 不存在子路径若其符号链接祖先指向 `<dshHome>`、`<cabinetHome>` 或 `~/.ssh`，`validateDeskDir` 必须拒绝并返回 `forbidden_root`；
2. 席位轮转与工作台搬家校验统一传入活跃 `host.dataDir`。

## 验收证据

- [store.ts](../../../packages/cabinet-core/src/roster/store.ts) · [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): 使用 `resolveCanonicalSync` 并向 `validateDeskDir` 传递 `dataDir: host.dataDir`。
- [roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts): 新增符号链接祖先逃逸及合法工作台回归用例。
