---
status: 修复就绪
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-713：migrateDeskContents 用未规范化的 host.deskDir 对比规范化的 newDeskDir，macOS /var 下子目录搬家触发无限递归

> 严重级别：P1（macOS 上将工作台搬至子目录会无限拷贝直至 ENAMETOOLONG 或撑爆磁盘）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. migrateDeskContents 比较前把 oldDeskDir/newDeskDir 均 canonical 化（大小写折叠），macOS /var vs /private/var 别名不会误判为不包含；
2. 目标为源目录子目录时不再无限递归（不产生 sub/sub/...）；
3. 回归测试覆盖 canonical 别名场景。

## 修复落地（2026-12-20）

- 变更：`src/host/seat-lifecycle.ts` 把 `migrateDeskContents` 提到模块级导出并先 canonical 化 old/new（darwin/win32 case fold），用 `isInsideDir` 判 target 是否在 source 内；类方法改为薄委托。
- 回归：`tests/host/round1-s1-authorization.spec.ts` BUG-713：alias 路径下迁移到子目录只拷 `a.txt`，不生成 `sub/sub/...`。
