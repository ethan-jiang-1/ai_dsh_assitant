---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-157：`DeskInboxWatcher` 用文件名明文 base64url 前 14 字符作 ID 致同前缀文件碰撞永久丢失，且实时监听接收越界符号链接

> 严重级别：P1（收件箱文件静默丢失与符号链接越界摄入）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
高管将多份文件按日期前缀（`2026-12-02-*`）或同类中文前缀（`2026年第四季度*`）批量拖入 `<deskDir>/inbox/` 是最常见场景。实测表明 `DeskInboxWatcher` 对明文指纹直接做 `base64url` 后截断前 14 字符当主键（仅保留 10.5 字节，即约 10 个 ASCII 或 3.5 个汉字），导致共享前缀的文件全部碰撞到同一 `id` 互相覆盖且永久不再入队；同时实时 `fs.watch` 路径使用 `statSync` 会将指向工作台外的符号链接摄入为收件箱文件。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-05-inbox-watcher.ts` 实测输出：

1. **同前缀文件 ID 碰撞永久丢件**：
   - 投递 4 个正常文件：`2026年第四季度财务报表.xlsx`、`2026年第四季度销售汇总.xlsx`、`2026-12-02-report-a.csv`、`2026-12-02-report-b.csv`；
   - `watcher.getNewArrivals()` 仅返回 **2 条**：`inb-MjAyNi0xMi0wMi`（`report-b.csv`）与 `inb-MjAyNuW5tOesrO`（`销售汇总.xlsx`），其余 2 份文件被覆盖丢失；
   - 再次调用 `watcher.scanNow(false)` 仍返回 **2 条**，因为被覆盖文件的指纹已记入 `seenFingerprints`，永远无法重新入队。
2. **实时 `fs.watch` 绕过符号链接过滤**：
   - 在 `inbox/` 创建指向外部文件的符号链接 `leak.csv -> ../outside.csv`，实时监听产出有效记录：`{ id: 'inb-bGVhay5jc3Y6OT', fileName: 'leak.csv', relativePath: 'inbox/leak.csv', sizeBytes: 9, status: 'new' }`。

## 根因（读码确认）

1. [inbox-watcher.ts:190-197](../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts#L190-L197)：`const id = \`inb-${Buffer.from(fingerprint).toString('base64url').slice(0, 14)}\`` 直接编码明文指纹并截断前 14 字符，未经过哈希散列，造成高频前缀碰撞并在 `this.arrivals.set(id, ...)` 中覆写前一条到达记录。
2. [inbox-watcher.ts:185-189](../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts#L185-L189)：`recordFileIfNew` 调用 `statSync(full)` 而非 `lstatSync(full)`，在 `fs.watch` 回调路径跟随符号链接。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-05-inbox-watcher.ts`。
2. 观察向 `inbox/` 写入 4 个同前缀文件后，`getNewArrivals()` 与二次 `scanNow()` 均只剩 2 条。
3. 观察在 `inbox/` 创建指向外部文件的符号链接后，`watcher2` 经 `fs.watch` 将其登记为新到达文件。

## 修复方案（选定）

- **方案 A（推荐）**：将 `id` 改为 `inb-${createHash('sha256').update(fingerprint).digest('base64url').slice(0, 14)}` 彻底消除前缀碰撞；同时在 `recordFileIfNew` 改用 `lstatSync(full)` 并拒绝 `st.isSymbolicLink() || !st.isFile()`。代价：无。
- **方案 B**：按 `fileName` 的 SHA-256 做 `arrivals` 主键（同文件名更新时原地刷新，不同文件名永不碰撞），并改用 `lstatSync`。代价：同文件名覆盖场景的去重语义需与 `seenFingerprints` 同步对齐。

## 修好定义

1. 到达记录 id 由指纹的 SHA-256 摘要生成（仍稳定、仍短），同前缀文件不再互相覆盖。
2. 收件箱里的符号链接一律忽略（`lstat` 判定 + 不跟随），`fs.watch` 与全量扫描两条路径一致。
3. 测试：同前缀两份文件 → 两条到达、两个不同 id；指向收件箱外的符号链接 → 零到达。

## 验收证据

- 代码：`inbox-watcher.ts` 的 id 改为 `sha256(fingerprint)` 前 14 位；`statSync` 换 `lstatSync` 并跳过符号链接。
- 单测：`tests/host/bug-157-inbox-watcher.spec.ts` 两条用例（同前缀不碰撞、符号链接零到达）。
