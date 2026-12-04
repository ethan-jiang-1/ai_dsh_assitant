---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-369：`verify_deliverable` 对相对路径与目录软链用 `process.cwd()` 做 `lstatSync`，绕过 BUG-287 软链拦截

> 严重级别：P1（相对路径软链交付物与目录软链绕过沙箱边界检查）｜发现：2026-12-05（Charter 3 源码审计 + `tsx` 复现探针）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L178-L199)
- 跑过：`pnpm exec tsx runtime/tmp/scratch/charter-3/repro-verify-tool.ts` 与 `pnpm exec tsx runtime/tmp/scratch/charter-3/repro-extra.ts`
- 看到输出：
  - Case 1（传入相对路径符号链接文件 `deliverables/rel-symlink-test/link.md`）：`verify_deliverable` 返回 `{"ok": true, "filePath": ".../deliverables/real-target/secret-note.md", ...}`；
  - Case 2（传入相对路径符号链接目录 `deliverables/sym-dir`）：`verify_deliverable` 返回 `{"ok": true, "filePath": ".../deliverables/real-target/README.md", ...}`。

## 根因（读码确认）
`verify-tool.ts:178` 先基于会话 `cwd` 计算了已解引用符号链接的 `canonicalFile = resolveCanonicalSync(file_path, cwd)`，随后第 181、183、188-190 行却把未经拼接 `cwd` 的原始 `file_path` 直接传给 `lstatSync(file_path)` 与 `existsSync(rawReadme)`。当模型按常规传入相对路径时，Node 在宿主机 `process.cwd()`（仓库根目录）而非会话 `cwd` 查找 `file_path`：`requestedDir` 与 `existsSync(rawReadme)` 均为 `false`，`readmeLinkStat` 退回执行 `lstatSync(targetFile)`（而 `targetFile` 来自已解引用的 `canonicalFile`），`isSymbolicLink()` 恒为 `false`，使相对路径文件软链与目录软链全部绕过拦截。若 `process.cwd()` 巧合存在同名文件，还会错检错误目录树。

## 复现
1. 在会话工作台 `<deskDir>/deliverables/` 下创建指向同工作台或授权目录内其他路径的相对软链文件 `rel-symlink-test/link.md` 或软链目录 `sym-dir`。
2. 以相对路径调用 `verify_deliverable({ file_path: 'deliverables/rel-symlink-test/link.md' })` 或 `file_path: 'deliverables/sym-dir'`。
3. 观察到工具绕过 BUG-287 软链拦截并返回 `ok: true`。

## 修复方案（候选，未选定）
- 方案 A：先将 `file_path` 按会话 `cwd` 词法拼接为绝对路径 `lexicalTarget = isAbsolute(file_path) ? resolve(file_path) : resolve(cwd, file_path)`，再对其本身及目录模式下的 `join(lexicalTarget, 'README.md')` 直接调用 `lstatSync(..., { throwIfNoEntry: false })`（不先经 `existsSync` 过滤悬空软链），并沿工作台/授权根之下的每一级子段检查 `isSymbolicLink()`。（代价：彻底封堵文件软链与中间目录软链，需注意跳过 macOS `/var -> /private/var` 等根之上系统软链。）
- 方案 B：在计算 `canonicalFile` 前基于 `lexicalTarget`（`resolve(cwd, file_path)`）完成文件与目录 `README.md` 的 `lstatSync` 检查并拒绝符号链接。（代价：改动极小，但若中间父目录为工作区内软链且未逐段检视仍可能漏过父级软链。）

## 修好定义

- verify_deliverable 严格以会话工作区 cwd 与 realpath 解析相对路径和目录中间软链，禁止回落 process.cwd()。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 2）
- 关联验证套件：[real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
