# 数据布局、名册与轮转契约（V2）

## 一、双目录物理布局（Q3）

- **数据根 `<cabinetHome>`**（默认 `<dshHome>/cabinet/`，可通过 `cabinet-host.dataDir` 覆盖）：
  - `cabinet.yaml`：声明式幕僚名册（含 `revision` 乐观并发锁与严格字段白名单）；
  - `USER.md`：高管画像、时区与偏好；
  - `shared/MEMORY.md`：跨席位共识（硬限 200 行 / 25 KB，同时覆盖 `write` 与 `edit`）；
  - `shared/commitments.md`：显式承诺账本（带原话与来源锚点）；
  - `shared/conflicts.json`：记忆矛盾冻结队列（待人二选一）；
  - `shared/confidential/`：仅高密级席位可读的机密资料区；
  - `advisors/<seatId>/{SOUL.md, MEMORY.md, topics/}`：各席自包含目录；
  - `audit/ifc-approvals.jsonl`：跨密级审批审计流水。
- **干净工作台 `<deskDir>`**（默认 `<cabinetHome>/desk/`，无工程 `AGENTS.md`，可通过配置或面板随时更换）：
  - `README.md`、`deliverables/<YYYY-MM-DD>-<slug>/`、`inbox/`。

## 二、声明式席位与安全克隆（Q2）

- 每个席位由声明字段驱动：`id`、`displayName`、`roleSummary`、`preset`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）、`clearance`（`internal` / `confidential`）、`canDispatch`、`canConsult`、`authorizedDirs`、`skills`、`currentSessionId`。
- **安全克隆红线**：克隆席位只复制 `SOUL.md`、`preset`、`skills`、`roleSummary` 与建议节律，**强制剥离** `currentSessionId`、私有 `MEMORY.md`/`topics/`、`authorizedDirs`、凭据与活跃日程。
- **幂等种子与升级安全**：首次缺席时从 `seeds/default-showcase/` 种出起步结构，**包升级永不覆盖已有用户文件**。

## 三、6 步幂等会话轮转与换目录协议

用于「开启新篇章」或更换 `<deskDir>` 时无损迁移活跃根会话与定时日程：
1. `workspaceRegistry.create(targetDeskDir)` 获取 `workspaceId` → `sessionController.create({ workspaceId, agentPreset })` → 立即 `sessionController.rename({ sessionId: newId, title: seat.displayName })`；
2. `workspaceRegistry.pinSession(newId)` 置顶；
3. `ctx.schedule.list({ sessionId: oldId })` 读取活跃日程，camelCase → snake_case 转换（透传非空 `title`，临界过期一次性提醒夹逼至 `now + 5s`）并重建到 `newId`；
4. 确认落盘后逐条 `ctx.schedule.delete({ sessionId: oldId, id })` 清空旧会话日程；
5. 乐观锁 + 原子写更新 `cabinet.yaml`；
6. `workspaceRegistry.archiveSession(oldId)` 归档旧会话（历史全文仍留存于 `session-query-sqlite`）。
