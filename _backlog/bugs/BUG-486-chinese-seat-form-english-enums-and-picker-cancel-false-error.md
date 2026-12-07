---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-486：「我的幕僚」中文表单泄露原始英文枚举值，且取消系统目录弹窗误触发错误横幅

> 严重级别：P1（中文桌面主理人 UX 违约 + 正常取消操作误报错误：在中文界面打开「我的幕僚 → 新增/编辑席位 → 高级设置」，推理深度下拉直接露出 `inherit`/`off`/`low`/`medium`/`high`/`max`，已授权目录与已挂载知识库标签直接露出 `confidential`/`internal`/`public`；且点击「选目录 / 选择目录」后用户正常点「取消」返回 `null` 时，代码误把取消当成失败去调网页浏览并弹出「未选择目录（当前环境不支持网页目录浏览…）」警告横幅）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe1` Section 7、`probe2` TEST 5 与 `cabinet-panel.ts` 源码审计）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe1-audit.mjs` Section 7）采集中文界面 `dsha-seat-form` 下拉项：
  - 推理深度 `<select>` 选项文本为 `["inherit","off","low","medium","high","max"]`（零中文化）。
- 实机 Chrome CDP（`probe2-interactions.mjs` TEST 5）在中文界面添加授权目录后渲染行：
  - `"relative/bad/path [只读 · confidential]"`（`confidential` 未翻译，而同一行下拉框里已翻译为「机密/内部/公开」）。
- 读码 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 133–140 行：
  - `uiw.pickDirectory().then(p => { if (p) { ... } else browseDir(target) })`——按 DSH `ui-workspace` 契约，系统弹窗正常打开后用户点「取消」会 resolve `null`，此时不应降级去调 `listDirectory`（在不支持网页浏览的环境下会立即弹出黄色错误横幅），只有 `pickDirectory` 抛出能力异常（reject）或不存在时才应降级。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)：
  - 第 397–398 行直接将 `['inherit','off','low','medium','high','max']` 既作 `value` 又作显示文案；
  - 第 403、408 行直接插值原始 `k.classification` / `d.classification ?? 'confidential'` 而未通过双语标签 helper；
  - 第 138 行把 `pickDirectory()` 正常取消返回的 `null` 与 `pickDirectory` 抛错混为一谈。

## 复现

1. 中文模式下打开「我的幕僚 → 新增专席 → 高级安全与权限设置」。
2. 查看「推理深度」下拉框显示 `inherit/off/low/medium/high/max`，添加一条授权目录后显示 `[只读 · confidential]`。
3. 在「高级设置」点击「选择目录」，在系统文件对话框点击「取消」→ 顶部闪出黄色告警横幅。

## 修复方案（候选，未选定）

- 方案 A（推荐）：
  1. 在 `cabinet-panel.ts` 增加 `effortLabel(e, lang)` 与 `dirClassLabel(c, lang)`，中文下分别显示「跟随全局/关闭/低/中/高/最高」与「机密/内部/公开」（英文显示清晰首字母大写标签）；
  2. 修正 `pickDir()`：`uiw.pickDirectory()` resolve `null`（用户主动取消）时静默结束不报假错，仅在 `pickDirectory` 未提供或 reject 时才回退 `browseDir(target)`。
  - 代价：纯客户端局部修正，零接口变化。
- 方案 B：仅翻译下拉与标签，保留取消回退 `browseDir`。
  - 代价：桌面端用户点取消系统对话框仍会弹出莫名其妙的网页浏览报错横幅。
