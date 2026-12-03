---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-206：窄视口（375px）下「我的幕僚 / 流程规则」`.dsha-cab-grid` 与「记忆与成果」`.dsha-mem-item` 水平溢出裁切

> 严重级别：P2（窄屏/分栏布局溢出裁切）｜发现：2026-12-03（Charter c5 实机 Chrome CDP 探索复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L24) 中的 `.dsha-cab-grid` 硬编码 `grid-template-columns: repeat(auto-fill, minmax(300px, 1fr))`（未像第 `28` 行 `.dsha-cab-diff` 那样使用 `min(300px, 100%)`），导致当面板可用内容宽度小于 300px（如 375px 窄视口或窄分栏）时，全部席位卡与规则卡强制撑宽至 300px 溢出视口右侧；同时 [`memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L99) 的记忆正文 `<span>` 与 `.dsha-mem-item` 缺少 `overflow-wrap: anywhere` / `word-break: break-word`，遇到长 URL 或无空格标识时会把卡片横向撑爆。

## 现象与现场证据

2026-12-03 实机运行无头 Chrome CDP 脚本 `runtime/tmp/explore-c5/repro-ui-bugs.mjs`（`375x812` 视口）：

```sh
node runtime/tmp/explore-c5/repro-ui-bugs.mjs
```

实际输出：

```json
CABINET 375 CLIPPED: {
  "iw": 375,
  "cards": [
    { "testid": "dsha-seat-card-chief", "left": 80, "right": 380, "width": 300, "iw": 375 },
    { "testid": "dsha-seat-card-secretary", "left": 80, "right": 380, "width": 300, "iw": 375 }
  ]
}
MEMORY HUB 375 CLIPPED: {
  "iw": 375,
  "cardRect": { "left": 80, "right": 346, "sw": 1060, "cw": 264 },
  "spanRect": { "left": 99, "right": 286, "sw": 1042, "cw": 187 }
}
```

## 根因（读码确认）

1. [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L24)：`.dsha-cab-grid` 为 `minmax(300px,1fr)`，在 `375px` 视口扣去侧栏与内边距后（可用宽度 ~`266px`），300px 轨道仍向右突破至 `right: 380 > 375`。
2. [`memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L99) 与 [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L24)：`.dsha-mem-item` 及其内部正文 `<span>` 仅设 `flex: 1, minWidth: 0`，缺少 `overflowWrap: 'anywhere'` / `wordBreak: 'break-word'`，长 URL 使 `scrollWidth` 涨到 `1060px`（`clientWidth: 264px`）。

## 复现

1. 在隔离测试 home 的 `USER.md` 写入含长无空格 URL 的记忆条目，启动 WebUI。
2. 将浏览器视口缩窄至 `375x812`，分别打开「我的幕僚」（`dsha-cabinet-panel`）与「记忆与成果」（`dsha-memory-hub-panel`）。
3. 检查 DOM 几何边界：席位卡片 `right = 380 > 375`；记忆卡片 `scrollWidth = 1060 >> clientWidth = 264`。

## 修复方案（候选，未选定）

- **方案 A（`theme.ts` 与 `memory-hub-panel.ts` 纯 CSS 约束）**：
  - 将 `.dsha-cab-grid` 改为 `minmax(min(300px,100%),1fr)`（对齐 `.dsha-cab-diff`）；
  - 为 `.dsha-mem-item`（及 `memory-hub-panel.ts:99` 文本 `<span>`）补充 `min-width: 0; overflow-wrap: anywhere; word-break: break-word;`。
  - **代价**：最小 CSS 修复，兼容任意窄屏与长 URL 换行，零行为副作用。
- **方案 B（在方案 A 基础上增加 `@container` 窄容器内边距收敛）**：
  - 在 `.dsha-page-content`（已有 `container-type: inline-size`）下对 `< 480px` 缩小左右 padding，为卡片多腾出 ~24px 阅读空间。
  - **代价**：改动略多但可明显改善窄窗可读性。

## 修好定义

1. `.dsha-cab-grid` 使用 `minmax(min(300px,100%),1fr)`，`.dsha-mem-item` 消除负外边距并强制 `min-width:0;max-width:100%;overflow-wrap:anywhere`；
2. `memory-hub-panel.ts` 长文本与文件名在窄窗正常折行，客户源码保持 <= 3,000 行预算。

## 验收证据

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) · [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts): 修复窄屏网格及列表项换行样式。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · `pnpm walk:dirty`: 验证新样式注入且桌面/脏数据全页无溢出。
