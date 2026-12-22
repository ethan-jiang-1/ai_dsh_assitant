---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-938：memory-hub-panel.tsx 捕获 draftShas[key] = "" 永久禁用 409 file_modified 乐观并发校验

> 严重级别：P1（乐观并发失效 / 丢写覆写）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `src/client/panels/memory-hub-panel.tsx:254,294,316,336`、`src/client/contract/api.ts:411` 与 `src/host/routes/brain-routes.ts:71,487`。

## 现象与现场证据
- 源码 `memory-hub-panel.tsx:294,316`：`setDraftShas(prev => ({ ...prev, [target]: shas?.[target] ?? '' }))`。
- 读取时 `draftShas[key] ?? shas?.[key]` 因 `''` 非 nullish，即使后续 `loadAll()` 拉回真实 SHA 仍永久返回 `''`。
- 后端 `brain-routes.ts:71,487` 把空串 `expectedSha256: ""` 当作 `undefined`，完全跳过 409 冲突检测。

## 根因（读码确认）
- 用空字符串 `""` 充当缺失 SHA 的哨兵值，配合 `??` 遮蔽了真实 SHA，且后端对传入空串未 fail-closed。

## 复现
1. 在 `shas[key]` 尚未就绪时打开行内或源码编辑，`draftShas[key]` 被设为 `""`。
2. 外部修改磁盘文件后点击保存，确认请求携带 `expectedSha256: ""` 并静默覆写磁盘新版本。

## 修复方案（候选，未选定）
- 方案 A：前端仅在 `shas?.[key]` 非空时写入 `draftShas`（否则保持 `undefined` 且禁止保存），同时后端对显式传入但为空串的 `expectedSha256` 返回 400（代价：极小）。
- 方案 B：仅修前端空串判断为 `draftShas[key] || shas?.[key]`（代价：后端空串语义仍脆弱）。
