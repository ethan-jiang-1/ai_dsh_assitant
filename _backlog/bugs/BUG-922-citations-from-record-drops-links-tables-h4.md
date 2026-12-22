---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-922：citationsFromRecord 丢弃同条第 2 个起链接且忽略 Markdown 表格与 #### 证据子节

> 严重级别：P1（核验门禁漏检 / 假绿）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/verify/citations.ts:342-358` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `citations.ts:342-358` 使用非全局 `/\[([^\]]+)\]\(([^)\n]+)\)/u.exec(body)`，每条 bullet 只提取首个链接；且只解析 bullet，跳过表格行与 H4 证据小节。
- 实跑探针输出：`P_CIT_MEMO: {"cits":["a.md"],"table":0,...}`（`missing.md` 在同条第 2 个链接和表格中均被彻底丢弃）。

## 根因（读码确认）
- 引用提取正则缺少全局迭代与表格/H4 语法支持，导致假引用既绕过 `checkCitations` 也绕过机密引用污点跟踪。

## 复现
1. 调用 `citationsFromRecord("## Evidence\n- [ok](a.md) and [fake](missing.md)")`（仅返回 `a.md`）。
2. 调用 `citationsFromRecord("## 证据\n| Claim | Source |\n|---|---|\n| foo | missing.md |")`（返回 `[]`）。

## 修复方案（候选，未选定）
- 方案 A：将链接正则改为 `matchAll` 全量提取，支持提取 `##/###/####` 证据段及 Markdown 表格行内的文件引用（代价：需确认不误报纯描述性表格列）。
- 方案 B：仅将 bullet 内链接改为 `matchAll`（代价：表格与 H4 仍漏检）。
