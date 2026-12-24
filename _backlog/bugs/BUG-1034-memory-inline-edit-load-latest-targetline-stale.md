---
status: 排查中
severity: P1
opened: 2026-12-25
source: audit
classes: [M7, M9, M8]
---

# BUG-1034：Memory Hub 行内编辑「载入最新」只换 SHA、不重锚 `targetLine`，之后每次保存都 409 `target_missing`

> 严重级别：P1（BUG-997 的「永久 409」在行内编辑路径被改成「永久 target_missing 409」：按提示点「载入最新」→ 再保存 → 又 409 → 再点「载入最新」…，只能取消编辑重来）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜状态：排查中

## 抓法
读码串起 BUG-997 修复后 `loadLatestForConflict` 的 `inlineEdit` 分支与 `saveInlineLine` 的 `rawTarget`；再用组件探针复现完整 409 → 载入最新 → 409 循环。

## 现象与现场证据
```
PROBE-B second payload: {"action":"edit","targetFile":"USER.md","targetLine":"- Pref V1","bullet":"Pref V1 local","expectedSha256":"sha-v2"}
PROBE-B third payload: {"action":"edit","targetFile":"USER.md","targetLine":"- Pref V1","bullet":"Pref V1 local","expectedSha256":"sha-v2"}
 ✓ ... PROBE-B: inline edit 409 + Load latest updates sha but not targetLine -> target_missing loop
```

探针：初始 `USER.md = "- Pref V1\n"`、sha `sha-v1`；打开行内编辑改 `Pref V1 local`；外部把磁盘改成 `"- Pref V2 external\n"`、sha `sha-v2`；保存→409 `file_modified`→点 toast「载入最新」→出现「已更新文件基线版本并保留你的未保存草稿」→再保存：payload 的 `expectedSha256` 已变 `sha-v2`，但 `targetLine` 仍是 `"- Pref V1"`；mock host 返回 409 `target_missing` → toast 再次给出「载入最新」→ 第三次仍发同一旧 `targetLine`。

## 根因（读码确认）
`client/panels/memory-hub-panel.tsx:169-197` 的 `loadLatestForConflict` 在 `inlineEdit` 分支只在 `value === original` 时清掉 inlineEdit，否则只置 `preservedDirty`；`inlineEdit.rawTarget`（`- ${item.rawText}`）与 `original` 永远是打开编辑器时的旧值。`:423-447` 的 `saveInlineLine` 发送旧 `rawTarget`。host `core/dream/clean-and-patch.ts:522-541` 的 `findTargetIndices` 在新正文里找不到旧行 → `host/memory-write-facade.ts:538-545` 返回 409 `target_missing`；`:290-293` 的 `runMemoryMutation` 任何 409 都弹同一「载入最新」action，而该 action 不会修 `rawTarget` → 循环。

## 复现
1. Memory Hub →「关于你」点某条「改」（行内编辑），把值改掉但先不保存。
2. 外部（另一个标签页/编辑器/DREAM）把该条改写为另一句并改掉文件。
3. 点保存 → 409「文件已被外部修改…」→ 点「载入最新」→ 提示「已更新文件基线版本并保留你的未保存草稿」。
4. 再点保存 → 仍 409（host 文案 `Target line(s) no longer present in USER.md.` / `target_missing`）；「载入最新」再点仍循环。

## 修复方案（候选，未选定）
- 方案 A：`loadLatestForConflict` 命中 `inlineEdit` 时，若新正文还能按 `lineIndex`/原文本唯一找到该条，就把 `rawTarget`/`original` 重锚到新行；找不到则清掉 inlineEdit 并提示「该条已被外部改写，请重新打开行内编辑」（或转「编辑原文」）。代价：小-中（需纯函数 helper + 测试）。
- 方案 B：`runMemoryMutation` 对 `target_missing` 不再走通用「文件被改」提示，而是保留 `bullet` 文本、关闭 inlineEdit、重新 `loadAll()` 并提示「目标条已变化，已载入最新，请确认后再改」。代价：小。
- 方案 C：行内编辑改为按 `lineIndex`（或稳定 bullet id）定位而不是文本 targetLine（host API 扩展）。代价：大（前后端契约变更）。
