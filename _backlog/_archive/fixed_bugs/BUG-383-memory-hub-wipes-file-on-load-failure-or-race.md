---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-383：`MemoryHubPanel` 在 `loadFilesMap` 读失败或未就绪时提交快记/编辑会清空 `USER.md` / `shared/MEMORY.md` 并弹绿标

> 严重级别：P0（静默清空 `USER.md` / `shared/MEMORY.md` 全盘记忆并弹出绿色成功提示）｜发现：2026-12-05（Charter 4 源码审计 + `vitest` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L127-L128)
  - [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L24-L58)、[`memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L141-L143)
  - [`packages/cabinet-core/src/brain/memory-guard.ts`](../../../packages/cabinet-core/src/brain/memory-guard.ts#L65-L66)
- 跑过：`pnpm exec vitest run --config runtime/tmp/scratch/charter-4/vitest.config.ts runtime/tmp/scratch/charter-4/repro.spec.ts`
- 看到输出：
  - `✓ runtime/tmp/scratch/charter-4/repro.spec.ts (5 tests) 238ms`
  - 当磁盘 `USER.md` 已有 3 条偏好记录而 `readFile('USER.md')` 返回 500 失败（或首轮尚未返回）时，在快速记忆栏输入 `'新增一条偏好：周报用要点列表'` 并提交，客户端发送 `saveFile('USER.md', '- 新增一条偏好：周报用要点列表\n')` 覆写清光原有内容，服务端因净缩减通过 `checkMemoryCap`，前端弹出 `"已记住到「我的画像与偏好」"` 绿色成功 Toast。

## 根因（读码确认）
1. `loadFilesMap`（`cards.ts:127-128`）在 `.then(..., () => [k, ''])` 处直接吞掉所有 `store.readFile(k)` 报错并返回空串 `''`。
2. `CabinetMemoryHubPanel`（`memory-hub-panel.ts:24,31,33`）将 `files` 初始化为 `{}` 且没有任何按文件粒度的 `loading` / `ready` / `error` 状态跟踪（与 `CabinetMainPanel` 的 `fileLoad.state === 'ready'` 形成反差）。
3. `submitQuickRemember`（第 50–53 行）在未读出原文件时直接执行 `appendMemoryLine(files[quickTarget] ?? '', text)` 并调用 `store.saveFile(...)`；`startEdit`（第 56 行）在未就绪时也会打开空编辑框并允许保存覆写。由于 `checkMemoryCap`（`memory-guard.ts:65-66`）无条件放行总行数/字节数净减少的写入，原有全部记忆被彻底覆写清空。

## 复现
1. 令 `USER.md` 或 `shared/MEMORY.md` 已有内容，打开「记忆与成果」面板并模拟 `GET /api/cabinet.file` 瞬时报错（或在 `loadFilesMap` 尚未返回前）。
2. 在顶部快速记忆栏输入一条偏好点击「记住」（或点击「编辑原文」保存）。
3. 观察到前端提示绿色成功，但磁盘文件原有内容已被清光，仅剩新提交的 1 行。

## 修复方案（候选，未选定）
- 方案 A：将 `loadFilesMap` 拆出显式状态返回（`ok` / `error`），在 `MemoryHubPanel` 为每个键维护 `loading` / `ready` / `error` 状态，仅在目标文件为 `ready` 时才允许 `submitQuickRemember`、`startEdit` 与 `saveInlineLine`，失败时展示重试横幅。（代价：零服务端改动即可根治静默清盘；略增前端加载态管理。）
- 方案 B：在 `POST /api/cabinet.file` 增加 `expectedHash` 乐观锁或独立 `mode: 'append'` 语义，同时在前端拦截未就绪写入。（代价：可兼防多标签并发覆写，但需扩展服务端路由参数。）

## 修好定义

- MemoryHubPanel 追踪每文件加载状态（ready/error），读失败时锁定写入口、保留原缓存并给出重试按钮，杜绝误清空覆盖。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
