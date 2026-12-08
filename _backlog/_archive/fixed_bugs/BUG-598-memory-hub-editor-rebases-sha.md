---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-598：记忆与成果的原文/行内编辑器每次 loadAll 都把 expectedSha256 重绑到最新磁盘版本，草稿静默覆盖外部修改

> 严重级别：P1（长期规则 USER.md/MEMORY.md 被无提示覆盖；409 后也没有重载路径）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:127-136 applyFiles 无条件替换 files 与 shas，即使 editingKey===k。
- :156 loadAll 由 manifest.revision/冲突/提案变化触发；:169-175 每个面板动作后 loadAll；:572 刷新也 loadAll。
- :177-181 saveWithUndo 点击时读 shas?.[key] 作为 expectedSha256；:217-219 发送旧 draftText。
- brain-routes.ts:76-81 只有 sha 不匹配才 409，因此刚重绑的 sha 让保存通过。

## 根因（读码确认）

编辑器没有在打开草稿时捕获 baseSha；每次后台刷新把冲突基线推进到新版本。

## 复现

1. 打开 USER.md 编辑原文并输入。
2. 从另一个标签/代理写入该文件，然后在派单/冲突面板触发 loadAll。
3. 保存；200，外部新增内容被覆盖。

## 修复方案（选定）

打开编辑器时捕获 baseSha；保存用它而不是实时 shas；409 时保留草稿并提供「载入磁盘最新内容/保留草稿」，重载后才允许再存。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
