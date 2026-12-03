---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-197：`reader-tab.ts` `loadSource` 存在乱序覆盖竞态，切换交付物时旧内容滞留渲染

> 严重级别：P1（溯源阅读器错配展示不对应原文与旧交付物残留）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L51-L77) 的 `createReaderTabBody` 存在两处时序问题：（1）第 `77` 行的 `loadSource` 没有请求序号或取消守卫，先点击慢响应事实、再点击快响应事实后，慢请求后返回会用旧引用和旧文件内容覆盖当前已选事实；（2）第 `53-69` 行切换 `target.dir` / `tab.navigation.revision` 时，在新的 `readDeliverable` 返回之前未重置 `live` 状态，导致界面在加载期间继续把上一份交付物的标题、事实和核验表展示给用户。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 5`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts
```

1. 先点 Fact 0（`slow.csv`）再点 Fact 1（`fast.csv`），界面先切到 `FAST_CONTENT`，随后慢响应抵达将其覆盖成 `SLOW_CONTENT`（`sources/slow.csv`）。
2. 从交付物 A 切换参数 `dir: 'deliverables/b'` 且 B 的 `readDeliverable` 处于 pending 时，DOM 仍展示 `'Deliverable A'` 与 `'Fact A1'`。

## 根因（读码确认）

1. [`reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L77)：`loadSource` 直接 `.then(file => setLive(...))`，没有任何递增 `requestId` 对比或 `cancelled` 标志。
2. [`reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L53-L69)：`useEffect` 启动异步 `readDeliverable(target.dir)` 前没有先把 `live` 重置为新 `target` 的加载态（且未递增使旧的 `loadSource` 回调失效）。

## 复现

1. 打开含多个引用的交付物，令第一个引用的 `api/cabinet.source` 延迟返回、第二个快速返回，依次点击 Fact 0 与 Fact 1 → 最终画面停在被晚到响应覆盖的 `slow.csv`。
2. 切换打开另一份交付物 `dir: 'deliverables/b'`，在新请求返回前检查页面内容 → 仍显示前一份交付物 A 的正文与核验结论。

## 修复方案（候选，未选定）

- **方案 A（增加递增 `sourceReqRef` + 切换 `target.dir` 时同步重置 `live`）**：
  - 用 `useRef(0)` 记录 `sourceReqId`，`loadSource` 与 `useEffect` 切换交付物时均递增之，回调中校验序号一致才调用 `setLive`；切换 `target.dir` 时在 `useEffect` 头部立即 `setLive({ target, scriptLines: [], sourceLines: [] })`。
  - **代价**：改动集中且完全消除跨引用/跨交付物错配闪烁。
- **方案 B（保留旧交付物并叠加半透明 loading 遮罩）**：
  - **代价**：切换瞬间仍展示前一份交付物的标题与数字结论，与错误来源混淆风险仍在。

## 修好定义

1. 从交付物 A 切换至交付物 B 时立即清理旧正文与引用并使 A 的在途 `readSource` 返回失活丢弃；
2. 正常快速点击不同事实行始终展示最后一次请求对应的原文。

## 验收证据

- [reader-tab.ts](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts): 引入 `sourceReqRef` 顺序守卫及切换目标即时清屏重置。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 BUG-197 交付物切换与迟到响应丢弃测试。
