---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-942：dream-tab.tsx 4 个可选建议操作走 useBusyLock 无 catch，失败静默为 unhandled rejection

> 严重级别：P1（静默吞错 / UI 零反馈）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `src/client/panels/dream-tab.tsx:413-419,433-438,463-469,470-476` 与 `src/client/contract/primitives.tsx:218`。

## 现象与现场证据
- 这 4 个按钮回调均未包 `try/catch`（不同于同文件 `runAction:171`）。
- `useBusyLock`（`primitives.tsx:218`）内部执行 `void fn().finally(...)` 无 `.catch()`，后端 4xx/409/500 或断网时 UI 零错误提示且泄漏未捕获 Promise 拒绝。

## 根因（读码确认）
- 可选建议区未使用 `runAction` 错误封装，直接裸调 `lock(async () => ...)`。

## 复现
1. 在 DREAM 恢复面板拦截 `api/cabinet.memory-proposal` 或 `api/cabinet.growth` 返回 HTTP 500，点击忽略或采纳。
2. 观察页面无任何错误提示且控制台出现 unhandled rejection。

## 修复方案（候选，未选定）
- 方案 A：统一改用带 `try/catch` 与 `toastErr` 的封装，并在 `useBusyLock` 内部补充安全错误边界（代价：极小）。
- 方案 B：仅在 4 个回调外补 `try/catch`（代价：其他新增 `lock(...)` 调用仍可能再犯）。

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-935/941/942/946` — 模拟忽略接口返回 500，挂载真实 ToastOverlay 断言错误提示出现且无未捕获 rejection。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：单次异步调用错误边界。
- 相反证据：正常操作路径保持刷新与成功反馈。
