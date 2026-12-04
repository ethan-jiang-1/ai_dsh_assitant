---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-290：`handleCommitments` 整表重写静默删除 `shared/commitments.md` 中非托管文本行，`<!-- | -->` 逃逸后落盘为空文本且劈裂 Emoji

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（用户编辑 `shared/commitments.md` 加了标题或普通待办后，一旦点「延期/作废/改口径」全文件无关行瞬间蒸发；特殊注释输入亦绕过空校验）｜发现：2026-12-04（源码深度审计（`cabinet-routes.ts`、`packages/cabinet-core/src/brain/commitments.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1239-L1256) 先 `parseCommitmentsMarkdown(current)` 只解析带结构化注释尾的行，更新后整份重写 `renderCommitmentsMarkdown(next)`，丢弃手写标题、普通列表与注释。
2. 第 1232 行在 `escapeMeta`（[commitments.ts](../../../packages/cabinet-core/src/brain/commitments.ts#L58) 删除 `<!--`、`-->`、`|`）之前检查非空，传入 `"<!-- | -->"` 返回 200 却向盘上写入空文本；第 1253 行 `.slice(0, 200)` 依 UTF-16 截断劈裂代理对 Emoji。

## 根因（读码确认）

- 承诺修改采取了破损性全文件重渲染而非按行原位更新；入参清洗与校验次序颠倒。

## 复现

1. 通过 `/api/cabinet.file` 在 `shared/commitments.md` 写入自定义 `# 分组` 或 `- [ ] 手工备忘`，再调用 `POST /api/cabinet.commitments` 延期任意一条：手写内容全被抹除。
2. 发送 `{ action: 'edit', id, text: '<!-- | -->' }`：返回 HTTP 200 而磁盘记录文本为空。

## 修复方案（候选，未选定）

- **方案 A**：按目标 `id` 原位替换行内容保留其它所有行；先跑 `sanitizeCommitmentText`（含代码点截断 `Array.from`）再校验非空并返回 400。
- **方案 B**：将结构化元数据留在独立 JSON 侧车仅导出展示用 Markdown（代价：改变既有 `shared/commitments.md` 单事实源存储格式）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
