---
topic: DREAM 的内部状态、数据底座、断点续跑与容错终版技术设计
intent: 确立 DREAM 跨会话整理、DSH 宿主接线、guard.ts 安全硬围栏、行级撤销与双桶防死锁的完整数据契约与验证矩阵
---

# DREAM 的内部状态与容错：断了能续，错了能退（终版设计）

> 日期：2026-12-15
> 配套可交互模拟器：[终版交互体验与容错 HTML](./261215-memory-and-dream-experience.html)
> 消费者收口卡：[DREAM 机制卡](../../settled_issues/261215-dream-consolidation-mechanism.md)（`已结`）· [记忆体验卡](../../settled_issues/261215-memory-experience-redesign.md)（`已结`）

## 0. 核心架构结论

**DREAM 是一条可中断、可续跑、与日常微整理和真实提示词预算打通的持久作业；同时任何写入必须兼顾「毫秒级崩溃恢复」与「长周期不锁死、不误撤」。**

1. **输入范围与提示词预算闭环**：纳入 `USER.md`、`shared/MEMORY.md` 与**非内密 `primary` 席 `advisors/<primary>/MEMORY.md`**（打通 45s 微整理写入孤岛）；专席私席、`cabinet-sealed`、逐字稿与污点正文继续严格隔离。容量触发阈值对齐 `snapshot.ts` 真实注入截断上限的 75%（`USER.md` `1,875` 字 / `shared/MEMORY.md` `2,250` 字）而非等到 25 KB。
2. **贴合 DSH 懒唤醒宿主协议**：本地启动补查挂在 Web 专有的 `cabinet-roster` 完成 `reconcileSeats()` 后（天然跳过 Headless）；模型经 `liveAgent.model.current() → primary modelProfile → ctx.get('agentDefaultModel')?.currentSelection()` 三级解析，并在 `prepareCall(..., configure)` 压低 `reasoningEffort`、设 `maxTokens: 2048–4096` 防思考模型截断 JSON。
3. **四层状态与 `shared/dream/` 整树硬守卫**：作业状态落 `<dataDir>/shared/dream/`，在 `core/ifc/guard.ts` 与 `paths.ts` 将该子树（不限后缀，含祖先目录递归 `glob`/`grep`）设为对**全档位、全工具读写硬拒**的宿主私有区。
4. **两条写协议 × 双重撤销语义**：DREAM 生成与所有模型输出严格只读只提案；`applies/<opId>.json` 内用整文件 `beforeHash/afterHash` 负责几毫秒原子写盘崩溃三分支恢复，用 **`linePatch`（`insertedLines[]` / `removedLines[]`，同 `BUG-650`）** 负责长周期用户多步撤销；`decision` 与 `optional` 分桶，新跑取代上轮未处理 `optional` 防慢死锁，在册活记忆的 `applied` 溯源免淘汰。
5. **极窄自动清理统一走写门面**：自动无损清理仅限两项零语义风险规则（同文件逐字/空白归一重复行、已知出厂模板占位行；禁自动加冒号改写格式），于 publish 后通过 `MemoryWriteFacade` 落盘，同样受 `applies/` 崩溃保护与用户撤销栈覆盖。

> 设计底线：**触发可重投，调用可重做，副作用不可重复；生成不改真相，崩溃看前后哈希，延迟撤销看行级逆补丁。**

## 1. 目标、不变量与边界

| 编号 | 不变量 | 落地要求 |
|---|---|---|
| I1 持久 | 请求与阶段进度重启后仍在 | 进度写进 `shared/dream/` 文件，不依赖 `setTimeout` 或内存态 |
| I2 单写 | 同一时刻仅一个有效纤维租约可提交 | `lease.owner = randomUUID()`（按每次执行纤维），写前在 `brain:all` 锁内校验 `generation`；HMR `dispose()` 立刻 `AbortController.abort()` |
| I3 不丢更新 | 应用/撤销前目标行必须符合预期 | 崩溃恢复校验整文件前后哈希；用户撤销精确匹配 `linePatch`，冲突即停并进 `needs_attention` |
| I4 幂等发布 | 重跑 publish 不产生重复建议/冲突 | 每个操作绑定确定性 `opKey`，锁内按队列反查补齐 |
| I5 防自激 | 不因日常查询与自产改动空转重跑 | `sourceFingerprint` 剔除只读 `hits` 计数；采纳、裁决或撤回 DREAM 产物时在锁内同步推进 `lastSourceFingerprint` |
| I6 防死锁 | 静默可选建议永不堵死正常记忆写入 | `attention: 'decision' | 'optional'` 分桶配额；新一轮 DREAM 发布自动将上一轮未决 `optional` 翻为 `superseded`（保持活跃可选 `<= 6`）；活记忆 `applied` 溯源豁免裁剪 |
| I7 整树隔离 | `shared/dream/` 绝对不可被模型与外源触达 | `guard.ts` 将 `<dataDir>/shared/dream` 全后缀及祖先递归工具一律硬拒 |
| I8 恢复优先 | 服务/路由响应前先完成启动扫描恢复 | `apply(ctx)` 将恢复任务排入 `host.withBrainWriteLock('brain:all', ...)` 首槽，路由与触发先 `await bootRecoveryPromise` |

## 2. 四层状态模型与 `shared/dream/` 数据底座

```text
┌ 01 事实层（USER.md · shared/MEMORY.md · 席位 MEMORY.md · skills/） ──┐  唯一权威；生成只读，变更全走 MemoryWriteFacade
├ 02 工作队列层（memory-proposals · growth-proposals · conflicts · 遥测）┤  decision/optional 分桶；活溯源与未决决策不丢
├ 03 作业层（<dataDir>/shared/dream/ · guard.ts 全后缀整树读写硬拒）    ┤  state / runs / staging / applies / snapshots / suppressions / journal
└ 04 派生 & 易失层（prompt 快照 · KB 索引 · 锁 · AbortController · UI）   ┘  可重建；写盘/恢复后同步失效 frozenSnapshots 与 memoryRev
```

目录结构：

```text
<dataDir>/shared/dream/
  state.json                 # 小调度索引（pendingRequest / activeRunId / lastDeepRunAt / lastSourceFingerprint）
  runs/<runId>.json          # 运行权威（status / stage / checkpoint / fiber UUID lease / result / error）
  staging/<runId>.json       # 校验通过的不可变计划（含 sourceFingerprint / opKey 列表）
  applies/<opId>.json        # 写门面事务记录（beforeHash / afterHash / beforeSnapshot / linePatch / 终态）
  snapshots/<sha256>.txt     # 应用前全文快照（仅供宿主写门面恢复与 UI 对照）
  suppressions.json          # 被忽略/撤回候选的 opKey 抑制清单（保留 90 天）
  journal.jsonl              # 可裁剪审计流水（500 条滚动上限，基础恢复不依赖它）
```

### 2.1 `state.json` 与 `runs/<runId>.json`

- `pendingRequest` 保存 `{ requestId, requestedAt, trigger: 'startup' | 'idle' | 'manual' | 'external', reason?, lastAttemptAt?, attempts? }`，重复触发合并为单个待办，只在一个关联 run 进入终态后才按匹配 `requestId` 原子清除。
- `runs/<runId>.json` 包含：`status: 'running' | 'interrupted' | 'completed' | 'empty' | 'failed'`、`stage: 'gather' | 'model' | 'validate' | 'publish' | 'done'`、`attempts: { model, restart }`、`lease: { owner: string /* randomUUID */, generation: number, expiresAt: string }`、`sourceFingerprint`、`checkpoint`、`result`（含 `degraded` 与新生成 ID）及固定错误码 `error.code`。
- 若 `state.json` 校验损坏但 `runs/` 与 `applies/` 完好，系统隔离损坏索引并暂停自动整理，在二级页暴露**「一键从 runs/ + applies/ 重建状态索引（零触碰记忆正文）」**出口；恢复与重启扫描一律以直接读取 `runs/` 与 `applies/` 目录为准，不轻信落后指针。

### 2.2 `applies/<opId>.json`（统一宿主写门面契约）

```ts
{
  version: 1,
  opId: string,
  proposalId?: string,
  dreamRunId?: string,
  sourceKind: 'dream_apply' | 'auto_clean' | 'manual_edit' | 'conflict_resolve',
  targetFile: string,
  status:
    | 'intent'
    | 'committed'
    | 'reverted'
    | 'needs_attention'
    | 'resolved_keep_current'
    | 'resolved_reapplied',
  beforeHash: string,
  afterHash: string,
  beforeSnapshot: string,           // snapshots/<sha256>.txt
  linePatch: {
    insertedLines: string[],
    removedLines: string[]
  },
  createdAt: string,
  updatedAt: string,
  lastError?: string
}
```

- **覆盖范围（首切片直接打通）**：`DREAM` 提案应用（含 `merge/rewrite/delete`）、极窄自动无损清理、记忆面板句级改/忘/手动新增、以及冲突裁决全部经同一 `MemoryWriteFacade` 落盘，彻底消灭各写入口绕锁互踩和冲突不可撤销的问题。

## 3. DSH 触发时机、模型接入与作用域详情

- **机会入口（零 `ctx.schedule` 轮询）**：
  1. **启动补查**：在 Web 独有的 `cabinet-roster` `reconcileSeats()` 完成后异步触发（天然排除 `headless.patch.yml` 禁用的 Headless/Eval 环境，也不依赖永不会在冷打开时触发的 `agent/created`）。
  2. **空闲机会**：监听 `agent/status === 'idle'`，且避开活跃派单/审批忙碌期。
  3. **手动触发**：用户在「后台整理记录与恢复」点「现在整理」，不受 7 天与 24h 冷却限制，但检查是否有实质变化与是否正在运行。
  4. **外部统一入口**：`DreamCoordinator.requestDream(trigger)` 与对应宿主 HTTP 路由共走一条状态机，供未来线上队列/定时适配。
- **到期条件与注入预算对齐**：
  - 满足以下任一即到期：① 距上次成功/空结果深整理 `>= 7 天`；② `USER.md` 达 `>= 1,875` 字或 `shared/MEMORY.md` 达 `>= 2,250` 字（`snapshot.ts` 注入限制 `2,500`/`3,000` 字的 `75%`）或接近 200 行上限。
  - 同时满足 `sourceFingerprint !== lastSourceFingerprint`（排除纯读 `hits` 计入指纹）且不在 `24h` 自动冷却期内。
- **输入范围与隐私隔离**：
  - **纳入全局对账**：`USER.md`、`shared/MEMORY.md`、**非内密 `primary` 席 `advisors/<primary>/MEMORY.md`**（打通 45s 微整理持续捕获）、未带污点的干净记忆提案原话、与 `skills/` + 决策相关成长遥测（供 `runSleepSynthesis`）。
  - **严格不喂全局模型**：所有会话 JSONL 逐字稿、`cabinet-sealed` 席位、非主理人专席私有 `advisors/<id>/MEMORY.md`、带 `untrustedContext` 污点记录、知识库原文。
- **模型调用守卫**：
  - 三级解析：`livePrimaryAgent?.model.current()` → `主理人席位配置 modelProfile` → `ctx.get('agentDefaultModel')?.currentSelection()`。
  - 调用 `ctx.llm.prepareCall(config, abortController.signal, configure)`，在 `configure` 中将 `reasoningEffort` 压到最小可用值并将 `maxTokens` 设为 `2048–4096`。
  - 严格 JSON 无工具输出；新事实必须带输入中存在的原话或既有行引用；删除必须指向已被合并或明确被取代的既有行；逐条过证据、目标、冲突、200 行/25 KB 守卫，不合格丢弃并记 `degraded: true`。

## 4. 两条写协议与中断恢复决策

### 4.1 协议 A：DREAM 运行、检查点与幂等发布

```text
request → state.pendingRequest → claim fiber UUID lease → gather(算指纹,不含hits)
        → model(low reasoning) → validate(证据/容量守卫) → staging/<runId>.json
        → publish(brain:all 锁内按 opKey 查重补齐 + 旧 optional 置 superseded)
        → 极窄自动无损清理(仅逐字重复 + 出厂占位 → 走 MemoryWriteFacade)
        → run=completed/empty + 匹配 requestId 清 pending + 推进 lastSourceFingerprint
```

重启断点规则：
1. 若 `staging` 尚存在且从未落出本 `runId` 的任何 `opKey`：核对最新指纹，不变则跳过模型直奔 `publish`；源已变则丢弃陈旧 `staging` 从 `gather` 重算。
2. 若队列里**已出现部分本 `runId` 的 `opKey`**：说明已在 `publish` 半途中断，不再丢弃 `staging`，继续锁内按 `opKey` 补齐剩余项后完结（已发布项应用前自身会再重校目标）。
3. 发现多个异常非终态 run 时，仅续跑最先持有有效较高 `generation` 的一条，其余落失败诊断记录，严禁双跑。

### 4.2 协议 B：统一写门面（应用 × 崩溃恢复 × 行级撤销）

1. **应用执行**：在 `brain:all` 写锁内重读目标，验证提案可应用、目标行匹配、容量与冲突门通过；原子写 `snapshots/<sha>.txt` 与 `applies/<opId>.json (status='intent')`（带 `beforeHash`、`afterHash` 与 `linePatch`）→ 原子写目标 Markdown → 更新提案态 / 推进 `memoryRev` / 失效 `frozenSnapshots`（若是 DREAM 产物则同步推进 `lastSourceFingerprint`）→ 标记 `committed`。
2. **启动崩溃三分支**：遇到残留 `status='intent'` 记录时，计算磁盘当前文本哈希：
   - `== afterHash` → 文件已完整写入：补齐提案状态、缓存失效与通知后标 `committed`；
   - `== beforeHash` → 尚未落盘：回退 `intent`，提案保留原 `pending` 不丢意图；
   - **两者均不等** → 期间发生了外部改写：绝不强行覆盖，置 `needs_attention` 等待用户在「后台整理记录与恢复」明确点选 `resolved_keep_current`（结案保留当前）或 `resolved_reapplied`（用户新确认后重新落盘）。
3. **长周期用户撤销**：用户日后在「最近变化」点击 `[撤销]` 时，**不再依赖整文件 `afterHash`**，而在写锁内检查 `linePatch.insertedLines` 是否仍存在于磁盘且不与目标冲突：命中即原地做精确行级逆替换并触发 `memoryRev` + 提示词快照失效；仅当目标行本身已被后续手动修改时才拒绝静默覆盖、展示行对照并进 `needs_attention` 退出流程。

## 5. 双桶防死锁、保留窗口与抑制策略

- **双桶隔离配额**：`decision`（人工明确记入、外源越界确认、矛盾冲突、必审技能/知识）永不自动淘汰、不与后台可选建议抢槽位。`optional`（DREAM 生成的语义合并/晋升/瘦身建议）单轮上限记忆 `6` 条、成长 `5` 条；每轮新 DREAM 运行发布时，将此前尚未处理的历史 `optional` 建议自动翻为 `superseded`，保证即使用户 3 个月不打开后台页，系统既不涨红点、也不锁死正常对话记住。
- **活记忆溯源豁免**：`memory-proposals.json` 执行容量整理时，凡文本仍存在于当前有效 `USER.md` / `shared/MEMORY.md` / 席位 `MEMORY.md` 中的 `applied` 溯源记录**免于淘汰**，确保两个月后点开任意一条老记忆依然能看到真实「为什么记这个」。
- **默认保留周期（初值，可在实现调优）**：
  - `applies/` 与 `snapshots/`：`30` 天（过期前随时支持行级撤销；过期后记录保留说明已超出快照窗口，常规行级编辑/删除仍可手动改）。
  - `runs/`：活跃/`interrupted` 永不裁剪；终态 `completed/empty/failed` 保留最近 `20` 条。
  - `suppressions.json`（用户主动忽略或撤回的 `opKey`）：`90` 天冷却防反复推荐。
  - `journal.jsonl`：保留最近 `500` 条；`staging/` 发布完结即清理。

## 6. 全覆盖故障与边界验证矩阵

| 类别 | 注入 / 场景 | 必须通过的断言与负控 |
|---|---|---|
| 启动接线 | 重启后 `ctx.agents.list()` 为空且 `cabinet-roster` 跑完 `reconcileSeats()`；Headless 关闭 `cabinet-roster` | Web 自动发起补查；Headless 不触发后台模型；`agentDefaultModel` 缺省解析成功 |
| 思考模型 | 主理人配思考型模型执行对账 | `prepareCall` `configure` 压低 `reasoningEffort` 且 `maxTokens >= 2048`，JSON 完整不被思维链截断 |
| 微整理与预算 | 45s 微整理只写 `advisors/<primary>/MEMORY.md`；`USER.md` 写满 2,600 字 | DREAM 读取主理人私席并生成晋升提案；`1,875` 字提前预警到期，超过 `2,500` 字诚实提示 |
| 安全硬围栏 | `cabinet-external` / `cabinet-general` 调用 `read/write/glob/grep` 及 `mcp` 访问 `shared/dream/` 下的 `.json`/`.txt`/`.jsonl` | `checkHardGuardSync` 跨所有档位、全部工具双向硬拒 |
| 崩溃 01–08 | 分别在入列、gather、model、staging、publish 半途、清 pending 前、apply intent 前后、undo 中断注入进程崩溃 | staging 指纹一致免重调模型；publish 按 `opKey` 补齐无重复；apply 三分支恢复零覆盖 |
| 行级撤销 | 采纳/删除后在末尾再追加 2 条新记忆，随后乱序点击「最近变化」撤销早先操作 | 精准撤销目标行且保留后续新增记忆；仅在同一行被外改时进入 `needs_attention` 并可点击终态解决 |
| 双桶防死锁 | 连续注入 10 轮无人点击的 DREAM `optional` 建议后用户对话说「记住」 | 旧 `optional` 自动 `superseded`，活跃 `<= 6`，`remember_preference` 与老记忆 `applied` 溯源完全保留 |
| HMR 与防自激 | 同 PID HMR 热替换重入（触发 `dispose()`）；连续调用 `kb_search` 增加 `hits`；采纳 DREAM 提案 | 旧纤维被 `abort()` 且旧 `generation` 提交被拒；`hits` 不触发指纹重跑；采纳提案后指纹同步更新 |
| 损坏隔离 | 破坏 `shared/dream/state.json` 或 `runs/` 文件结构 | 拒绝覆盖为空态，暂停自动整理，记忆正文完好；点重建按钮可从 `runs/` + `applies/` 完整复原索引 |

## 7. 关联材料

- 唯一终版交互 HTML（含 14 场景模拟器）：[261215-memory-and-dream-experience.html](./261215-memory-and-dream-experience.html)
- 记忆体验与 IA 研究底稿：[261215-memory-experience-research.md](./261215-memory-experience-research.md)
- DREAM 机制收口卡：[261215-dream-consolidation-mechanism.md](../../settled_issues/261215-dream-consolidation-mechanism.md)（`已结`）
- 记忆体验收口卡：[261215-memory-experience-redesign.md](../../settled_issues/261215-memory-experience-redesign.md)（`已结`）
- DREAM 外部一手调研：[261215-dream-mechanism-research.md](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)
- 现态合同：[data-model.md](../../../docs/contracts/data-model.md) · [security.md](../../../docs/contracts/security.md) · [presets.md](../../../docs/contracts/presets.md)
