# `_backlog/_archive/fixed_bugs/`

V2 纪元已修复并完成回归验证的缺陷卡归档索引（`status: 已修`）。

| Bug | 标题与修复关联 | 归档日期 |
|---|---|---|
| [BUG-075](BUG-075-pickdir-null-fallback-and-notice-tiers.md) | 工作台「选择目录」取消/Web 返回 null 未降级目录浏览器，且校验提示条缺乏语义分级与矛盾并存 | 2026-11-28 |
| [BUG-076](BUG-076-duplicate-cabinet-workspace-and-deliverable-author.md) | 左栏出现重复「高管幕僚台」工作区，且交付物未联动作者席位与归属徽章 | 2026-11-28 |
| [BUG-077](BUG-077-reader-wide-two-col-and-redundant-close.md) | 右栏溯源阅读器全屏模式未做左右双栏对照，且头部存在冗余「关闭」按钮 | 2026-11-28 |
| [BUG-078](BUG-078-cabinet-forms-brain-linecount-and-audit-polish.md) | 席位表单缺标签与克隆剥离清单、空白会话缺席位标识、记忆编辑器缺实时行数且审计表缺表头色标 | 2026-11-28 |
| [BUG-079](BUG-079-desk-relocate-remount-loss-and-workspace-split.md) | 工作台搬家重挂载丢失 6 步反馈，且有活对话时无加载态并导致左栏分裂出双「高管幕僚台」 | 2026-11-28 |
| [BUG-080](BUG-080-conflict-accept-stale-memory-editor.md) | 「档案与冲突」采纳新观察落盘后，上方编辑器未同步刷新导致后续保存静默覆盖 | 2026-11-28 |
| [BUG-081](BUG-081-lite-ifc-audit-missing-decision-outcome.md) | Lite-IFC 审批审计流水仅记录发起询问（asked），缺失高管最终「允许一次 / 拒绝」裁决记录 | 2026-11-28 |
| [BUG-082](BUG-082-audit-table-nowrap-horizontal-overflow.md) | 审计流水表格复用 `.dsha-reader-table` 末列 `white-space: nowrap` 导致「详情」列严重水平溢出卡片并在右缘裁断 | 2026-11-28 |
| [BUG-083](BUG-083-edit-active-seat-preset-session-mismatch.md) | 编辑活跃席位切换能力档位后，席位卡宣称新档位但绑定会话仍停留在旧档位 | 2026-11-28 |
| [BUG-084](BUG-084-rotate-seat-revision-race-and-unhandled-error.md) | 左栏「开启新篇章」轮转遇并发更新抛 `revision conflict` 未捕获异常，且旧日程可能在清单提交失败前已被删除 | 2026-11-28 |
| [BUG-085](BUG-085-hero-seat-chip-overflows-narrow-center-stage.md) | 右栏狭窗打开时空白会话 Hero 席位胶囊撑破中栏，底部出现横向滚动条 | 2026-11-28 |
| [BUG-086](BUG-086-reader-global-escape-closes-tab-from-outside.md) | 右栏溯源阅读器全局监听 `Escape` 劫持焦点：输入框或别处按 `Esc` 误关闭右侧栏 | 2026-11-28 |
| [BUG-087](BUG-087-brain-editor-unsaved-edits-wiped-on-tab-or-conflict.md) | 「档案与冲突」编辑器切换主 Tab 或采纳冲突时静默清空未保存修改 | 2026-11-28 |
| [BUG-088](BUG-088-long-unbroken-text-overflows-conflict-diff-and-reader.md) | 长无空格 URL/路径撑破记忆冲突对比栏与右栏阅读器条目导致横向溢出与裁切 | 2026-11-28 |
| [BUG-089](BUG-089-cabinet-local-notice-masks-store-error-and-no-dismiss.md) | 本地提示掩盖 `state.error` 网络报错且错误横幅无关闭按钮、透出英文 | 2026-11-28 |
| [BUG-090](BUG-090-ambient-dock-memory-slice-splits-surrogate-emoji.md) | Ambient Dock 记忆提案用 UTF-16 `.slice(0, 32)` 截断把多字节 Emoji 劈成乱码 `\uFFFD` 且缺省略号 | 2026-11-29 |
| [BUG-091](BUG-091-ambient-dock-action-error-silent-in-chat-view.md) | 主对话视图操作 Ambient Dock 失败时静默吞错、对话界面零报错反馈 | 2026-11-29 |
| [BUG-092](BUG-092-seat-direct-open-double-click-race.md) | 幕僚室「1v1 直连」按钮缺少同步重入锁，双击并发发出两次 `/api/cabinet.seat-direct` | 2026-11-29 |
| [BUG-093](BUG-093-ambient-dock-overflow-squeezes-stats-and-hides-counts.md) | Ambient Dock 长文本同现 + 右栏分栏挤扁原生统计条且隐藏多项 Inbox/记忆提案待办计数 | 2026-11-29 |
| [BUG-094](BUG-094-cdp-journey-j1-composer-drift.md) | `pnpm cdp:journeys` J1 超时：探针 `submitComposerPrompt()` 单发假设撞上 Lexical 视图切换竞态，改为可验证重试循环（焦点核对 / 落字校验 / 按钮可用性 / 草稿释放）并翻 CI 为阻塞门 | 2026-11-30 |
