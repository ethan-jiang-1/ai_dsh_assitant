---
status: 修复就绪
severity: P2
opened: 2026-12-01
---

# BUG-131：「进展与成果 / TA 记得的」底部被悬浮输入框遮挡正文，交接轨摘要泄漏截断 Markdown 表格与半截链接

> 严重级别：P2（阅读体验与内容抛光级）｜发现：2026-12-01（端到端多页签截图实测）｜状态：修复就绪

在会话顶栏切换到「TA 记得的」或「进展与成果」后，页面底部硕大的聊天输入框与悬浮 Ambient Dock 依然盖在卡片正上方，直接遮住卡片正文；同时交接轨卡片里的摘要直接吐出被硬截断的原始 Markdown 表格管道符和半截链接，非常像程序调试日志而不是高管汇报。

## 现象与现场证据

1. 实机截图 `runtime/tmp/ux-e2e-walk/06-lobby-memory-tab.png` 与 `23-lobby-progress-top.png`：
   - 在「TA 记得的」页签，底部输入框 + `• 专事「运营团队大型活动策划」已交付` Dock 直接压在「私人主理人 记住的要点」第 5 条文字上，下半句被硬遮住；
   - 在「进展与成果」页签，同样有悬浮输入框与 Dock 占据下方 ~180px 视野，压在事项卡片上。
2. 实机截图 `21b-matter-ops-progress.png` 与 `27-matter-subagent-splitpane.png`：
   - 交接轨卡片正文直接露出原始截断 Markdown 表格与半截链接：
     - `六份文件的核心要点 | 文件 | 核心（2–3 行） | |---|---| | [01 一页活动总案](deliverabl`
     - `五个决定性数字（全部 cabinet_calc 确定性算出） | | 数字 | 结果`
3. 实机截图 `14-right-sidebar-reader.png`（同时打开右栏阅读器后中间栏变窄）：
   - 活跃专事总览里按钮换行挤压，交付物卡片标题被截断成 `00 结论摘要与默...` / `BBQ 家庭聚会筹...`。

## 根因（读码确认）

1. [session-views.ts:23](../../packages/dsh-smart-assistant/src/client/session-views.ts#L23) 的 `cleanPreview` 只做 `raw.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`#]+/g, '').replace(/\s+/g, ' ').trim()`，未剥离 Markdown 表格分隔符（`|---|---|` / 裸 `|`）、也未清理被 240 字符硬截断产生的半截链接 `[text](deliverabl`；
2. [theme.ts:30](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L30) 中 `.dsha-view-wrap` 的 `padding-bottom: 120px` 小于原生悬浮输入卡 + Ambient Dock 的实际叠加高度（约 180–210px），导致滚到底部仍有一截被遮挡。

## 复现

1. `pnpm start` 打开客厅，切到「TA 记得的」页签，观察底部「私人主理人 记住的要点」是否被输入框与 Dock 挡住；
2. 打开专事 `运营团队大型活动策划` 或 `研发购置设备`，切到「进展与成果」页签，观察交接轨卡片正文是否出现 `|---|---|` 与 `[01 一页活动总案](deliverabl`。

## 修复方案（选定）

- **方案 A（选定）**（清洗表格/半截链接 + 增大底留白并在非对话页签收敛 Dock 干扰）：增强 `cleanPreview`（优先取首个自然结论段、剥离表格行与截断不完整链接、加省略号），把 `.dsha-view-wrap` `padding-bottom` 提升到足以完全避开悬浮输入区的高度（如 `220px`），并按窄容器宽度折叠交付物网格为单列。代价：几乎无风险，纯展示层改造。
- **方案 B（未选，理由见下）**（在宿主保存 `replyPreview` 时就提炼纯文本结论句）：从根上改进 `roster-bridge.ts` 里 `replyPreview` 的生成逻辑，不再原样截断 Markdown 表格进 `dispatches.json`。代价：仅对新派单生效，历史 `dispatches.json` 仍需客户端 `cleanPreview` 兜底。

## 修好定义

1. 交接轨摘要不出现 Markdown 表格分隔（`|---|`）、裸 `|` 列线或被 240 字硬截断的半截链接（`[01 一页活动总案](deliverabl`）；超长内容以省略号收尾。
2. `TA 记得的` / `进展与成果` 滚到底时最后一张卡片完整可见，不被悬浮输入卡与 Ambient Dock 覆盖（CDP 实测最后卡片 `bottom <= composer top`）。
3. 窄分栏（右栏打开）下交付物网格不被换行挤压到标题截断。
4. 测试：摘要清洗纯函数断言（表格行、截断链接、正常链接/加粗保留）+ 客户端 spec 断言视图底留白与窄栏布局类。
