---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-936：ambient-dock.tsx 将外源不可信记忆提案截断至 32 字，双击即可不看全文写入 USER.md/MEMORY.md

> 严重级别：P1（确认闸门绕过 / UI 信息隐藏）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx:94,199-210`。

## 现象与现场证据
- 源码 `ambient-dock.tsx:199-210` 仅展示 `clipText(topProp.bullet, 32)`（全文仅藏在 `title` hover 中）。
- 点击「核对」并不打开 `MemoryHub` 也不展开全文，仅切换文案为「确认写入」；再次点击即发 `confirmUntrusted: true` 写入常驻记忆。
- 对比同文件外源冲突（`:164`）与外源成长提案（`:232`）均强制跳转完整核对弹窗。

## 根因（读码确认）
- 同面板三类风险对象处置口径不一致，且 `riskPropId` 在成功/失败后也未清空。

## 复现
1. 产生一条 >32 字且第 33 字后包含恶意指令的 `untrustedContext: true` 记忆提案。
2. 在右侧/底部 Ambient Dock 连点两次「核对 → 确认写入」，未见全文即永久落盘 `USER.md`。

## 修复方案（候选，未选定）
- 方案 A：外源不可信记忆提案在 Ambient Dock 点击「核对」时与冲突/成长保持一致，跳转至 `MemoryHub` 展示全文与 `NRiskConfirm`（代价：多一次跳转但消除盲确认风险）。
- 方案 B：在 Dock 内就地展开完整 `bullet` 与来源原文再允许二次点击确认（代价：可能拉高 Dock 高度）。
