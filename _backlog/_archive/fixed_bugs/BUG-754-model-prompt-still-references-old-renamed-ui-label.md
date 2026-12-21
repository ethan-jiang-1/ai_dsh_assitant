---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-754：模型可见提示仍指向已改名的界面入口「私人助理」/「← 回到私人助理」：用户会被指去点一个不存在的按钮

> 严重级别：P1（c90f68b 把 UI 主称统一为「私人主理人」、主页按钮为「↩ 回主场」，但 `core/brain/snapshot.ts:97,130` 的 prompt 仍是旧标签；prompt 金样还把旧标签锁死）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿 · prompt snapshot 金样已刷新并通过 ｜ 去向：none

## 抓法

读码审计：c90f68b 只改客户端显示层（`sidebar-slots.tsx` 等），grep 全仓 `私人助理` 只剩 `core/brain/snapshot.ts` 两处；对照 `docs/contracts/product.md` 的术语定稿与 prompt 金样 fixture。

## 现象与现场证据

- `core/brain/snapshot.ts:97`（ephemeral）：
  `… suggest clicking "← 回到私人助理" at the top-right or "私人助理" in the left sidebar.`
- `core/brain/snapshot.ts:130`（primary-topic）：
  `… the pinned main thread remains available via "← 回到私人助理".`
- 当前 UI（c90f68b）：主理人称谓是 `私人主理人`（`sidebar-slots.tsx` / `action-board.tsx`），返回入口是 `← ${primary.displayName}`（`sidebar-slots.tsx:437`）或 `↩ 回主场`（`action-board.tsx:596`）；`grep -rn 私人助理 packages/dsh-smart-assistant/src/client` 为空。
- 金样 `tests/fixtures/prompt-snapshots/ephemeral.system-prompt.expected.md:14` 也仍含旧标签 → 快照测试通过但锁的是过期文案。

## 根因（读码确认）

- 中文化任务（`_backlog/issues/261221-ui-full-chinese-localization.md` 术语表）规定「私人助理 → 私人主理人」；模型可见 prompt 里的 UI 导航指引没跟着改。模型会在空会话里让用户「点右上角 ← 回到私人助理」/「左栏的私人助理」，界面没有这个文字。
- 该 prompt 文本是模型直接复述给用户的话，不属于 Gate 16 纯英文 skill 校验的范围（它本来就是英文句子夹中文标签），所以没被门禁抓住。

## 复现

1. `grep -rn "私人助理" packages/dsh-smart-assistant/src/core/brain/snapshot.ts` → 97、130 两行。
2. `grep -rn "私人助理" packages/dsh-smart-assistant/src/client` → 0 行（UI 已改）。
3. 看 `tests/fixtures/prompt-snapshots/ephemeral.system-prompt.expected.md` 仍锁旧标签。

## 修复方案（候选，未选定）

- 方案 A：把两处 prompt 文案改为当前 UI 文案（`私人主理人` / `回主场`），同步刷新 prompt 金样（代价：要过一遍金样 diff）。
- 方案 B：prompt 不写具体按钮文字，改成描述性导航（如「从会话顶部的返回入口回到主理人」），避免与 UI 文案漂移（代价：改动 prompt 金样）。
- 方案 C：给 prompt 金样加一条「不得出现已淘汰 UI 标签」的 lint（代价：维护词表）。

## 修好定义

- 值域：ephemeral 与 primary-topic 两种 `cabinet:brain` prompt 的旧 UI 标签 `私人助理` → `私人主理人`；prompt 金样同步。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-754 model-visible prompt no longer references the renamed 私人助理 label')`。
- 表示：只改称谓，不改导航语义；`private`/英文 identity 文本不变。
- 时序：`buildFrozenPromptSnapshot` 生成时即用新文案（不是运行态替换）。
- 相反证据：prompt snapshot 金样 `ephemeral.system-prompt.expected.md` 与 `ephemeral.session-log.expected.jsonl` 已同步；`tests/host/prompt-and-schema-snapshot.spec.ts` 的 replay 通过。

## 修复落地（2026-12-21）

- 变更：`core/brain/snapshot.ts:97,130` 的 `私人助理` → `私人主理人`；两份 ephemeral prompt 金样同步。
- 回归：新增 BUG-754 it（修前红 → 修后绿）。
