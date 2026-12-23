---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-996：`memory-parse.ts` 忽视代码围栏并拍平缩进，行内删改会删错嵌套兄弟项并破坏层级

> 严重级别：P1（RE-31 ParseGap（破坏 BUG-931 嵌套重复保留不变量）：点删 B 项目子项实际删掉了 A 项目子项）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Memory）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
Client vs Core ParseGap 对比 + `pnpm exec tsx -e` 实跑探针。

## 现象与现场证据
- `parseMemoryEntries` 将代码块内 `- FAKE BULLET IN FENCE` 解析为活记忆条目并调用 `line.trim()` 拍平缩进。
- 输入 `# USER\n- Project A\n  - Deadline: Friday\n- Project B\n  - Deadline: Friday\n` 删除第 3 条（Project B 子项）时传入 `targetLine: "- Deadline: Friday"`，输出变成 `# USER\n- Project A\n- Project B\n  - Deadline: Friday\n`（**删错 Project A 的子项**）。
- 编辑 `# USER\n- Project A\n  - Subtask\n` 返回 `# USER\n- Project A\n- Subtask updated\n`（缩进丢失变成顶层）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/client/panels/memory-parse.ts:79-99` 未追踪 `` ``` ``/`~~~` 围栏且丢弃前导缩进；`memory-hub-panel.tsx:586-595` 与 `memory-remembered-view.tsx:151` 仅传 `"- " + entry.rawText`，导致 `clean-and-patch.ts:346-359` 从第 0 行匹配首个命中。

## 复现
1. 在 `USER.md` 写入两组不同父项下的同名嵌套子项或代码块内的 `- ...`。
2. 在 Memory Hub 点击 Project B 子项的「忘掉」（或编辑嵌套子项）。
3. 观察被删的是 Project A 子项，或编辑后嵌套缩进消失。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`parseMemoryEntries` 跟踪代码围栏并保留 `indent`/`rawLine`/`lineIndex`/`parentPath`；接口传行号/原始缩进行，遇无索引歧义匹配返回 `409`。（代价：前后端小幅接口增强。）
- 方案 B：短期在 UI 禁用缩进子项与围栏块的行内删改并引导至原始编辑器。（代价：零协议改动，但牺牲嵌套条目便捷编辑。）

## 修好定义
- 值域：嵌套缩进条目、重复条目及代码围栏内同名条目 collision 均禁行内删改，提示改用「编辑原文」（`tests/client/memory-hub-redesign.spec.ts` BUG-996）。
- 表示：`parseMemoryEntries` 记录围栏内归一化键并标注 `fencedCollision: true`；`isMemoryEntryInlineEditable` 作为唯一判定源并在 `forgetEntry` 防御性复查。
- 时序：不适用（纯解析与删改前守卫）。
- 相反证据：顶层唯一正常条目行内删改保持通过。
