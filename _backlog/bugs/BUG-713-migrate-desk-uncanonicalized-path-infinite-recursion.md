---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-713：migrateDeskContents 用未规范化的 host.deskDir 对比规范化的 newDeskDir，macOS /var 下子目录搬家触发无限递归

> 严重级别：P1（macOS 上将工作台搬至子目录会无限拷贝直至 ENAMETOOLONG 或撑爆磁盘）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/data-model.md` 的 desk 搬家合同与 `seat-lifecycle.ts` 的 `migrateDeskContents`，静态确认 `oldDeskDir` 未 canonical 化而 `newDeskDir` 已 canonical 化，macOS `/var` 前缀失配导致 `targetInsideSource` 恒 false 的无限递归。

## 现象与现场证据
- 读码检查 [seat-lifecycle.ts](../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L531-L560) 与 [seat-lifecycle.ts](../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L622)：调用点传入未规范化的 `host.deskDir` 与已规范化的 `canonicalPath`；L535 用字符串前缀 `newDeskDir.startsWith(`${oldDeskDir}${sep}`)` 判定包含关系。

## 根因（读码确认）
- macOS 上 `host.deskDir` 为 `/var/folders/.../desk` 而 `canonicalPath` 为 `/private/var/folders/.../desk/sub`；因前缀不等，`targetInsideSource` 恒为 `false`，递归遍历 `sub/` 并将其反复拷进 `sub/sub/`。

## 复现
1. 在 macOS 上令 `host.deskDir = "/var/folders/.../desk"`。
2. 调用 `relocateDeskDir("/var/folders/.../desk/sub")`，观察 `targetInsideSource` 为 `false` 并无限创建 `sub/sub/sub/...`。

## 修复方案（候选，未选定）
- 方案 A：在 `migrateDeskContents` 入口先用 `resolveCanonicalSync` 规范化 `oldDeskDir` 与 `newDeskDir`（darwin/win32 上大小写折叠并用 `isInsideDir` 判断），且调用点直接使用 `currentDesk.canonicalPath`（代价：无）。
- 方案 B：在 `validateDeskDir` 禁止将新工作台设在当前工作台目录内部（代价：不允许搬家至子目录）。
