---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-999：席位修改请求缺失 `expectedRevision`，陈旧页签保存会静默覆写他端收紧的安全边界

> 严重级别：P1（多页签或 CLI 收紧 `authorizedDirs`/`clearance`/`preset` 后，旧编辑表单一键保存即无声还原高权限）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Host）｜状态：排查中

## 抓法
对照所有 `commitManifest` 调用方与 `cabinet-panel.tsx:530` / `state-and-seat.ts:864` 载荷。

## 现象与现场证据
- `cabinet-panel.tsx`（含跨页签持久化的 `panelDrafts.seatDraft`）提交完整席位快照时未带 `expectedRevision`。
- `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts:864` 直接使用服务端现读的 `manifest.revision` 调用 `host.commitManifest`，导致乐观锁只防服务端并发、不防陈旧表单覆写。

## 根因（读码确认）
客户端未在打开编辑表单时锁定 `baseRevision`，服务端接口也未接收并比对 `expectedRevision`。

## 复现
1. 标签页 A 打开席位 X 编辑（看到 `authorizedDirs: [A]`）。
2. 标签页 B（或 CLI）移除目录 `A` 或降级 `clearance`/`preset` 并保存。
3. 标签页 A 点保存 → 返回 HTTP 200 并静默把目录 `A` 和高权限覆写回来。

## 修复方案（候选，未选定）
- 方案 A（推荐）：打开 `SeatDraft` 时记录 `baseRevision: state.manifest.revision` 并随 `mutateSeat` 传递 `expectedRevision`，`state-and-seat.ts` 不一致时返回 `409 RevisionConflictError`。（代价：完整跨页签安全边界并发防护。）
- 方案 B：仅在客户端本地比较 `state.manifest.revision` 告警。（代价：跨页签未刷新前仍可能覆盖。）
