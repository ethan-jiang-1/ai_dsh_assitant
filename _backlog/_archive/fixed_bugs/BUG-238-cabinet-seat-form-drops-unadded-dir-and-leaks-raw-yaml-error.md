---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-238：「我的幕僚」席位表单未点「添加」的授权目录在保存时静默丢失，且非法色值直接暴露英文后端校验原文

> 严重级别：P2（用户填好业务目录路径后直接点「保存」，路径被悄悄丢弃且无提示；色值格式有误时提示生硬英文 schema 报错 `refusing to write invalid cabinet.yaml: ...`）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore4.mjs`）：
   - 在「我的幕僚 → 新增专席」表单中，填写 ID `legal2`、显示名 `法务二号`，色值故意输入非 hex 字符串 `not-a-hex`，在「显式授权业务目录」输入框填入 `/tmp/unadded-dir`（不点击「添加」直接点「保存」）；
   - 界面报错横幅直接显示英文内部校验原文：`"refusing to write invalid cabinet.yaml: cabinet.yaml seats[4].color must be a hex color string"`（同时伴随 `HTTP 400 /api/cabinet.seat`）。
2. 检查 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L66-L75) 与第 193–194 行：
   - `submitDraft` 仅校验证件 ID 与显示名，**既不校验 `draft.color`（`/^[#][0-9a-fA-F]{3,8}$/`）**，也**完全忽略组件状态 `newDirPath`**：若用户在「显式授权业务目录」文本框输入路径后直接点「保存」而未先点「添加」，`draft.authorizedDirs` 仍为空数组，输入路径被静默丢弃；
   - 若直接带入非法 `color` 提交，后端 `seatCandidateRejection` 返回原始英文 `cabinet.yaml seats[N]...` 技术错误，前端原样展示给普通中文用户（违背 BUG-215 去工程术语约定）。

## 根因（读码确认）

- `CabinetMainPanel` 将待添加目录路径存放在独立状态 `newDirPath` 中，`submitDraft` 未将其合并或提示「有尚未添加的目录路径」，且表单缺少对 `color` 等字段的客户端本地化前置校验。

## 复现

1. 打开「我的幕僚 → 新增专席」（或「编辑席位」）。
2. 在「显式授权业务目录」输入框填一个有效绝对路径，不点「添加」直接点「保存」：席位保存成功但授权目录为 0；
3. 或将「色值」改为 `red` / `not-a-hex` 点「保存」：横幅直接弹出英文 `refusing to write invalid cabinet.yaml: cabinet.yaml seats[N].color must be a hex color string`。

## 修复方案（候选，未选定）

- **方案 A**：在 `submitDraft` 中：① 若 `newDirPath.trim() !== ''`，自动并入 `authorizedDirs`（或提示先点击添加/放弃）；② 对 `color` 做 `/^#[0-9a-fA-F]{3,8}$/` 前置中文校验（并在色值框旁配原生 `<input type="color">` 或提示）（代价：~8 LOC）。
- **方案 B**：在前端保留校验提示同时，后端 `cabinet-routes.ts` 对 `seatCandidateRejection` 返回结构化 `errorCode` 供前端翻译（代价：前后端联动改动较大）。

## 修好定义

- `CabinetMainPanel` `submitDraft` 自动并入非空 `newDirPath`（并校验绝对/`~/` 路径），前置本地化校验 `color`（`/^#[0-9a-fA-F]{3,8}$/`）与必填字段，并对后端 schema 校验报错做本地化友好提示。
- 回归测试证明：未点「添加」直接点「保存」仍携带该目录，非法色值在前端拦下并展示中文提示而非 `refusing to write invalid cabinet.yaml`。

## 验收证据

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：`submitDraft` 校验色值/编辑态职责与目录前缀，自动合并未点「添加」的 `newDirPath`，`fmtSeatErr` 映射本地化错误。
