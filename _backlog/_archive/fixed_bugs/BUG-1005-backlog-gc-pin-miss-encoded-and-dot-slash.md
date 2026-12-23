---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-1005：`backlog-gc` 漏钉百分号编码链接与 `./_backlog/_archive/` 反引号活引用，`--apply` 会误删归档卡

> 严重级别：P1（静默数据丢失：活文档引用的中文文件名或 `./` 前缀归档卡会被判定未置顶并清除）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Toolchain）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
审计 `collectLiveArchivePins` + `planBacklogGc`（`tools/maintenance/backlog-gc.ts:146-158`）并实跑隔离临时仓探针。

## 现象与现场证据
- 活文档含 `[encoded](../_backlog/_archive/fixed_bugs/BUG-100-%E4%B8%AD%E6%96%87%E7%BC%BA%E9%99%B7.md)` 与 `` `./_backlog/_archive/fixed_bugs/BUG-101-ascii.md` ``：
  - `livePins: {"fixed_bugs/BUG-100-%E4%B8%AD%E6%96%87%E7%BC%BA%E9%99%B7.md":["docs/live.md"]}`
  - `plan items: BUG-101-ascii.md -> prune (pinnedBy: []), BUG-100-中文缺陷.md -> prune (pinnedBy: [])`。

## 根因（读码确认）
`addPin(resolve(fileDir, target), ...)` 未安全 `decodeURIComponent(target)`；反引号分支 `clean.startsWith('_backlog/_archive/')` 未剥离前导 `./`。

## 复现
1. 在临时仓 `_backlog/_archive/fixed_bugs/` 放置 `BUG-100-中文缺陷.md` 与 `BUG-101-ascii.md`。
2. 在活文档分别用百分号编码链接和 `` `./_backlog/_archive/...` `` 引用。
3. 调 `planBacklogGc({ repoRoot, pools: ['fixed_bugs'], keepBugs: 0 })` → 两者均为 `prune`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`resolve()` 前安全执行 `decodeURIComponent`（`URIError` 时回退原串），反引号分支剥离前导 `./` 并支持相对于 `fileDir` 的归档路径。（代价：极小改动，消除误删风险。）
- 方案 B：`applyBacklogGc` 前额外校核无法落盘命中的 `livePins` 键并 fail-closed 中止。（代价：连带捕获未来归一化失步，可能因真断链中止 GC。）

## 修好定义
- 值域：百分号编码链接、`./_backlog/_archive/` 反引号路径、查询串/锚点 `?ref=1`/`:12#sec` 均被正确解码并钉住（`tests/checks/backlog-metabolism.test.ts` BUG-1005）。
- 表示：先剥离 `[?#].*$` 再剥 `:(d+)` 行号并执行 `safeDecodeUriComponent()`；`degradePrunedCrossPoolLinks` 同步归一。
- 时序：GC 裁剪前完成活引用扫描，归档卡被引用时绝不误删。
- 相反证据：既有 `backlog-metabolism.test.ts` 全绿。
