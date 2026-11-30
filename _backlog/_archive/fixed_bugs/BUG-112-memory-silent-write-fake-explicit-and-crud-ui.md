---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-112：长期记忆静默直写且将模型引申虚标为 `user-explicit`，面板缺来源质询并退化为纯文本行 CRUD

> 严重级别：P1（信任与记忆治理级）｜发现：2026-12-01（12-01 实录核查 + 11-30 记忆重设计笔记对照）｜状态：已修（审查：agent — 标签诚实/冲突冻结/溯源四动作复核 + 全量测试与门禁 ｜ 去向：none）

用户只说了一句口语，系统在未经确认的情况下直接把「原话 + 模型自行引申的管理原则」整段写进 `USER.md`，并打上 `origin: "user-explicit"` 标签；10 分钟后底部「撤回」提示过期消失，用户点开「记忆与成果」面板只能看到一行没有来源、没有置信度、没有作用域、只能手动改字的纯文本，完全不知道「它凭什么记这个」。

## 现象与现场证据

1. **承诺与行为矛盾（静默直写 + 假原话标签）**：
   - `runtime/harness-home/cabinet/USER.md` 第 3 行明示：`幕僚未经确认不会私自改写本文件`。
   - 现场实录 `runtime/harness-home/cabinet/shared/memory-proposals.json`（`mp-0f290997-4`，2026-11-30T16:19:12Z）：用户客厅原话仅表达「研发是生力军，一定要让他们高兴」，系统直接落盘 `status: "applied"` 进 `USER.md`，整条内容被扩写为：
     > `**研发团队定位**：研发是公司核心生力军，设备/工具类投入优先考虑士气与留人，不得以纯降本口径简单驳回；但预算纪律仍要守——用"先给态度+给替代路径+给时间表"的方式处理，而不是拖着不答复`
     却仍被标成 `"origin": "user-explicit"`。
2. **10 分钟后溯源蒸发，面板退化为表单/文本 CRUD**：
   - 打开「记忆与成果」面板或会话顶部「TA 记得的」页签，每条记忆仅展示 markdown bullet 原文与一个行内编辑铅笔图标（或整文件 `<textarea>`），看不到来源会话、原话引用、作用域、置信度、有效期/复审点，也无法点「为什么记这个？」跳回原会话，更无自然语言改写 diff 与版本留痕。

## 根因（已确认，读码）

1. **干净会话下无质询直写，且无条件标 `user-explicit`、绕过冲突队列**：
   - [brain-hooks.ts:264-293](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L264-L293)（`remember_preference`）仅在 `taint.untrustedInput === true` 时才落为 `status: 'pending'`；非 web-tainted 会话直接 `atomicWriteFileSync` 落盘并置 `status: 'applied'`，且 `:243` / `:286` 写死 `origin: 'user-explicit'`，不区分用户逐字原话与主理人综合引申，也不检查与已有记忆是否冲突（冲突队列仅在后台 reflection 路径使用）。
   - `remember_preference` 工具 schema（[brain-hooks.ts:194-198](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L194-L198)）缺失 `sourceQuote`（原话引用）、`synthesis`（引申部分）、`scope`（作用域）、`confidence`（置信度）、`reviewTrigger`（复审条件）字段。
2. **回执 10 分钟硬过期，前端记忆面板完全不消费来源元数据**：
   - [cabinet-routes.ts:156-171](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L156-L171)（`selectActiveMemoryProposals`）用 `RECEIPT_TTL_MS = 10 * 60_000` 与 `.slice(-6)` 截断历史回执；
   - [memory-hub-panel.ts:65-88](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L65-L88) 与 [session-views.ts:172-183](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L172-L183) 仅通过 `parseMemoryItems` 把 markdown 文件切行渲染为可编辑列表，既不关联 `memory-proposals` 历史溯源，也不提供「对（升为长期）/ 改（生成新版本与 diff）/ 别记（撤销并剔除依据）/ 为什么记这个（展开原话并跳回会话）」四动作。

## 复现

1. 在干净的客厅会话中对主理人说一句口语偏好（如「研发是生力军，要让他们高兴」）；
2. 观察 `USER.md` 与 `shared/memory-proposals.json`：未经确认已直接写入含引申的长句且 `origin` 标为 `user-explicit`；
3. 等待超过 10 分钟或打开左侧「记忆与成果」面板查看该条记忆：界面上无来源会话、无原话/引申区分、无置信度/作用域/复审点，只有纯文本行编辑框。

## 修复方案（已选）

1. `brain/proposals.ts`：`MemoryProposalRecord` 增 `sourceQuote / synthesis / scope / confidence / reviewTrigger`，`origin` 增 `model-synthesis`；读取兼容旧记录。
2. `brain-hooks.ts`：`remember_preference` schema 增上述字段；仅 `sourceQuote` 逐字原话才标 `user-explicit`，含引申即 `model-synthesis` 且写入行显式分离「原话 / 综合」；写入前跑冲突检测，冲突进 `conflicts` 队列而非静默覆盖。
3. `cabinet-routes.ts`：回执不再 10 分钟硬过期——`state` 增 `memoryProposalHistory`（最近 40 条，含已应用），待办仍走 `memoryProposals`。
4. `memory-hub-panel.ts` / `session-views.ts`：每条记忆按 bullet 匹配最近来源记录，展示来源会话、原话/综合标记、作用域、置信度、复审点，并提供「对 / 改 / 别记 / 为什么记这个」四动作。
5. 测试：core 记录兼容 + host 标签诚实 + client 四动作。

## 修好定义（判据，非计划）

- **来源与标签诚实**：`user-explicit` 仅允许用于用户逐字原话；含主理人引申/综合的内容必须显式分离标注（原话引用 vs 主理人综合），允许用户单独否掉引申而不丢原话。
- **写入前质询与冲突显式提示**：新记忆/改写口径在生效前（或可追溯确认回路中）必须给出冲突检查提示，不得静默覆盖旧口径，也不得在 10 分钟后丢失来源记录。
- **记忆卡四动作落地**（对齐 11-30 重设计口径）：
  1. 任意记忆在面板中 3 秒内可见「来源会话 + 原话/综合标记 + 作用域 + 置信度 + 复审点（假设类必带）」；
  2. 提供「对 / 改（保留旧版与 diff）/ 别记（彻底撤销剔除）/ 为什么记这个（查看原话并跳回源会话）」四动作。

## 关联

- 来源设计口径：`runtime/harness-home/cabinet/desk/cabinet-memory-schedule-redesign-2026-11-30.md` 与 `runtime/tmp/ux-research/cabinet-ux-research.html`（根源 E / 原则四）。
- 关联兄弟卡：[BUG-114](BUG-114-routines-schedules-no-provenance-and-opaque-trigger.md)（日程与例程同源反查）。

## 修复落地（证据）

- `brain/proposals.ts`：`MemoryProposalOrigin` 增 `model-synthesis`；记录增 `sourceQuote / synthesis / scope / confidence / reviewTrigger`（读取兼容旧记录）；新增 `composeMemoryBullet`（落盘行显式「原话 / 引申」分离）、`findConflictingLine`、`findProposalForLine`。
- `brain-hooks.ts`：`remember_preference` schema 增上述五字段；只有「有原话且无引申」才标 `user-explicit`，否则 `model-synthesis`；同名标题口径不一致且未显式 `replaces` 时**冻结进 `shared/conflicts.json`** 并返回 `conflict_queued`，不再静默覆盖。
- `cabinet-routes.ts`：`state` 增 `memoryProposalHistory`（最近 40 条，全状态、无 TTL）；回执 TTL 只影响 Dock 瞬时提示，来源记录不再 10 分钟后消失。
- `memory-hub-panel.ts`：每条记忆挂来源行（原话/引申/后台归纳标记 + 作用域 + 置信度 + 复审点 + 来源会话）与「对 / 改 / 别记 / 为什么记这个」四动作（`别记` 走 revert 彻底剔除，`为什么记这个` 展开原话并可跳回源会话）。
- 证据：`tests/core/bug-109-114-contracts.spec.ts`（组合行、冲突识别、行→记录反查）；client 用例（来源行字段、四动作、revert 打到路由）。
- 回归：污点轮 pending 提案链路不变（S3 记忆用例保持绿）。
