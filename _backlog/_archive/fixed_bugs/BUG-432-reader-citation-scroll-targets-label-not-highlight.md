---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-432：溯源阅读器点行号引用只滚到「原文」标题、不会滚到高亮行（BUG-413 回归/残留）

> 严重级别：P1（「点击行号可溯源」的承诺在主路径失效：200+ 行文档里高亮行在视口下方 2000+ px，用户点完仍停在 L1，必须自己翻找）｜发现：2026-12-05（CDP 实机 + `scrollIntoView` 钩子；BUG-413 修复后残留）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本（tester D 在场景副本内合成 220 行 fixture：`.../scenes/D-reader/home/cabinet/desk/deliverables/2026-12-05-reader-fixture`），Chromium 1600×857 与 1024×768。

1. 记忆与成果 → 交付文档 → 打开 6 文件交付物 → 「核验结论与事实」点引用 `05-长文引用.md:L120`（该文件 220 行）。
2. 点后 0.3s / 1.8s 两次采样：`.dsha-reader-body` `scrollTop` 始终 0（`scrollHeight 4262`，`clientHeight 671`）；`.dsha-reader-hl` 的 `rect.top = 2627`，完全在 body（186–857）之外。
3. 对 `.dsha-reader-hl` 手动 `scrollIntoView({block:'center'})` → `scrollTop=2113`、高亮可见 → 说明不是布局问题，是自动滚动的目标选错。
4. 页面内 hook `Element.prototype.scrollIntoView`：点击引用后**只发生一次调用，目标是 `div.dsha-reader-label`**（`[data-testid=dsha-reader-src-label]`，原文区块标题），`scrollTop before=0 / after=0`；高亮 span 从未被滚动。标签已在视口内时干脆不滚。
5. 1024×768 同样复现；3 次独立页面加载一致（d09/d10/d15）。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/D-reader/02-L2-cite-long-settled.png`（点后仍在 L1）、`d15.log`（钩子记录目标 = `dsha-reader-label`，before/after 0）、`d09.log`、`d10.log`（`st:0, hlY:2627, inside:false`）。

## 根因（读码确认）

[`source-linked-reader.ts`](../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 第 21 行：

```ts
const run = (): void => {
  if (!off) bodyRef.current?.querySelector<HTMLElement>('.dsha-reader-hl, [data-testid="dsha-reader-src-label"]')?.scrollIntoView?.({ block: 'center' })
}
```

选择器把 `.dsha-reader-hl` 与原文标题放进同一个 `querySelector` 备选列表；`querySelector` 返回**文档序中先出现**的匹配。第 62 行先渲染 `.dsha-reader-label`（标题），再渲染 `<pre>` 内的 `.dsha-reader-hl`，所以永远命中标题；`scrollIntoView` 只把标题滚进视口，高亮行不动。BUG-413 的修复只补了调用，没有把目标优先级反过来。

## 复现

1. 准备一份含 `:L120` 行号引用的交付物（或按 D 的 fixture 生成 220 行被引文件）。
2. 打开右栏溯源阅读器 → 「核验结论与事实」→ 点该引用。
3. 观察 `.dsha-reader-body.scrollTop` 仍为 0；`.dsha-reader-hl` 的 `rect.top` 远大于视口底；控制台钩子显示 `scrollIntoView` 目标是 `dsha-reader-src-label`。

## 修复方案（候选，未选定）

- 方案 A：先查 `.dsha-reader-hl`，命中才滚；没有高亮时才回退到标题/原文区块：
  ```ts
  (bodyRef.current?.querySelector('.dsha-reader-hl') ?? bodyRef.current?.querySelector('[data-testid="dsha-reader-src-label"]'))?.scrollIntoView({ block: 'center' })
  ```
  （代价：一行改动 + 回归用例；最直接。）
- 方案 B：用 `scrollTop = hl.offsetTop - body.clientHeight/2` 显式计算，避免 `scrollIntoView` 连带滚动页面。（代价：多几行，但更可控。）
- 方案 C：渲染时把高亮行设为可聚焦并 `focus({preventScroll:false})`，同时保留 scrollIntoView 兜底。（代价：引入焦点副作用，需 a11y 复核。）

## 修复方案（选定）

采用方案 A：

1. 只查 `.dsha-reader-hl` 并滚动；没有高亮时才回退到 `[data-testid="dsha-reader-src-label"]`。
2. 保留 `requestAnimationFrame` 与 pane 切换后的二次定位。
3. 回归测试 hook `Element.prototype.scrollIntoView`，断言最后一次调用目标是高亮行。

## 修好定义

1. 点击带行号引用后，`scrollIntoView` 的目标是 `.dsha-reader-hl`（长文档中高亮进入视口、`.dsha-reader-body.scrollTop > 0`）。
2. 无高亮可滚时回退到原文标题，不产生异常。
3. 回归测试记录滚动目标并先红后绿；pane 切换、重新打开不回归。

## 验收证据

- `pnpm test:spec -- action-board-and-native-ux`：hook `Element.prototype.scrollIntoView`，断言最后一次滚动目标为 `.dsha-reader-hl` 而非原文标题。
- `pnpm cdp:journeys` J2「Deliverable Reader open & source line highlight」绿；`consoleProblems=0, exceptions=0`。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
