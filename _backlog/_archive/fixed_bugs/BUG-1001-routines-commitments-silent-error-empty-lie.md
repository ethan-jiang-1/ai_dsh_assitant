---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-1001：`routines-panel.tsx` `refreshCommitments` 吞掉全部读取错误并谎报「暂无待跟踪的承诺事项」

> 严重级别：P1（RE-51 Ch.03 典型投影失真：后端 500/403 失败时 UI 静默显示为空态正常）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Routines）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
吞错扫描 + 对照兄弟表面 `session-views.tsx:92-96`。

## 现象与现场证据
- `packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx:35-39`：`void store.readFile('shared/commitments.md').then((r) => { if (typeof r.content === 'string') setCommitmentsMd(r.content) }, () => {})`。
- 无错误状态、无 Toast、无重试、无 `isMounted` 与序号守卫；读取失败后渲染 282-298 行的 `"暂无待跟踪的承诺事项。"`（对比 `session-views.tsx:92-96` 正确展示了错误）。

## 根因（读码确认）
空拒收回调 `() => {}` 混淆了「空文件」与「读取失败」。

## 复现
1. 令 `GET /api/cabinet.file?key=shared/commitments.md` 返回 HTTP 500 或 403。
2. 打开例行事务面板。
3. 承诺卡片静默显示「暂无待跟踪的承诺事项。」。

## 修复方案（候选，未选定）
- 方案 A（推荐）：对齐 `session-views.tsx`，补 `commitmentsError`、`isMounted` 与序号守卫，失败时渲染 `role="alert"` 错误横幅及重试按钮。（代价：小幅 UI 补齐。）
- 方案 B：失败时弹告警 Toast 并隐藏空态提示。（代价：最小止血，但无行内重试入口。）

## 修好定义
- 值域：`refreshCommitments` 读取失败时显式展示错误状态而非谎报「暂无待跟踪的承诺事项」（`tests/client/ui-risk-and-concurrency-invariants.spec.ts` BUG-1001）。
- 表示：区分空列表与加载失败错误态。
- 时序：重试成功后清除错误态。
- 相反证据：正常空承诺列表仍显示空提示。
