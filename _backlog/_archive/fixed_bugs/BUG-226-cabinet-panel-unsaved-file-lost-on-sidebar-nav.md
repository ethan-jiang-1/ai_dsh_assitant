---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-226：「我的幕僚 → 档案与冲突」编辑 `USER.md`/`SOUL.md` 有未保存修改时，点左栏或主场导航直接无提示丢弃草稿

> 严重级别：P2（用户输入较长规则修改后若误点左栏「记忆 / 规矩」或「私人主理人」，已标记「未保存」的修改瞬间蒸发无任何确认）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore2.mjs`）：
   - 进入「我的幕僚 → 高级设置 → 档案与冲突」，在 `dsha-file-editor` 追加内容 `- 未保存测试条目XYZ`，界面顶部出现橙色标签 `dsha-file-dirty`（「未保存」）；
   - 点击左栏底部「记忆」（`dsha-footer-memory`）；
   - 实测结果：`{"found":true,"dirtyTag":true,"confirmModal":false,"onMemoryHub":true}`——未弹出任何 `NModal` 确认框，面板直接切走，未保存编辑全部丢失。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L86-L115) 的 `guardDirty` 仅挂载在面板内部的文件下拉框 `onChange` 与子页签 `switchTab`（`seats`/`brain`/`deliverables`/`audit`）上；
- 当用户通过左栏 `ActionBoard`（`私人主理人` / 专项行）、底部 `FooterUtilities`（`记忆` / `规矩`）、或者点击 `Brand` / `Alt+Cmd+N` 离开 `cabinet` 面板时，`CabinetMainPanel` 直接卸载，没有任何 `beforeunload` / 导航拦截或草稿暂存机制保护 `fileText`。

## 复现

1. 打开「我的幕僚 → 高级设置、原始档案与安全审计 → 档案与冲突」。
2. 修改文本域任意内容，确认出现「未保存」标签。
3. 点击左栏底部「记忆」按钮或左栏「私人主理人」，观察编辑内容：直接切换页面且无任何保存/放弃确认，切回后修改已丢失。

## 修复方案（候选，未选定）

- **方案 A（草稿态提升至 `CabinetClientStore` 或内存 cache）**：将未保存的 `fileText`/`fileKey` 暂存到模块/store 级草稿 map，切走再切回仍保留未保存草稿并保持「未保存」标牌，不阻断导航（代价：需在外部文件被冲突解决或 Memory Hub 修改时处理草稿陈旧冲突）。
- **方案 B（共享确认或精简提示）**：与全局导航/页签切换共享保护提示，或在「档案与冲突」编辑中禁用误触或标明即时自动草稿（代价：Dsh `ctx.layout.selectPanel` 无同步取消钩子，方案 A 在浏览器体验上更可靠）。

## 修好定义

- 「我的幕僚 → 档案与冲突」的未保存编辑草稿（`draft` / `base`）与当前 `fileKey` 提升至模块级草稿缓存（随插件卸载/HMR 清理，保存或确认放弃后清除）；切出面板再返回时自动保留未保存草稿及「未保存」标签，若磁盘内容已变更则提示并提供「放弃草稿」恢复入口。
- 回归测试证明：编辑后卸载并重挂载 `CabinetMainPanel`，未保存内容与 `dsha-file-dirty` 完整保留。

## 验收证据

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：`panelDrafts` 模块级持久化未保存草稿并在切回且磁盘更新时给提示（`registerCabinetPanel` 重置）。
