---
status: 已定性
opened: 2026-12-03
---

# 主对话与子对话空间分离交互（方案 A+ 终版 · DSH-Native-First）

> 状态：已定性 ｜ 立题：2026-12-03
> 问题：当前左栏继承传统 DSH 扁平会话列表，主对话与子对话在视觉与交互上“一视同仁”，非技术管理者极易迷路或误操作。如何在**最大化借力 DSH 原生组件与机制、最小化自造轮子且零碰 `vendor/dsh`** 的前提下，打磨出对管理者零门槛、零焦虑的终版交互？
> 历史消费者：[261204-executive-ux-lobby-and-matter-brief.md](../../settled_issues/261204-executive-ux-lobby-and-matter-brief.md)（已结，2026-12-04）
> 产出的卡：[261204-executive-ux-lobby-and-matter-brief.md](../../settled_issues/261204-executive-ux-lobby-and-matter-brief.md)（已结，2026-12-04）
> 结论：采用 **方案 A+（DSH-Native 终版）**——全仓仅保留一处极薄单槽阴影覆盖（`sidebar.workspaces` `priority: -10` ~180 行行动看板薄壳，100% 消费原生 `useSessions` / `useSessionStatus` / `useWorkspaces` / `uiWorkspace` / `ui-primitives`，呈现「私人主理人永驻大锚点 + 手头的事按行动优先级分桶」），底部工具栏迁至 `sidebar.footer.action`，Brand 安全回主场并隐藏 `⊕ 新会话`；其余 5 项能力彻底砍掉自造、直接复用 DSH 原生机制——拍板走原生 **`ui-user-questions`**（`ask_user_question` + `(推荐)` 自动高亮芯片）、窄屏自动收左栏交给原生 **`ui-layout`**、幕僚透视复用原生 **`ui-subagent`**、交付物走原生 **`ui-deliverables`** 并仅在右栏单槽叠加 `SourceLinkedReader` 离线复算核验、归档与撤销走原生 **`uiWorkspace.archiveSession`**；主画布凭 `data-dsha-surface` 呈现纯白主场 vs 暖纸卷宗双境，单点提醒降噪，静默立项且支持主场随口转交。
> 归档：2026-12-04（随唯一消费者的产出卡同次改动结卡归档）

## 终版材料（唯一保留）

| 文件 | 作用 | 日期 |
|---|---|---|
| [261204-final-ux-spec.md](261204-final-ux-spec.md) | **终版规范（DSH-Native-First）**：产品/工程双铁律、5 处原生减法对照表、~180 行左栏薄壳设计、去黑话词汇表与 3 切片落点 | 2026-12-04 |
| [proto-final-executive-ux.html](proto-final-executive-ux.html) | **终版视觉与交互原型**：验证静谧高管书房深/浅双态、左栏行动看板、暖纸事项活卷宗、右栏核验/幕僚透视、防说错转交与静默立项 | 2026-12-04 |

## 已淘汰方案（已清理草稿，仅留淘汰标记）

| 方案 | 状态 | 淘汰原因 |
|---|---|---|
| 方案 A（v1 初版：永驻客厅 + 右侧子对话双聊天框抽屉） | **已淘汰** | 同屏双输入框与 13 寸屏严重挤压；占用右栏与 `SourceLinkedReader` / `subagentchat` 冲突；残留大量「主/子对话」「隔离区」黑话与 5 处重复橙灯告警；初版稿件与原型已清理 |
| 方案 A+ 早期自造版（自建芯片拍板框 + 自写窄屏收轨 + 自画幕僚下拉） | **已淘汰** | 在 DSH 已有原生 `ui-user-questions` / `ui-layout` / `ui-subagent` / `ui-deliverables` 之外重复造轮子，已全部收归本 DSH-Native 终版 |
| 方案 B（树状挂靠 + 沉浸房间） | **已淘汰** | 左栏树状连线在多事项场景下扫读效率低于按行动优先级分组的状态看板 |
| 方案 C（零列表极简胶囊台） | **已淘汰** | 横向顶部胶囊在活跃事项增多时难以快速扫读与回溯 |
