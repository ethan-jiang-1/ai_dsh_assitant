---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-526：右栏原文行号对二进制文档的 truncated 窗口静默截断，尾部行无声消失

> 严重级别：P1（用户核对长 PDF/DOCX/XLSX 末尾引用时，证据面板只显示窗口边界，无法知道后面还有内容）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- host readSource 返回 {content, truncated, startLine, highlightLines}；cabinet-core/document-reader.ts:507/526 与 reader.ts:295-300 设置 truncated。
- 源码 client/reader/reader-model.ts:155-164 的 buildSourceLines 只读 content/highlightLines/startLine，从不读 truncated；client 全仓 grep truncat 只命中 DirectoryListingView。

## 根因（读码确认）

客户端模型丢掉 truncated 字段，渲染层没有“已截断”提示；文本源另有字符标记，二进制窗口没有。

## 复现

1. 找一条引用长 PDF/DOCX 末尾的交付事实。
2. 打开「算术表与原文行号」。
3. 行号到窗口边界即停止，没有“其余 N 行已截断”。

## 修复方案（选定）

把 truncated（及窗口起止/总行数，若可得）传入 SourceLinkedReader，在证据面板顶部/底部加明确截断提示；必要时提供“继续加载”。

## 修好定义

二进制窗口截断有可见提示；用户知道内容不完整；文本源行为不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
