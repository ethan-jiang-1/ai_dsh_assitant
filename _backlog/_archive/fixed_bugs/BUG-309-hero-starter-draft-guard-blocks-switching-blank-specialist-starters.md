---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-309：`createHeroSeatChip` 的 `PRESET_PROMPTS` 遗漏 `SPECIALIST_STARTERS`，空白 1v1 专席点完首张开场卡后再点其他卡直接无响应

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（用户点开专席第 1 张预设示例后想改试第 2 张示例时，因不在主理人 `PRESET_PROMPTS` 白名单内而被误判为人工草稿并锁定切换）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`））｜状态：排查中

## 现象与现场证据

1. [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L116-L151) `PRESET_PROMPTS` 仅收敛 `HERO_STARTERS` 文案，遗漏第 116 行 `SPECIALIST_STARTERS` 的三档 9 条开场白。
2. 第 149 行检查 `!PRESET_PROMPTS.has(cur)` 时直接退出并仅聚焦末尾。

## 根因（读码确认）

- `SPECIALIST_STARTERS` 未被加入同一预设覆盖集合。

## 复现

1. 在「我的幕僚」点未启用过的专席（如 `finance`）「1v1 直连」。
2. 点击第 1 张卡片「数字复算」后再点击第 2 张「口径核验」：输入框文稿纹丝不动。

## 修复方案（候选，未选定）

- **方案 A**：将 `SPECIALIST_STARTERS` 的中英文提示词一并纳入 `PRESET_PROMPTS`（用辅助函数扁平收集两个集合，顺带不增加 LOC 负担）。
- **方案 B**：为非自动发送卡记录最近一次自动填入的 prompt 值，当前输入框与之相等即允许替换（代价：多维护 1 处局部状态）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
