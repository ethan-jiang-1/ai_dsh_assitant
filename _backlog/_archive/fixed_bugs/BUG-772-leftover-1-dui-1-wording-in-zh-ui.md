---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-772：术语表已定「1v1 直连/对话 → 单独对话」，但 zh UI 仍有「1 对 1 专项沟通」「1 对 1 专属对话」两处残留

> 严重级别：P2（`sidebar-slots.tsx:487,498` 的 zh 分支仍用「1 对 1」；BANNED_ZH_PATTERNS 只查 `\b1v1\b`，查不到带空格的写法）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/client/round3-r6-zh-render.spec.ts` 4/4 绿（修前红）· 术语回归由同文件 source guard 覆盖 ｜ 去向：none

## 抓法

合同定向探索：grep 全 client 的「1 对 1」「1对1」，对照 issue 卡定稿术语表；再读 chinese-locale-purity 的 BANNED 正则。

## 现象与现场证据

- 读码 `client/conversation/sidebar-slots.tsx:487`：`t('1 对 1 专项沟通', 'Dedicated 1-on-1 advisor chat')`；`:498`：`这里是 ${seat.displayName} 的 1 对 1 专属对话：…`。
- issue 卡 `_backlog/issues/261221-ui-full-chinese-localization.md` 的术语表：`1v1 直连` / `1v1 对话` → **单独对话**（概念）/ **直接对话**（按钮）。
- `tests/client/chinese-locale-purity.spec.ts:30` 的 BANNED 正则只查 `\b1v1\b`，带空格的「1 对 1」不被覆盖。

## 根因（读码确认）

- 本地化只替换了字面 `1v1`，没有清掉语义相同的中文变体；纯度测试的正则也只看 `1v1` 一种拼写。

## 复现

1. `grep -rn "1 对 1" packages/dsh-smart-assistant/src/client` → sidebar-slots 487/498 两行。
2. 读 issue 卡术语表与 BANNED_ZH_PATTERNS:30。

## 修复方案（候选，未选定）

- 方案 A：把两处 zh 改成「单独对话 / 专属对话」（代价：小）。
- 方案 B：同时把 BANNED 正则扩成 `1\s*对\s*1|1v1`（代价：小）。
- 方案 C：术语表全部走单一映射表，别散落字符串（代价：重构）。

## 修好定义

- 值域：`sidebar-slots.tsx` 的 zh 文案不再含「1 对 1」（改为「单独对话」）；en 分支不变。`tests/client/round3-r6-zh-render.spec.ts` 的 `it('BUG-772 no 1 对 1 wording remains in the zh sidebar hero copy')`。
- 表示：与术语表「1v1 直连/对话 → 单独对话」一致。
- 时序：渲染文案即改。
- 相反证据：`chinese-locale-purity` 4/4 仍绿。

## 修复落地（2026-12-21）

- 变更：`client/conversation/sidebar-slots.tsx:487,498` 的「1 对 1 专项沟通 / 专属对话」→「单独对话 / 单独对话」。
- 回归：新增 BUG-772 it（source guard；修前红 → 修后绿）。
