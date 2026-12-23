---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-998：`cabinet-panel.tsx` `saveFile` 丢弃服务端返回的 `sha256` 且在途键入会被无条件清空

> 严重级别：P1（并发编辑丢弃新键入文字；保存后重拉失败则回退到保存前旧 SHA，导致下次保存误撞 `409`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Cabinet）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
异步保存路径审计（`api.ts:410-412`、`cabinet-panel.tsx:302-308,961-976` vs `brain-routes.ts:116`）。

## 现象与现场证据
- `brain-routes.ts:116` 返回 `{ ok: true, key, sha256 }`，但 `api.ts:411` 用 `.then(() => undefined)` 丢弃了返回值。
- `cabinet-panel.tsx:966-967` 多发一次 `readFile` 并在失败时 `const nextSha = r?.sha256 ?? savedSha`（回退为**保存前**旧 SHA）。
- 970 行 `applyFile(..., false)` / `panelDrafts.files.delete(saveKey)` 无条件清除在途期间用户新输入的草稿。

## 根因（读码确认）
客户端丢弃权威写入响应 SHA，且清理草稿时未比对当前草稿是否仍等于提交的 `saveContent`。

## 复现
1. 在幕僚面板编辑 `SOUL.md` 点保存，在 `saveFile`/`readFile` 完成前继续打字并切换页签 → 新打字内容丢失。
2. 若保存后冗余 `readFile` 瞬时失败，`savedSha` 滞留旧值，下次保存对自己刚写入的文件报假 `409 file_modified`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`store.saveFile` 直接透传 `{ key, sha256 }` 移除冗余 `readFile`，且仅当 `panelDrafts.files.get(saveKey) === saveContent` 时删除草稿。（代价：少一次 RTT、零丢稿。）
- 方案 B：保存中禁用 `<textarea>` 并仍返回 `sha256`。（代价：略降交互流畅度。）

## 修好定义
- 值域：`saveFile` 保存后保留服务端返回 `sha256`（缺失时回读 `store.readFile(saveKey)`，仍缺失保留 `savedSha` 绝不清为 `undefined`），二次保存携带最新 `expectedSha256`；且切走文件后旧文件 409 不污染当前文件冲突态（`tests/client/ui-risk-and-concurrency-invariants.spec.ts` BUG-998）。
- 表示：以 `fileKeyRef.current === saveKey` 护栏冲突标记，保留在途新增键入不被覆盖。
- 时序：连续两次保存与切档并发 409 均保持状态一致。
- 相反证据：既有 `cabinet-panels-runtime.spec.ts` 全绿。
