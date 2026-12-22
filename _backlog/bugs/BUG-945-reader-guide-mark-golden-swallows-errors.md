---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-945：右栏交付指引「设为范例」静默吞掉全部写入错误（() => {}）

> 严重级别：P1（静默吞错 / 零反馈）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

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
