---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-153：「常规流程」面板来源对话按钮仍截断为 `来源对话 session-`（BUG-127 同源漏修）

> 严重级别：P2（溯源信息完全丢失、展示无意义固定前缀）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
真实 DSH 会话 ID 统一以 8 字符前缀 `session-` 开头（`session-<uuid>`）。BUG-127 已修复「记忆与成果」面板的 `.slice(0, 8)` 截断问题，但「常规流程」面板存在同一反模式漏修，导致所有由对话沉淀的常规流程卡片上来源按钮全部显示字面 `来源对话 session-`。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-walk.mjs`（Probe E，隔离真实 `dsh web` + 无头 Chrome CDP）实测「常规流程」面板：

- 针对 `sourceSessionId: "session-99887766-5544-3322-1100-aabbccddeeff"` 的流程卡，按钮 `data-testid="dsha-routine-source-morning-brief"` 实际渲染文案为 `morningSourceText: "来源对话 session-"`；
- 现场截图：`runtime/tmp/explore/e4-webui-cdp/shots/05-routines-panel.png`。

## 根因（读码确认）

[routines-panel.ts:75](../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L75)：
`children: tr(\`来源对话 ${r.sourceSessionId.slice(0, 8)}\`, \`From ${r.sourceSessionId.slice(0, 8)}\`, lang)`
直接截取前 8 字符，完整丢弃了 `session-` 之后的 UUID 标识；而 BUG-127 仅修复了 `memory-hub-panel.ts:62-71`，遗漏了此处。

## 复现

1. 在 `<cabinetHome>/shared/routines.json` 中为任意流程记录写入真实格式的 `sourceSessionId`（如 `"session-99887766-5544-3322-1100-aabbccddeeff"`）。
2. 打开 WebUI → 点击左侧「常规流程」。
3. 观察对应流程卡片的来源按钮显示字面 `来源对话 session-`。

## 修复方案（选定）

- **方案 A（推荐）（选定）**：将 `memory-hub-panel.ts` 中已有的会话可读标签解析函数（按席位名 → 专事标题 → 去掉 `session-` 前缀后的短 ID 回退）抽到公共模块（如 `src/client/chrome/cards.ts`），在 `memory-hub-panel.ts` 与 `routines-panel.ts` 统一复用。代价：改动小、彻底消除同类漂移。
- **方案 B（未选，理由见下）**：仅在 `routines-panel.ts:75` 局部去掉 `session-` 前缀再截短 ID。代价：两处面板逻辑仍重复，且无法直接显示席位名/专事标题。

## 修好定义

1. 「流程规则」卡片上的来源按钮显示可识别短码（席位名 / 专事标题优先，否则去 `session-` 前缀的 8 位），不再出现 `来源对话 session-`。
2. 解析函数与「记忆与成果」共用同一个 `readableSessionRef`，同类漂移只有一处。
3. 测试：客户端 spec 用真实格式 `session-99887766-…` 断言按钮文案为 `来源对话 99887766`。

## 验收证据

- 代码：会话可读标签抽到 `chrome/cards.ts` 的 `readableSessionRef`（席位名 → 专事标题 → 去 `session-` 前缀 8 位），「记忆与成果」与「流程规则」共用；`routines-panel.ts` 不再 `.slice(0, 8)`。
- 单测：`tests/client/companion-and-provenance.spec.ts` 用 `session-99887766-…` 断言按钮文案为 `来源对话 99887766`。
