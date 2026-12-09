---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-528：记忆列表把 YAML frontmatter/编号列表当普通条目，按行号删除会破坏文档结构

> 严重级别：P1（对 `---`/`title:` 点「别记」会拼掉 fence/key 行；点「改」会把结构行改成 `- …`，直接损坏 USER.md）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 contract/cards.tsx:390-399 parseMemoryItems 把非空、非占位行都当条目；:401-407 updateMemoryLine 按行号拼接。
- 纯函数执行：frontmatter 文档返回 [{0,'---'},{1,'title: 画像'},…]；对第 1 行写入会得到 `- 我改的`，原 key/value 丢失。
- 现有 UI 对 frontmatter 行也渲染改/别记按钮。

## 根因（读码确认）

解析器没有限定条目语法（bullet），把结构化 Markdown 行也纳入可编辑集合；按行号回写没有保留结构。

## 复现

1. 在 USER.md 写入 frontmatter（--- / title: 画像 / ---）。
2. 打开偏好与共识；对 title 行点改/别记。
3. 观察 frontmatter 被改写成 bullet 或 fence 被删除。

## 修复方案（选定）

只把合法 bullet 行作为条目；结构行只读展示或排除；写入时校验目标行仍是原条目，否则拒绝并提示。

## 修好定义

frontmatter/编号列表不再出现破坏性按钮；结构行不会被改写；普通 bullet 行为不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
