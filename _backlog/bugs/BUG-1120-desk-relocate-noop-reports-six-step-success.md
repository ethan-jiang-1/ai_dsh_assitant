---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M11, M8]
---

# BUG-1120：工作台搬到等价路径时 host 返回 noop，客户端仍显示「已 6 步无损搬家」

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：`host/routes/state-and-seat.ts:957-964` 在 canonical path 等于当前时返回 `{ok:true,noop:true,...}`；`client/contract/api.ts:394-414` 的 deskOp 只判 `data.ok` 就设 `relocate.state='done'`；`cabinet-panel.tsx:585-597` 的 relocateNotice 把它渲染成「工作台已 6 步无损搬家」。

## 最早可拦截层
- 层：client happy-dom：deskOp 收到 `{ok:true,noop:true}` 不应把 relocate.state 设 `done`/不应出现「6 步无损搬家」成功态；应提示“已经是该目录”。或 host route spec 校验该响应 shape 与 UI 约定。

## 现象与现场证据
- `state-and-seat.ts:962-963`：当前 desk 的 canonical path 与输入相同（如经 symlink / `/a/b/../b` 这类 canonical 归一）→ `{ok:true, noop:true, message:"工作台已经是该目录，未做任何搬移。"}`，无 migration/outcomes。
- `api.ts:400-418` 的 deskOp 忽略 `noop`；只要 `data.ok` 就 `relocate.state='done'`、`relocatedAt=at`、`await this.refresh()`。
- `cabinet-panel.tsx` 把 `relocatedAt != null`/state done 渲染成「工作台已 6 步无损搬家」与（因 migration 缺失）回退文案。用户看到一次假的成功搬家（实际一点没动），甚至还可能以为工作台换了。
- 正常同字符串路径被 `requestRelocate` 的 trim 比较拦住；经等价路径（尾随/段归一/软链）即可到达 host 的 noop 分支。

## 根因（读码确认 / 假设）
客户端 `deskOp` 没处理 `noop:true`，把它与真搬家共用 `state:"done"` + 成功提示路径；host 有正确 noop 信号但被消费端丢了。

## 复现
1. 我的幕僚 → 高级设置 → 「工作台路径」填当前 desk 的等价写法（如 `/…/cabinet/desk/./` 经 trim 后 canonical 相同，或经符号链接的路径）。
2. 点「切换并搬家」→ 确认。
3. 网络响应 `{ok:true,noop:true,message:"…未做任何搬移"}`；UI 仍显示「工作台已 6 步无损搬家」（`relocatedAt`/done）。
4. 期望：提示“已是该目录，无需搬家”，不进成功搬家态。

## 修复方案（候选，未选定）
- 方案 A：`deskOp` 在 `data.ok && (data as {noop?:boolean}).noop === true` 时不设 done，返回一个 noop 标志让 panel 提示「已是该目录」。
- 方案 B：host 的 noop 响应改用 `{ok:false,errorCode:'desk_unchanged'}`；但语义上 noop 是成功。
- 补一条 noop 路径的 client 单测。
