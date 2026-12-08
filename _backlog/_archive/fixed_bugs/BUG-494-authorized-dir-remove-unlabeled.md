---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-494：席位授权目录的 ✕ 删除按钮无 `aria-label`，读屏无法区分要删哪一条

> 严重级别：P1（授权目录行是安全边界；图标按钮无名称，多个目录时读屏只报“button, button, button”，Enter 会无确认地删掉当前行）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `cabinet-panel.tsx`：`btn('ghost', NIcon('Close', 12), () => { setD('authorizedDirs')(draft.authorizedDirs.filter((_, i) => i !== idx)) }, { key: 'del' })`；同一文件其他图标按钮都带 `aria-label`/`title`（刷新、关闭提示、更多操作），这一处遗漏。
- 该行文本是 `${d.path} [${mode} · ${classification}]`，但按钮本身没有名称，也没有 `aria-describedby` 关联路径。

## 根因（读码确认）

授权目录删除按钮只渲染一个被 `aria-hidden` 的图标，没有把所在行路径写进可访问名称；这是手写图标按钮里唯一漏掉标签的实例。

## 复现

1. 进入「我的幕僚 → 新增/编辑专席 → 高级安全与权限设置」。
2. 添加两个授权目录（本地表单草稿即可）。
3. Tab 到每个 ✕：`aria-label === null`、`textContent.trim() === ""`；Enter 立即删除该行。

## 修复方案（选定）

给删除按钮加 `aria-label={t(\`移除授权目录 ${d.path}\`, \`Remove authorized directory ${d.path}\`)}`，并在删除后把焦点移到相邻目录行或“添加目录”按钮，避免焦点丢失。

## 修好定义

每个授权目录 ✕ 的 `aria-label` 含该行路径；读屏能区分并报出“移除授权目录 …”；删除后焦点有合理落点。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
