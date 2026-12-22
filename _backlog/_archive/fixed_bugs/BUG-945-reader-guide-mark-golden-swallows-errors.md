---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-945：右栏交付指引「设为范例」静默吞掉全部写入错误（() => {}）

> 严重级别：P1（静默吞错 / 零反馈）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
对照 `createReaderTabBody:177-185` 读码审计 `packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:307-318`。

## 现象与现场证据
- 源码 `reader-tab.tsx:307-318`：`void store.growthOp({ action: 'toggle-golden', ... }).then(() => { toastOk(...) }, () => {})`。
- 当后端返回 4xx/5xx 或断网时，失败回调为空函数，UI 零错误提示且按钮无变化。

## 根因（读码确认）
- 遗漏了与正文页签一致的错误处理与 `toastErr`。

## 复现
1. 拦截 `POST api/cabinet.growth` 返回 500，在右栏交付指引点击「设为范例」。
2. 观察零 toast、零横幅报错。

## 修复方案（候选，未选定）
- 方案 A：在拒绝分支调用 `toastErr(fmtErr(err, lang))`（对齐 `createReaderTabBody`）（代价：极小）。
- 方案 B：抽取共享 `toggleGoldenWithToast` helper（代价：极小且消除重复）。

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-943/944/945` — 挂载真实 ToastOverlay 触发 `dsha-guide-golden-d-1` 失败，断言警告 toast 呈现。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：单次异步错误反馈。
- 相反证据：成功切换仍弹「已更新范例标记」。
