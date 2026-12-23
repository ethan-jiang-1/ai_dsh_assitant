---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-1002：`reader-tab.tsx` 源读取失败残留旧 `sourceTruncated` 警告；子文件错误销毁多文件 tab 切换栏并清缓存

> 严重级别：P1（RE-51 Ch.03 陈旧投影残留与不可恢复错误态）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Reader）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
错误分支状态机审计（`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:116-122,153-163`）。

## 现象与现场证据
- `loadSource` 失败分支（155-163 行）展开 `...prev` 却未重置 `sourceTruncated: undefined`，导致上一次截断警告继续挂在新的 404 错误上方。
- `loadDeliverable` 失败分支（116-121 行）即使只是切换多文件交付包内某个次级文件（199 行 `onSelectFile(f)`），也执行 `setTargetCache(targetKey)` 清空缓存并用无 `bundle` 的空对象覆盖 `live`，销毁整个文件切换栏。

## 根因（读码确认）
错误 reducer 未清理旧 `sourceTruncated`，且未区分整包加载失败与包内子文件切换失败。

## 复现
1. 先打开被截断的引用（`truncated: true`），再点失效引用（404）→ 截断提示仍悬在 404 上方。
2. 打开多文件交付包并点某个 404/500 子文件 tab → 全部 tab 栏消失且无法一键切回主文件。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`loadSource` 失败分支恒置 `sourceTruncated: undefined`；`loadDeliverable` 仅在整包失败（`file == null`）时清 `targetCache`，子文件失败保留 `prev.bundle`。（代价：极小改动。）
- 方案 B：子文件失败时同时在错误横幅提供「返回主文件」快捷按钮。（代价：提升可恢复性。）

## 修好定义
- 值域：源读取失败时清除陈旧 `sourceTruncated` 警告；子文件错误保留多文件 tab 切换栏与既有缓存（`tests/client/reader-and-markdown.spec.ts` BUG-1002）。
- 表示：区分主源失败与子文件读取失败状态重置范围。
- 时序：切换成功或失败时准确更新当前态。
- 相反证据：既有 `reader-and-markdown.spec.ts` 全绿。
