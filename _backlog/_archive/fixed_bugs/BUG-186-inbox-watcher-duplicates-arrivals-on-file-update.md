---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-186：`DeskInboxWatcher` 在收件箱文件被修改/追加时产生重复的 `'new'` 到达记录

> 严重级别：P2（界面重复提示与重复派单风险）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`inbox-watcher.ts`](../../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts#L192-L208) 的 `recordFileIfNew` 按 `${fileName}:${st.size}:${Math.floor(st.mtimeMs)}` 计算哈希作为 `arrivals` 的 Map 键，却未按 `relativePath`（即 `inbox/${fileName}`）合并或覆盖旧的 `'new'` 条目。当用户或外部工具分两次写入同一收件箱文件（或保存修改同一文件）时，内存队列与桌面 Dock 会同时残留多条指向同一文件的 `'new'` 到达记录。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch1.ts`（`TEST 6B`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch1.ts
```

实际输出：

```text
6B arrivals for updated report.csv: [
  { id: 'inb-08393974eca347', fileName: 'report.csv', sizeBytes: 8 },
  { id: 'inb-e6748a6bef8d58', fileName: 'report.csv', sizeBytes: 4 }
]
```

同一个 `inbox/report.csv` 文件在一次更新后产生了两条并存的 `status: 'new'` 记录。

## 根因（读码确认）

[`inbox-watcher.ts`](../../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts#L192-L208) 中，`recordFileIfNew` 仅用 `seenFingerprints` 去重完全相同的 `(fileName, size, mtimeMs)` 三元组，并将 `id = inb-${sha256(fingerprint).slice(0, 14)}` 直接 `this.arrivals.set(id, ...)`，既未清理同一 `relativePath` 先前尚未处理的 `'new'` 记录，也未考虑同一个文件被覆盖保存后的语义去重。

## 复现

1. 在干净工作台启动 `DeskInboxWatcher`。
2. 写入 `inbox/report.csv`（4 字节）并触发扫描（`scanNow()` 或等待 500ms 防抖）。
3. 追加或改写同一文件 `inbox/report.csv`（8 字节）并再次触发扫描。
4. 调用 `getNewArrivals()`，观察返回数组中包含两条 `fileName === 'report.csv'` 的 `'new'` 记录（`sizeBytes` 分别为 `8` 与 `4`）。

## 修复方案（候选，未选定）

- **方案 A（写入前清理同 `relativePath` 的既有 `'new'` 记录）**：
  - 在 `recordFileIfNew` 插入新记录前，遍历 `this.arrivals` 删除任何 `entry.relativePath === relativePath && entry.status === 'new'` 的旧条目（保留已 `'dispatched'` 或 `'dismissed'` 的历史记录，或对已被 dismiss 的同一路径在新版本写入时重新生成一条新的 `'new'` 提醒）。
  - **代价**：改动极小且保留 `id` 不可碰撞属性（`BUG-157`）与已派单审计历史。
- **方案 B（`this.arrivals` 直接按 `relativePath` 为键存储当前态，并记录最新版本 `id`）**：
  - **代价**：同一文件若刚派单后又被新内容覆盖，状态字段需要明确重置/保留历史语义，不如方案 A 清晰。

## 修好定义

1. 同一 `relativePath` 文件更新/追加内容时仅保留一条最新 `'new'` 到达记录；
2. 已 `dismiss` / `dispatched` 历史记录与不同文件名到达互不干扰。

## 验收证据

- [inbox-watcher.ts](../../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts): 入队前清理同 `relativePath` 的既有 `'new'` 到达记录。
- [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts): 新增 BUG-186 同文件覆盖去重单测。
