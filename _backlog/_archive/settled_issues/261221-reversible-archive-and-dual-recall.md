---
status: 已结
opened: 2026-12-21
---

# 收口：可逆归档与双通道无损召回（归档即收桌面 · 人与 AI 皆可拿回）

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 全量单测/HMR/真 Chromium CDP 8/8 + 真 DeepSeek 归档召回探针 + pnpm check/e2e/walk:dirty 全绿，发布 0.5.0 ｜ 结案：2026-12-21

## 外部结果三要素

- **触发**：随着左栏升级为三视角可折叠看板，已交卷/被取代的 Matters 与零散 Topics 会持续堆积；当前 Topics 在左栏和顶栏均无归档/恢复入口、Ready Matters 缺乏行内快捷归档与一键全部归档+撤销、`已归档` 藏在 `Matters` 内部且未按最新倒序排序、`primaryTopicSessionIds` 会混入轮转退场的席位旧章、`session_recall` 仅吐出裸 session ID 缺乏事项/交付物/归档语义。
- **用户得到**：
  1. **零心理负担的快速收桌面**：`已交卷` Matters 与 `分话题` 行悬停/聚焦出现快捷归档图标，`已交卷` ≥ 2 项时提供 `全部归档`（并行执行、部分失败安全的 `撤销全部`），话题顶栏与 `Alt+Cmd+A` 快捷键同步补齐归档 + 5.5s 可撤销 Toast；
  2. **统一顶层 `已归档 (N)` 保险箱**：从 `Matters` 内移至左栏底部顶层（折叠 `Matters` 仍可直接访问），统一收纳已归档 Matters 与 Topics，按最新时间戳倒序排列，默认展示最近 20 条并可展开更早记录，搜索跨全部归档自动展开，点击即 `unarchive` + 恢复办理并清掉过期撤销 Toast；
  3. **AI 侧双通道召回**：Topics 归档时经 DSH 0.3.0 原生 `workspace/session-archived` 异步触发记忆巩固（去重 + 跳过空白/回滚孤儿）；`session_recall` 补全 Cabinet 语义元数据（`matter`/`subagent`/`seat`/`topic`/`session`、标题、状态、交付物目录与 30 天内可续接 `matterId`），保留全部原有污点隔离与快照契约。
- **完成条件**：`pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm dup`、`pnpm test`、`pnpm verify`、`pnpm e2e`、`pnpm walk:dirty` 全部绿灯，切片台账逐项有真实命令输出。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 [docs/contracts/product.md](../../../docs/contracts/product.md)、[多事项隔离专事与原生子代理](../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)、[桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md)、[notes/rejected/](../../../notes/rejected/AGENTS.md)、[_backlog/triggers.md](../../triggers.md)、同题调研 [261220-sidebar-multi-lens-board.md](../../research/261220-sidebar-multi-lens-board/261220-sidebar-multi-lens-board.md) 与姊妹收口卡 [261220-sidebar-multi-lens-and-role-collab.md](261220-sidebar-multi-lens-and-role-collab.md)。不触碰 `vendor/dsh`，不物理删除会话或交付物，不改动 `session_recall` 工具 schema/description（保持 golden snapshot 稳定）。
- 独立对抗审查（对照 `vendor/dsh` 0.3.0 源码）已确认并修正 `retiredSessionIds` 泄漏、`readTitleSnapshots` 真实方法名、`workspace/session-archived` 原生事件、回滚孤儿误巩固、倒序切片、`.rowWrap` 直接父 `draggable` 与 `MAX_MATTERS=1000` 性能守卫等全部关键问题。

## 方案与取舍

1. **纯核单一事实源 (`src/core/roster/matters.ts`)**：`MAX_MATTERS` 从 `200` 提升至 `1000`，`service.ts` 同步写入 `trimMatterRecords(next)`；导出 `MATTER_ARCHIVE_WINDOW_MS` 与 `isMatterWithinContinuationWindow`，供 `matter-coordinator.ts` 与 `verify-tool.ts` 共同复用，保留 A4b 30 天自动续接边界，同时让 >30 天归档事项的事实与交付物仍可被 `session_recall` 读取并引导主人从左栏一键恢复。
2. **修复 `retiredSessionIds` 泄漏 (`src/host/routes/state-and-seat.ts`)**：`boundSessionIds` 同时收录 `currentSessionId` 与 `retiredSessionIds`，防止轮转退场的席位旧章在统一 `已归档` 中误显为已归档分话题。
3. **原生事件驱动的话题归档巩固 (`src/host/roster-bridge.ts` + `src/host/brain-hooks.ts` + `src/host/matter-coordinator.ts`)**：订阅 DSH 0.3.0 原生 `workspace/session-archived` 而非 diff `domain/changed`；`consolidateSessionNow` 增加 `consolidatingSids` 去重并同步清理 `idleTimers` / 更新 `lastReflectedCount` / 守卫 `isActive()` 追踪写入；`consolidateArchivedTopic` 严格要求 `primary-topic` 且含真实人类 `source.kind === 'user'` 消息，绝不让空白会话或 `openMatter` 回滚孤儿触发巩固或偷取回放 mock。
4. **`session_recall` 语义富化 (`src/host/verify-tool.ts`)**：保持 `description`、`parameters`、`timeoutMs: 30_000`、`output.schema` 零改动；引入 `import type {} from '@deepseek-ai/dsh-workspace'`（零 `as unknown`）；按 `matter → subagent → seat → topic → session` 严格分类，对 topic 子集调用 `engine.readTitleSnapshots`（guarded best-effort）；保持 `<untrusted_external_data>` 包裹与污点传播不变。
5. **客户端撤销与统一保险箱 (`src/client/`)**：`primitives.tsx` 接入 `IconArchiveOutlineRegular` / `IconUnarchiveOutlineRegular`；`cards.tsx` 抽出共用恢复助手、`archiveTopicWithToast` 与并行 `Promise.allSettled` 的 `archiveReadyMattersBatch`（部分失败安全撤销）；`sidebar-slots.tsx` 与 `brand-and-home.tsx` 补齐分话题顶栏归档与 `Alt+Cmd+A` 拦截（避免落入 DSH 原生失效 Toast 与空白主屏）；`action-board.tsx` 将 `已归档 (N)` 升格至 `.boardScroll` 底部顶层、按最新倒序混排、默认 20 条 + `显示更早的 N 条…`、跳过归档行 `buildMatterParticipants` 计算，并用统一 `unarchiveAndOpen` 消除竞态与重复代码。

## 验收标准

- [x] `MAX_MATTERS = 1000` 且 `isMatterWithinContinuationWindow` 单源共享，A4/A4b 行为完全保持。
- [x] `retiredSessionIds` 从 `primaryTopicSessionIds` 中排除，绝不误显为 Topics 或已归档分话题。
- [x] `session_recall` 正确富化 active/≤30d/>30d Matter、specialist subagent、seat/retired seat、topic（含 best-effort `readTitleSnapshots`）与归档提示，保持原有污点传播、外源包裹与 golden snapshots。
- [x] `workspace/session-archived` 仅对非空白 `primary-topic` 触发非阻塞巩固，并发调用去重。
- [x] `已交卷` Matters 与 `分话题` 支持行内快捷归档 + 可撤销 Toast；`已交卷` ≥ 2 支持并行 `全部归档` + 部分失败安全 `撤销全部`；分话题顶栏与 `Alt+Cmd+A` 归档回主场。
- [x] 顶层 `已归档 (N)` 独立于 `Matters` 折叠态、最新倒序、默认 20 条 + 展开更早、搜索跨全部归档自动展开、点击恢复并清掉过期撤销 Toast；保持 `boardMatterCount`、`dsha-board-item-*` 父元素 `draggable`、`.boardScroll` `padding: 3px 4px 3px 3px`、7 个 `<style>` 标签与 EN 零 CJK。
- [x] `pnpm build` / `pnpm typecheck` / `pnpm lint` / `pnpm dup` / `pnpm test` / `pnpm verify` / `pnpm e2e` / `pnpm walk:dirty` 全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 立卡与索引登记 | 已完成 | 本卡 + `_backlog/issues/README.md` |
| S1 | 纯核 `MAX_MATTERS=1000` 与 `isMatterWithinContinuationWindow` | 已完成 | `tests/core/roster-and-rotation.spec.ts` 通过；`service.ts` 对齐 `trimMatterRecords(next)` |
| S2 | Host `retiredSessionIds` 修复、`workspace/session-archived` 巩固与 `session_recall` 富化 | 已完成 | `tests/host/cabinet-routes.spec.ts` + `tests/host/ifc-taint-hardening.spec.ts`（15/15）+ `tests/host/scenario-transcript.spec.ts`（Rung-5 字节一致）通过；Gate 02 绿 |
| S3 | Client 图标、撤销助手、分话题顶栏归档与 `Alt+Cmd+A` 拦截 | 已完成 | `tests/client/action-board-and-native-ux.spec.ts` 全绿；保留 `BUG-403` Undo 队头保护 |
| S4 | 左栏快捷归档、Ready 批量归档与顶层统一 `已归档` 保险箱 | 已完成 | `tests/client/action-board-and-native-ux.spec.ts` + `pnpm e2e`（12/12）+ `pnpm walk:dirty`（`walk: green`，6 视口 + `en-us-dark-chrome-zero-cjk` + `cross-panel-badge-and-board-sync`）通过 |
| S5 | 契约文档、多级测试与全量验证门禁 + 真浏览器/真模型探针 | 已完成 | `docs/contracts/product.md` 已同步，`pnpm docs:atlas` 已刷新图谱；Owner Agent Note [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) 已就地增补；真 Chromium CDP 交互探针 8/8 全绿（`retiredIds=1` 零泄漏、悬停快捷归档 + 原生 `<Toast>` `撤销`、`全部归档` + `撤销全部`、顶层 `已归档` 在 `Matters` 折叠时仍可见、搜索自动展开并恢复、话题顶栏归档与 `Alt+Meta+A` 真实标题回主场）；真实 DeepSeek + 真实 `SqliteSessionQueryEngine` 探针全绿（`session_recall` 命中并富化 `[matter \| title="蓝海供应链重构" \| status=archived \| matterId=...]` 与 `[topic \| title="东南亚冷链关税备忘确认" \| archived]`，模型召回 `185 万元` 与 `6.5%`、调用 `cabinet_open_matter` 恢复事项至 `delivered` 且未泄漏 `mtr-...`）；修复实测暴露的 2 处真缺陷（`Alt+Cmd+A` 读取真实话题标题、`session_recall` 自会话回声排除 + 上游 SQLite FTS5 `unicode61` 中文词法回退，核心+宿主回归测全绿，无需修改 `snapshot-defaults.ts` 或 golden snapshots） |

## 仍未取（合入前最后收口项）

无（版本号已统一落位至 0.5.0 / 界面单源透出 v0.5.0，已就地增补 Owner Note 并完成归档与发布验收）。

## 关闭条件

全部切片台账达标、全量门禁与真浏览器探针绿灯，经用户审阅确认后将本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`。
