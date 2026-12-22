---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-939：cabinet-panel.tsx 人设编辑器在磁盘已更新为 v2 时保留 v1 草稿却静默把 savedSha 改为 sha256(v2)

> 严重级别：P1（乐观并发失效 / 静默覆写）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx:311-330,949`。

## 现象与现场证据
- 源码 `cabinet-panel.tsx:319-329`：存在未保存草稿 `cached` 且 `cached.base !== r.content` 时，弹 warn 提示却无条件执行 `setSavedSha(r.sha256)`，且未置 `setFileConflict(true)`。
- 第 949 行点击「保存人设」携带新 `savedSha`（`sha256(v2)`），直接绕过后端 409 并把 `v2` 覆盖回 `v1` 草稿。

## 根因（读码确认）
- 混淆了“最新磁盘 SHA”与“当前草稿基线 SHA”。

## 复现
1. 基于 `v1` 编辑 `SOUL.md` 未保存切走；外部将磁盘改为 `v2`；切回人设编辑器后点击「保存人设」。
2. 确认不触发 409 冲突，`v2` 被静默覆盖。

## 修复方案（候选，未选定）
- 方案 A：保留 `cached.baseSha` 作为提交的 `expectedSha256`，并在 `cached.base !== r.content` 时显式进入 `fileConflict: true` 态供用户对比或强制覆盖（代价：需在草稿缓存多存一个 `baseSha`）。
- 方案 B：在检测到变更时不更新 `savedSha` 直到用户点放弃修改或确认覆盖（代价：若旧版本未存 `baseSha` 仍需从首读保存）。

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-939` — 验证 v1 草稿切走 -> 磁盘变 v2 -> 切回见冲突提示 -> 保存与二次编辑后保存均携带 `sha-v1`。
- 表示：同上 `it()`。
- 时序：覆盖切回重挂载与 409 后二次编辑。
- 相反证据：磁盘未变动重挂载正常沿用基线 SHA 保存。
