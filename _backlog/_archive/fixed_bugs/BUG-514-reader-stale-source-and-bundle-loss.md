---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-514：阅读器切换文件后仍显示上一份文件的原文行号/高亮；单文件读取失败会清空整个 bundle

> 严重级别：P1（证据面板与文件头不一致，用户会把上一文件的引用当成新文件的；一个文件 404 会让所有文件页签和已加载核验结论消失）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 reader-tab.tsx:78-98：loadDeliverable 成功时同目录分支保留 prev（scriptLines/sourceLines），没有清 sourceTitle/sourceLines/activeFactId；文件 B 加载后仍显示文件 A 的原文。
- 错误分支 setLive({ target, scriptLines: [], sourceLines: [], error }) 是全新对象，bundle 被丢弃；source-linked-reader.tsx:201-208 的 tab bar 依赖 bundleFiles，随即消失。
- 实机：文件 A 滚到底切文件 B 后，evidence 页仍可命中 A 的 L### 高亮。

## 根因（读码确认）

文件切换复用同一 live state，只更新 bundle，没有把来源摘录与 activeFactId 归零；读失败用全新 state 替换而非保留上次成功 bundle。

## 复现

1. 打开含 ≥2 文件的交付，进入「算术表与原文行号」，点一个引用（加载文件 A 的来源）。
2. 点文件 B 的 tab。
3. 观察文件 B 的事实列表仍配着 A 的原文行号/高亮；若 B 读取失败，页签与核验表全部消失。

## 修复方案（选定）

切换文件时清空 sourceTitle/sourceLines/activeFactId 并显示按文件 loading；读失败保留 bundle 与页签，在当前文件位显示可重试错误。

## 修好定义

切文件后旧来源摘录不残留；单文件失败不清空 bundle/页签；错误可重试。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
