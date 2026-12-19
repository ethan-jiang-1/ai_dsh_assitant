---
status: 修复就绪
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-694：macOS /var 符号链接前缀下 fenced deliverable 与 cabinet_calc 软链拦截失效，SafeBoundaryFs.readText 亦放行根内目录软链

> 严重级别：P1（目录软链可绕过交付物校验、离线计算器与安全边界 FS 保护）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：在 macOS `/var` 符号链接前缀下用 tsx 临时脚本构造目录软链，实跑 `SafeBoundaryFs.readText`、`resolveAndReadFencedDeliverableTarget` 与 `runOfflineCalc` 三处均放行软链读取。

## 现象与现场证据
- 读码检查 [host-fs-gateway.ts](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L66-L85)、[calc.ts](../../packages/dsh-smart-assistant/src/core/ifc/calc.ts#L544-L557) 与 [fs.ts](../../packages/dsh-smart-assistant/src/core/safety/fs.ts#L167-L182)。
- 实跑 PoC（`P25a_sbfs_parent_symlink`）：`SafeBoundaryFs.readText("linkdir/secret.txt")` 返回 `{ kind: "ok", value: "INSIDE_TARGET" }`。
- 实跑 PoC（`P25b_fenced_symlink_bypass`）：macOS `/var/folders/.../desk25` 下传 `/private/var/folders/.../desk25/linksub/target.md`，`resolveAndReadFencedDeliverableTarget` 返回 `{ deskIsSymlinked: true, ok: true }`。
- 实跑 PoC（`P25c_calc_var_symlink_bypass`）：macOS `/var/folders/.../desk25` 下调用 `runOfflineCalc("return readText(\"linksub/target.md\")", [desk25], desk25)` 返回 `{ cwdIsSymlinked: true, ok: true, result: "SECRET_VIA_SYMLINK_DIR" }`。

## 根因（读码确认）
- 三处中间软链检查混用了词法路径与 `realpathSync` 路径，macOS `/var -> /private/var` 导致 `relative(root, path)` 以 `..` 开头从而跳过逐段 `lstatSync`；`SafeBoundaryFs.resolveInside` 仅对 `dirname` 执行 `realpathSync`，未像 `writeText` 那样逐段拒绝根内目录软链。

## 复现
1. 在 macOS `/var/folders/...` 目录下建 `sub/target.md` 与 `linksub -> sub`。
2. 分别调用 `SafeBoundaryFs.readText("linksub/target.md")`、`resolveAndReadFencedDeliverableTarget`（传 `/private/var/...` 路径）与 `runOfflineCalc("return readText(\"linksub/target.md\")", [desk], desk)`，观察全部放行读出。

## 修复方案（候选，未选定）
- 方案 A：抽公共函数 `assertNoSymlinkSegmentsBelowRoot(rootCanonical, rawTarget, cwd)` 对齐宿主机根前缀别名后逐段 `lstatSync`，统一替换三处实现（代价：需兼容 Windows 大小写折叠）。
- 方案 B：在 `SafeBoundaryFs.resolveInside` 直接复用 `writeText` 的逐段 `lstatSync` 校验（代价：每次读多若干微秒级系统调用）。

## 修好定义

1. macOS /var -> /private/var 前缀下（或以其他等价 symlink 别名传入），SafeBoundaryFs.readText 拒绝根内父目录软链，resolveAndReadFencedDeliverableTarget 与 runOfflineCalc 的逐段软链检查均不再被跳过；
2. 合法常见路径（无根内软链段）继续可读；
3. 回归测试覆盖三处入口与 symlink 别名场景。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/paths.ts` 新增 `findSymlinkBelowRoot`（兼容 `/var` ⇄ `/private/var` 别名，按 canonical root 对齐逐段 lstat）；`src/host/host-fs-gateway.ts` `findSymlinkSegment` 以 canonical root 调 helper；`src/core/ifc/calc.ts` `readText` 同；`src/core/safety/fs.ts` `resolveInside` 在 `containedDirectory(dirname)` 前逐段拒绝根内父软链。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-694：安全边界 FS / fenced deliverable / cabinet_calc 三入口（含 alias 场景）；合法无软链读取仍通过。
