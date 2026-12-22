---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-938：memory-hub-panel.tsx 捕获 draftShas[key] = "" 永久禁用 409 file_modified 乐观并发校验

> 严重级别：P1（乐观并发失效 / 丢写覆写）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-938/940` — 覆盖初始空 sha256 -> 重载真实 sha -> 保存保持新文本 -> 跨卸载保留 rawKey/draftShas 触发 409。
- 表示：`tests/host/coordinator-failure-matrix.spec.ts` 验证 `expectedSha256` 为 `""`、`"   "`、`null`、`123` 均返回 400。
- 时序：`saveWithUndo` 回调移至 `await loadAll()` 之后消除陈旧闭包竞态。
- 相反证据：省略 `expectedSha256`（`undefined`）仍保持兼容。
