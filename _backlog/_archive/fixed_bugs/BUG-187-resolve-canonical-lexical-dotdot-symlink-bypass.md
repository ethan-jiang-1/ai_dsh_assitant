---
status: 已修
severity: P0
opened: 2026-12-03
---

# BUG-187：`resolveCanonicalSync` 在 `realpathSync.native` 之前词法折叠 `..`，经 `<symlink>/../<secret>` 可同时穿透 `checkHardGuardSync`、`WriteApprover` 与 `TaintTracker`

> 严重级别：P0（安全围栏全层穿透 / 外部档可直接读写机密库与 `~/.ssh` 且零污点记录）｜发现：2026-12-03（Charter c1 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`paths.ts`](../../../packages/cabinet-core/src/ifc/paths.ts#L17-L34) 的 `resolveCanonicalSync` 先调用 Node `path.resolve()` 在词法层面折叠 `..` 片段，再执行 `realpathSync.native()`。当工作台内存在指向高敏子目录的符号链接 `link-conf-sub -> <dataDir>/shared/confidential/sub` 时，`<deskDir>/link-conf-sub/../board.txt` 被 `path.resolve` 词法折叠为 `<deskDir>/board.txt`，而 POSIX 内核与 DSH 真实 `fs-local` 从左到右逐段解析符号链接，实际读写 `<dataDir>/shared/confidential/board.txt`。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c1/probe-real-symlink-dotdot.ts`（基于真实 `mountCabinetRealHarness`）：

```sh
node --import tsx runtime/tmp/explore-c1/probe-real-symlink-dotdot.ts
```

实际输出：

```text
1. External read(link-conf-sub/../board.txt) isError: false
   content: [{"type":"text","text":"<path>.../dsh-home/cabinet/shared/confidential/board.txt</path>\n<type>file</type>\n<content>\n1: CONFIDENTIAL_SECRET_999\n..."}]
2. External write(link-conf-sub/../new-secret.txt) isError: false
   file on disk in confidentialDir: WRITTEN_OUTSIDE_DESK
3. External write(link-conf-sub/../../matters.json) isError: true
4. External taint after reading confidential: {
  untrustedInput: false,
  confidentialRead: false,
  untrustedSources: [],
  confidentialSources: []
}
```

`cabinet-external` 席位通过真实 `read` 与 `write` 工具成功读取机密文件并向 `shared/confidential/` 写入新文件，且 `WriteApprover` 自动放行、`TaintTracker` 的 `confidentialRead` 依然保持 `false`。

## 根因（读码确认）

[`paths.ts`](../../../packages/cabinet-core/src/ifc/paths.ts#L17-L34) 第 `18` 行：

```ts
const abs = isAbsolute(inputPath) ? resolve(inputPath) : resolve(baseDir, inputPath)
```

`path.resolve()` 在接触文件系统之前就将 `link-conf-sub/..` 消去，使 `checkHardGuardSync`（[`guard.ts`](../../../packages/cabinet-core/src/ifc/guard.ts#L228)）、`WriteApproverState.shouldAutoApprove`（[`write-approver.ts`](../../../packages/cabinet-core/src/ifc/write-approver.ts#L89)）、`runOfflineCalc`（[`calc.ts`](../../../packages/cabinet-core/src/ifc/calc.ts)）以及 `installIfcHooks` 的 `tools/post-execute` 标污（[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L463)）全部看到虚假的 `<deskDir>/...` 路径；而 DSH `fs-local` 保留含 `..` 路径直接交给内核按真实符号链接顺序解析。

## 复现

1. 在 `deskDir` 内放置符号链接 `link-conf-sub` 指向 `<dataDir>/shared/confidential/sub`（或 `~/.ssh/sub`、`<dshHome>/sessions`）。
2. 以 `cabinet-external` 席位调用 `read({ file_path: 'link-conf-sub/../board.txt' })` 与 `write({ file_path: 'link-conf-sub/../new-secret.txt', content: 'WRITTEN_OUTSIDE_DESK' })`。
3. 观察两者均 `isError: false`，机密区出现新文件且 `taint.effective()` 仍为 `confidentialRead: false`。

## 修复方案（候选，未选定）

- **方案 A（`resolveCanonicalSync` 改为从左到右逐段物理规范化）**：
  - 不使用 `path.resolve` 预先折叠 `.`/`..`，而是从根目录或规范化 `baseDir` 出发逐段遍历：遇 `.` 跳过、遇 `..` 对已规范化的当前路径取 `dirname`、普通段拼接后立即尝试 `realpathSync.native`，把符号链接展开后再处理后续 `..`；进入不存在的后缀片段后若还出现 `..`，保守拒止或严格校验剩余片段不跨出目标边界。
  - **代价**：精确匹配 POSIX 内核解析语义，一处修复同时封死 `guard`、`write-approver`、`calc` 与 `ifc-hooks`。
- **方案 B（方案 A 叠加在 `checkHardGuardSync` 中拒绝穿过符号链接后带 `..` 的路径）**：
  - 在逐段解析的基础上，只要路径中在任意符号链接段之后出现 `..` 就直接硬拒。
  - **代价**：连合法的 `<desk_internal_symlink>/../desk_file.txt` 也会被拒，但消除悬空符号链接组合 `..` 的一切二义性。

## 修好定义

1. `allowed/sym/../outside`、`sym/../../secret` 以及悬空符号链接后接 `..` 在全部围栏与工具检查前解析为真实规范路径；
2. 合法目录内相对访问行为保持正常。

## 验收证据

- [paths.ts](../../../packages/cabinet-core/src/ifc/paths.ts): 逐段展开符号链接并在真实宿主目标基础上解析 `..` 与剩余段。
- [security-tool-matrix.spec.ts](../../../tests/host/security-tool-matrix.spec.ts): 新增 BUG-187 符号链接接 `..` 越权读写与 grep 拦截实测。
