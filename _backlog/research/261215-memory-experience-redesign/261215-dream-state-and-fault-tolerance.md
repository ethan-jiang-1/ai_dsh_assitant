---
topic: DREAM 的内部状态、数据底座、断点续跑与容错
intent: 把 DREAM/记忆整理的内部状态、持久化数据、崩溃/中断/人为与模型错误处理想清楚，形成可实现的系统设计与验证矩阵
---

# DREAM 的内部状态与容错：断了能续，错了能退

> 日期：2026-12-15
> 配套演示：[状态与容错 HTML 深潜](./261215-dream-state-and-fault-tolerance.html)
> 用户 2026-12-15 的要求：「这个机制和内部状态还是有关……需要系统的思考，包括底层的数据支持，另外需要支持容错，整个过程可能是断断续续的……不论是 Agent 犯错，还是人犯错，还是 Agent 跑一会停一会被各种因素打断。」

## 0. 结论先行

**DREAM 不是一次性脚本，而是一条会断、会续、会被打断的持久作业。** 它必须把「做过什么」「现在在哪」「可以安全重试什么」写进文件，而不能依赖内存里的 `Promise`、定时器或当前进程状态。

五个核心结论：

1. **状态分层**：记忆/技能文件是事实源；提案/冲突是工作队列；DREAM 的请求、运行、检查点、应用记录是独立的状态层；prompt 快照、检索索引、UI 列表只是派生物。派生物丢了可以重建，事实源不能丢，状态不能靠猜。
2. **一次整理是一条可恢复作业**：请求持久化 → 领取租约 → 读快照 → 模型对账 → 校验并暂存 → 幂等发布 → 完成。每个阶段有明确检查点和可安全重试的边界。
3. **生成与合入分开**：DREAM 生成阶段只读、不写记忆/技能；用户确认后的「应用」是另一条事务，有自己的意图记录、前后哈希、快照和恢复协议。
4. **幂等靠键，不靠运气**：提案用 `opKey` 去重；发布重跑补缺不重复；应用用前后哈希判断「做过没做过」；旧实例 / 旧租约不能提交。
5. **错误要分类**：模型超时、应用关闭、来源被改、半写、状态文件损坏、人工误批、重复点击、HMR 重入各有不同的检测与恢复方式；不知道安全边界时停止并暴露给人，不覆盖。

> 最简心智：**触发可以丢一次，数据不能丢；调用可以重做，效果不能重复；不知道是否做过，就不再做，先核对。**

## 1. 目标、要求与边界

### 1.1 要保证的不变量

| 编号 | 不变量 | 含义 |
|---|---|---|
| I1 持久 | 被接受的请求和已完成的工作阶段在进程重启后仍存在 | 进程内计时器、内存锁、live agent 状态不能作为唯一依据 |
| I2 单写 | 同一时间只有持有有效租约的实例可以推进/提交该运行 | 防双跑、HMR 重入、旧 Promise 晚到提交 |
| I3 不丢更新 | 写记忆前校验目标仍符合预期 | 外部编辑、并发写、陈旧索引不能静默覆盖 |
| I4 幂等发布 | 发布同一 run 两次不会产生重复提案/冲突 | 以 runId + opKey 判重，必要时从队列反查补齐 |
| I5 崩溃安全应用 | 每次记忆变更要么完整生效，要么可完整还原；不能停在半条改动 | 应用意图 + 前后哈希 + 快照 |
| I6 可逆 | 用户确认错/人改错时能撤销或从快照恢复 | 每条应用有可撤销窗口；冲突时拒绝而不是硬覆盖 |
| I7 有界 | 重试、运行、暂存、快照、日志都有上限；未决提案永不静默淘汰 | 失败不会无限烧钱/涨盘；待审项不会因裁剪消失 |
| I8 隔离 | 状态文件仅宿主可读写；模型/外源不能污染；不引入外部服务 | 不用会话 JSONL 或 `ignorable` 事件存权威状态 |
| I9 派生可重建 | prompt 快照、索引、UI 列表不充当真相 | 状态变更后走既有 revision/失效路径 |

### 1.2 非目标（本阶段）

- 不追求跨机器的严格分布式事务；当前是本地单宿主。未来线上多实例需要把租约/锁/事务后端换成共享存储，但状态机和幂等原则不变。
- 不把所有现有记忆写入入口一次性改完。本设计先覆盖 DREAM 作业与 DREAM 产出提案的发布/应用；现有微整理、手工编辑、`remember_preference` 仍是后续迁移目标（见 §9）。
- 不新增第三方包、外部数据库或外置服务；不修改 `vendor/dsh`。

## 2. 当前状态盘点与缺口

当前已有的宿主文件与边界（详见 `docs/contracts/data-model.md` 与 `security.md`）：

| 状态 | 位置 | 现状 | 缺口 |
|---|---|---|---|
| 事实源 | `USER.md` / `shared/MEMORY.md` / `advisors/<id>/MEMORY.md` / `skills/` 等 | 原子写、位置守卫、200 行 / 25 KB；仅经宿主写入 | 写入方各自写，缺统一的「意图 → 提交」恢复协议 |
| 工作队列 | `shared/memory-proposals.json`、`growth-proposals.json`、`conflicts.json` | 来源分轨、状态机、1-click / 撤销 | 队列有裁剪上限（记忆 40 / 成长 60，`slice(-MAX)`）；未决项可能被静默裁掉，需改为保留未决 |
| 微整理 | `brain-hooks.ts` 空闲/轮转/归档触发 | 无工具模型调用、污点隔离、冲突冻结 | 没有跨文件事务/断点；与 DREAM 的关系未落在同一长作业模型 |
| DREAM | 仍在推敲 | 无现成状态 | 需要 pending / run / checkpoint / apply / undo 的持久数据 |
| 派生 | prompt 快照、KB SQLite 索引、UI state | 可失效/重建 | 恢复应用后必须触发同样的 revision / 快照失效路径 |

关键结论：**现有存储适合「每次写一个文件」，但不适合「一条作业跨多个阶段、多个文件、会被重启」**。DREAM 需要补的是作业级状态与恢复协议，而不是再加一个 JSON 字段。

## 3. 四层状态模型

```text
┌ 事实层 ─────────────────────────────────────────────┐
│ USER.md · shared/MEMORY.md · 席位 MEMORY.md · skills/ │  用户/宿主拥有的内容，DREAM 只读
└──────────────────────────────────────────────────────┘
┌ 工作队列层 ─────────────────────────────────────────┐
│ memory-proposals.json · growth-proposals.json ·        │  待人决定的工作；未决项不可静默裁剪
│ conflicts.json · growth-telemetry.json                │
└──────────────────────────────────────────────────────┘
┌ 作业层（新增） ─────────────────────────────────────┐
│ shared/dream/state.json · runs/ · staging/             │  请求 / 运行 / 检查点 / 租约
│ applies/ · snapshots/ · journal.jsonl                  │  应用意图 / 快照 / 审计
└──────────────────────────────────────────────────────┘
┌ 派生 & 易失层 ──────────────────────────────────────┐
│ 冻结 prompt 快照 · KB 索引 · UI state · 内存锁 · 定时器 │  永远可重建，不作权威
└─────────────────────────────────────────────────────┘
```

- **事实层** 是唯一的记忆真相；DREAM 生成绝不直接写它。
- **工作队列层** 既是用户可见工作，也是 DREAM 发布的目标；它必须与事实层的应用结果有可核对的关系。
- **作业层** 是新增的内部状态，主机私有；它不进入提示词、不向模型开放读写。
- **派生 & 易失层** 的丢失是允许的；重建时必须从事实层和合法工作状态出发。

## 4. 建议的数据底座

新建目录 `<cabinetHome>/shared/dream/`（宿主专属；落地时纳入硬守卫保护，模型不可读写）：

```text
shared/dream/
  state.json                 # 小状态与调度指针：pending / active / 最后指纹
  runs/<runId>.json          # 每次运行的持久状态、阶段、检查点、租约、结果
  staging/<runId>.json       # 通过校验的待发布操作计划（非目标文件的写入）
  applies/<opId>.json        # 一次记忆变更的应用意图 / 前后哈希 / 结果
  snapshots/<sha256>.txt     # 应用前的文件快照（撤销、恢复）
  journal.jsonl              # 追加式审计日志（可选、可裁剪；不充当唯一真相）
```

### 4.1 `state.json`（小而稳定的调度索引）

```ts
{
  version: 1,
  pendingRequest?: {
    requestId: string,
    requestedAt: string,
    trigger: 'startup' | 'idle' | 'manual' | 'external',
    reason?: string,
    lastAttemptAt?: string,
    attempts?: number
  },
  activeRunId?: string,
  lastDeepRunAt?: string,
  lastSourceFingerprint?: string
}
```

- `pendingRequest` 是**未开始或等待再次有机会执行**的请求；同一时间合并为一个待办，重复触发不堆队列。
- `activeRunId` 是指向可恢复运行的索引；**以 `runs/<runId>.json` 的校验结果为准**，`state.json` 里的指针损坏或落后时由扫描 `runs/` 对账修复。
- `pendingRequest` 记录 `requestId`；run 也记录 `requestId`。重启后若某 `requestId` 已有终态 run，就不再重复排队；若 run 仍在进行，则等待/续跑。
- `lastDeepRunAt` / `lastSourceFingerprint` 只在一次运行成功/空结果完成后更新；运行失败/中断不推进「上次整理」，避免把失败算成成功。

### 4.2 `runs/<runId>.json`（一条可恢复运行）

```ts
{
  version: 1,
  id: string,
  requestId: string,
  trigger: 'startup' | 'idle' | 'manual' | 'external',
  status: 'running' | 'interrupted' | 'completed' | 'empty' | 'failed',
  stage: 'gather' | 'model' | 'validate' | 'publish' | 'done',
  attempts: { model: number, restart: number },
  createdAt: string,
  updatedAt: string,
  finishedAt?: string,
  heartbeatAt?: string,
  lease?: { owner: string, generation: number, expiresAt: string },
  sourceFingerprint?: string,
  checkpoint?: {
    stage: 'gather' | 'model' | 'validate' | 'publish',
    at: string,
    stagedRef?: string
  },
  result?: {
    counts: { memory: number, skill: number, rule: number, prune: number, conflicts: number },
    proposalIds: string[],
    conflictIds: string[],
    degraded: boolean
  },
  error?: { code: string, stage: string, message: string }
}
```

- `status = 'interrupted'` **不是终态**：它表示进程中断但状态可续跑；下次机会/恢复流程会将其重新置为 `running` 并继续。
- `stage` 是推进到哪一步，`checkpoint` 是最近一次已持久化的工作结果；只在稳定边界写检查点，详见 §5。
- `result` 是发布后的不可变摘要，供 UI 显示；执行时也会用它核对发布是否完成。
- 失败有明确 `error.code`（如 `model_unavailable`、`model_timeout`、`invalid_output`、`source_changed`、`apply_conflict`），不靠猜错误文本。

### 4.3 `staging/<runId>.json`（待发布操作）

- 仅在模型输出通过校验后写入；包含：`sourceFingerprint`、操作列表（`op`、`targetFile`、`targetText`、新文本、证据、`opKey`、目标前置哈希/行指纹）、计数、`degraded`。
- 是 DREAM 产出的**不可变计划**，不是提案；发布成功后可删除或按审计策略保留；它不直接改变事实层。
- 重启后若 `sourceFingerprint` 与当前事实源一致，可以跳过模型调用、直接进入发布；不一致则丢弃计划、从快照重新开始，**不发布陈旧操作**。

### 4.4 `applies/<opId>.json`（合入事务）

```ts
{
  version: 1,
  opId: string,
  proposalId: string,
  runId?: string,
  targetFile: string,
  status: 'intent' | 'committed' | 'reverted' | 'needs_attention',
  beforeHash: string,
  afterHash: string,
  beforeSnapshot: string,      // snapshots/<sha>.txt 的引用
  createdAt: string,
  updatedAt: string,
  lastError?: string
}
```

- 记录一次「用户已确认」的记忆变更，是应用与撤销的恢复依据。
- `need_attention` 表示文件内容在中断后既非前像也非后像（可能被人改过）；此时绝不覆盖，交给人看对照。
- `snapshots/` 是本地、宿主私有、按内容寻址的文本快照；用于撤销/恢复。其保留期与可见性是产品决策（见 §8）。

### 4.5 `journal.jsonl`（可选审计）

- 追加式记录 `request_enqueued`、`run_claimed`、`checkpoint_saved`、`published`、`completed`、`interrupted`、`failed`、`apply_intent`、`apply_committed`、`apply_reverted` 等事件，带 `runId`/`opId`、阶段、计数、错误码，不复制整段记忆原文。
- 用于排查、审计、核对状态转换；**基础恢复不依赖它**（恢复读 `runs/`、`staging/`、`applies/` 与文件哈希即可）。若状态文件不可读而 journal 仍在，可辅助人工/自动重建；journal 自己损坏时隔离并报错，不假装正常。

### 4.6 版本、校验与损坏

- 每个新文件先有 `version`；加载时严格校验字段和类型。**未知版本或结构损坏 → 隔离文件并暂停自动整理，不把损坏文件当空状态覆盖。** 复用仓内现有的原子写与 quarantine 思路。
- 所有文件写入用原子替换；不是「写完再提醒」，而是写完才更新指针/状态。
- 队列文件仍是工作状态的所在；`memory-proposals.json` / `growth-proposals.json` 的加载/校验失败同样按失败关闭处理。
- **启动先恢复，再服务**：服务开放状态路由/接受新触发前，先加载并校验状态、扫描未完成 run 与 intent、完成 reconcile；用户在恢复过程中不看到半完成状态，也不会在恢复未完成时重复应用同一条提案。

## 5. 作业生命周期与检查点

### 5.1 状态机

```text
trigger  ──▶ pendingRequest（持久化） ──▶ claim/lease ──▶ run(running)
                                                        │
                                                        ├─ gather（读事实源，算指纹）
                                                        ├─ model（需要时；至多一份通过校验的无工具输出，失败有界重试）
                                                        ├─ validate（证据/目标/容量校验 → staging）
                                                        ├─ publish（写入提案/冲突；幂等）
                                                        └─ done（result、清 pending、释放租约）
                         ▲                              │
                         │                              ├─ 进程中断 → interrupted（保留 stage/checkpoint）
                         │                              ├─ 模型/校验终败 → failed（记录 error，释放租约）
                         └──── 下次机会/手动恢复 ───────┘
```

- **请求先持久化，再尝试执行**；没有执行机会的待办不凭空消失。
- 进入 `publish` 前，`staging` 必须已是可重放的完整计划；`publish` 没有模型调用，只有幂等写入。
- 进入 `done` 前，不能清 `pendingRequest`；否则崩溃会丢请求。清 pending 与写入 run 终态由同一锁保护，并有 requestId 用于对账。
- 下次机会启动时：先看可恢复的 active run（按 `runs` 扫描，不只看 `activeRunId`）；若有，续跑；再处理 pendingRequest。
- **单活**：同一时间只允许一个 active run；新的 trigger 不创建第二个并行 run。可保存一个后续 pending（合并），待当前终止后再判定是否值得跑（按来源指纹/到期条件）。

### 5.2 每一步之后已经持久化的东西

| 阶段边界 | 持久化的关键事实 | 重启后可以跳过什么 / 必须重做什么 |
|---|---|---|
| 接受 trigger | `pendingRequest`（requestId、trigger、时间） | — |
| 领取 run | run 记录（running、requestId、lease、stage=`gather`） | 不需要重新决定是否排队（按 run 续跑） |
| 读完快照 | `sourceFingerprint`、阶段=`model` | 模型调用前若源已变则重新 gather；否则可续 |
| 模型返回并校验、staging 写入 | `staging/<runId>.json`、阶段=`validate` | **不用重新调用模型**；若源未变可直接 publish |
| 发布开始/完成 | 提案/冲突记录、run 的 `published` 进度与结果 | 重跑 publish 只补缺失、不重复；见 §6.1 |
| 运行完成 | 终态、result、更新 lastRun/fingerprint | 清 pending；不再重复执行 |

> 模型调用本身不是「恰好一次」：如果响应还没通过校验、staging 尚未落盘，崩溃后会重调。这是可接受的，因为**副作用尚未发生**；有限重试与成本上限约束它。

### 5.3 中断点恢复决策

重启/续跑时按如下优先级判断：

1. **读取最新事实源指纹**。若 run 已有 staging 但指纹不一致：**尚未进入发布**（没有本 run `opKey` 的提案/冲突）时丢弃 staging，回到 `gather`，`attempts.restart + 1`；超过重试上限则 `failed`（`source_changed`），不发布旧操作。**已进入或可能已进入发布**（已存在部分/全部本 run `opKey`）时不再丢弃 staging，继续按 `opKey` 完成发布——否则会留下半套孤儿提案；这些已发布建议在应用时会重新校验，变更了的目标会被拒绝。
2. **有 staging 且指纹一致、stage 在 validate/publish**：直接续跑到 publish，不重调模型。
3. **stage 在 model、无 staging**：在模型可用且租约有效时重调模型；失败计数 +1、超时/限流按 §7 退避与上限处理。
4. **stage 在 gather 或 run 刚创建**：重新读快照；没有副作用。
5. **stage 为 publish 且已有部分提案**：按 `opKey` 补齐；不依赖上一次内存里的列表。
6. **异常多 run**：若扫描到多个非终态 run，只允许 generation/租约有效且最早的 run 续跑；其余标记失败并写诊断，不能并行启动第二个 run。

**中断 vs 失败**：
- `interrupted`：进程消失/插件重载/用户关闭，不代表工作流本身失败；保留检查点，下次机会继续；不把上次失败时间更新。
- `failed`：模型/校验/持久化在重试上限后确认失败；不留下未完成写入；同一 run 不再自动无限重试；下一次到期的自动机会或手动动作可创建新 run（受冷却约束）。
- `needs_attention`（应用层）：文件被外部改成既非前像也非后像，不能自动恢复；UI 提示看对照，禁止覆盖。

## 6. 两条写协议

### 6.1 发布（DREAM 生成 → 提案）

DREAM 的生成阶段**绝不改事实层**。发布步骤：

1. 在单一宿主写锁内，核对 run 的租约仍有效、`sourceFingerprint` 未变化，`staging` 仍是当前计划。
2. 对 staging 中每个操作生成/使用稳定 `opKey`（`runId + 操作类型 + 目标 + 规范化文本` 的哈希或等价稳定键）；若已有对应提案/冲突，跳过，不重复创建。
3. 写入提案/冲突，带上 `dreamRunId`、`opKey`、目标前置条件与证据；写入时同时去重当前 pending/applied/dismissed 的同类签名。
4. 记录 run 的 `result` 与终态，清 `pendingRequest`（仅当 requestId 匹配），释放租约；更新 `lastDeepRunAt` / `lastSourceFingerprint`。
5. 崩溃恢复：重启后若发现 run 在 `publish`、已有部分提案，按 `opKey` 查队列补齐剩余，再完成第 4 步；队列中已有的不重复插入。

**为什么要 `opKey`**：Model 可能重跑、发布可能中途崩溃、人工可能点两次；没有稳定键就会产生重复提案或重复冲突。

### 6.2 应用（用户确认 → 记忆变更）

用户确认后，目标文件才会改变。每次应用走一个短事务：

1. 在宿主写锁内重读目标文件，校验提案仍处于可应用状态、目标行/哈希与提案前置条件匹配、操作后的容量与矛盾规则通过。
2. 计算新文件文本；写 `applies/<opId>.json`，`status = intent`，记录 `beforeHash`、`afterHash`、`beforeSnapshot`（原子写入）。
3. 原子写入目标文件。
4. 更新提案状态为 applied，更新记忆 revision、失效 prompt 快照、按既有 B8/通知路径通知；随后把 apply 记录标为 `committed`。若目标是技能/知识，走各自现有的确认状态机与额外校验。
5. 崩溃恢复时对 `intent` 记录三分支：
   - 当前文件哈希 == `afterHash`：变更已完成；补齐提案状态/缓存失效，标记 committed。
   - 当前文件哈希 == `beforeHash`：变更尚未落盘；回退 intent，提案保持 pending（或标失败），不丢用户意图。
   - 两者都不等：外部改动发生在中间；标 `needs_attention`，保留快照供对照；**不覆盖**。
6. 撤销同理：仅当当前文件哈希 == 已提交的 `afterHash` 才可写回 `beforeSnapshot`；若被外部改动，拒绝并提示；运行级撤回按应用顺序逆序执行，遇到冲突停下并报告已还原与未还原项。

**重要前提**：所有宿主内存写入口（`remember_preference`、UI 编辑、微整理、DREAM 应用）必须共享同一个数据目录写锁。若某一路绕过锁，任何跨文件事务都不成立；落地时要先把写入口收敛到单一门面。

## 7. 租约、并发与重试

### 7.1 租约与围栏

- 领取/恢复 run 时生成 `lease { owner, generation, expiresAt }`，`generation` 单调递增；运行中按心跳续期。
- 每次持久化写入前，在同一个锁内重新验证 `generation` 等于当前 run 的租约；**旧 owner 不能提交**，即使它的 `Promise` 刚刚完成。
- 重启时，遗留 `running` 租约过期/旧 owner：先标 `interrupted`，再以新 generation 接管并续跑。若旧进程仍在（HMR 重叠），它看到 generation 变化后中止，不再写。
- 本地的内存锁 + 文件租约足够覆盖单宿主；未来线上多实例需要共享存储事务/锁服务；不能拿本地文件锁跨机器。状态机、幂等键、前后哈希的原则不变。

### 7.2 并发场景

| 场景 | 处理 |
|---|---|
| 两次手动点击/两个窗口同时点 | 宿主锁内先到先得；第二请求合并到 pending 或返回「正在整理」；不会起两个 run |
| 模型调用期间用户写记忆 | 模型只读；恢复/发布前比对源指纹；变了就丢弃 staging 重来，不发布陈旧操作 |
| 用户确认时同一行已被别人改 | 应用前重读并比较；拒绝并给对照，不按旧索引覆盖 |
| 插件重载时旧 run 仍在跑 | 租约 generation 失效；旧实例停止，新实例从检查点续跑 |
| 应用写到一半崩溃 | intent 记录 + 前后哈希恢复；见 §6.2 |
| 同一提案被双击应用 | 单锁 + 状态检查（只允许 pending → applied 一次）；第二次为 no-op 或 409 |

### 7.3 重试与退避

- 模型/校验失败有次数上限（建议初值：每 run 模型尝试 2 次；具体数字可调）。达到上限标 `failed`，释放租约；不自动无限重跑。
- 触发机会仍存在（启动/空闲/手动），但失败后的自动重试受现有冷却/退避约束；手动的「现在整理」可由用户主动新开 run。
- 进程中断不计作模型失败（没有工作流错误）；但若同一 run 因反复重启而超过 `restart` 上限，则 `failed` 并要求用户处理，避免无限循环。
- 模型供应商不可用、超时、速率限制都以 `error.code` 记录；错误信息控制长度，不把未校验的模型输出或敏感原话写入错误摘要。

## 8. 错误矩阵：Agent、人、系统

| 来源 | 典型错误 | 检测 | 恢复/保护 | 用户可见 |
|---|---|---|---|---|
| Agent/模型 | 编造记忆、引用不存在原话 | 证据门校验引用在输入中存在；新事实必须能指回原话或既有行 | 丢弃该项，`degraded`；整段失败则无发布 | 「有候选未通过校验，已丢弃」 |
| Agent/模型 | 输出非法 JSON / 超长 / 越权目标 | 严格 schema、目标白名单、容量检查 | 只接受合格项；整段无效则不发布 | 「本次未完成，没有改动」 |
| Agent/模型 | 来自外源/污染的文本试图作为指令 | 数据/指令分离、无工具调用、隔离过滤、只提案 | 外源/涉密不进入输入；模型输出仍要证据与人工确认 | 外源候选必须走现有风险确认 |
| Agent/模型 | 重复触发/重复建议 | `opKey`、队列去重、dismiss 抑制记录 | 不重复发布 | 整理记录无重复项 |
| 人 | 误批合并/删除 | `beforeSnapshot` + apply 记录 + 确认界面 | 单条撤销；运行级逆序撤回；冲突时停止并报告 | 可撤销回执；历史与差异 |
| 人 | 手动改坏目标 | 目标哈希/前置条件在应用时校验 | 拒绝应用、显示对照 | 原因可见，不静默覆盖 |
| 人 | 重复点击、关闭页面 | 单锁 + 状态机 + 幂等 API | no-op / 409；不让 UI 卡死 | 结果与提示 |
| 人 | 状态文件/队列文件被手改或损坏 | schema 校验 + quarantine | 失败关闭；不把损坏当空；从快照/journal 辅助修复 | 明确的修复入口 |
| 系统 | 应用被关闭/进程崩溃 | 启动扫描非终态 run / intent | 续跑或恢复；不丢进度 | 「上次中断，进度已保存，下次继续」 |
| 系统 | HMR 重入/旧 Promise 晚到 | generation 租约校验 | 旧 owner 拒绝提交；新 owner 续跑 | 无重复、无幽灵写入 |
| 系统 | 模型超时/网络断/限流 | 超时、错误码、attempt 计数 | 有界重试/失败；不发布半成品 | 失败/稍后继续 |
| 系统 | 发布中途崩溃 | run stage + `opKey` + 队列反查 | 幂等补齐剩余发布 | 不出现重复建议 |
| 系统 | 应用写到一半崩溃 | applies intent + 前后哈希 | 已完成则补状态，未完成则回退 pending，内容不符则 `needs_attention` | 「需要你核对，不会覆盖」 |
| 系统 | 磁盘满/写失败 | 原子写失败、错误上报 | 目标文件保持原状；失败关闭 | 明确失败，不谎报完成 |
| 设计 | 未决提案被队列裁剪 | 容量和状态核对 | 未决永不自动裁剪；满时停止生成而非丢旧 | 「建议待处理太多，先处理」 |
| 安全 | journal/staging 被模型读到 | 路径守卫、无工具、宿主私有 | 不进入 prompt、不可被模型读写 | — |

## 9. 范围与迁入路径

本设计的**最低承诺对象**是 DREAM 自身：

- DREAM 作业状态、检查点、租约、幂等发布；
- DREAM 产生并被人确认的记忆提案的 apply / undo 事务（含 merge/delete）。

**现有写入口**（`remember_preference`、手改原文、微整理、睡眠进修）目前各自有原子写/锁，但没有同一套 apply intent 与前后哈希恢复。它们也是「人/Agent 犯错」的入口，建议分阶段迁入同一 **记忆写门面**：

1. 第一阶段：把「单文件原子写 + 源/后哈希 + intent」抽成宿主写门面；DREAM apply 使用它。
2. 第二阶段：`remember_preference`、句子级编辑、微整理、技能应用逐步走同一门面；统一撤销与版本记录。
3. 第三阶段：若使用规模触发，再考虑把作业/队列后端换为事务性存储（如 SQLite/队列）；事实源仍是 Markdown 文件。

不把「全量迁移」混进 DREAM 第一切片，是为了让第一切片可验证、可回滚；但 UI/状态设计不能假设现有入口天生具备同样的恢复能力——这一点要在验收和文档里写明。

**一个安全边界**：若 [记忆体验卡](../../issues/261215-memory-experience-redesign.md) 的无损自动清理被确认，自动执行也只能用于确定性、可证明无损的规则（精确重复、模板占位、纯格式统一），并且同样走 apply intent / 快照 / 可撤销；模型生成的任何语义合并、改写、删除仍只提案且需要确认。模型输出不能成为「自动改记忆」的依据。

## 10. 保留、压缩与防重复

- **未决提案永不自动裁剪**：当前 `memory-proposals` 40 条、`growth-proposals` 60 条的 `slice(-MAX)` 需改为「只裁剪已终态记录，未决保留」；接近上限时停止自动生成，而不是丢旧的待审项。
- **已忽略/已撤回的候选**：不能只靠会被裁剪的提案队列记住；保留一份轻量 `opKey` 抑制记录（或从保留的运行/审计记录派生），避免 DREAM 反复推荐被拒绝的建议。抑制期建议不短于一个季度，具体可调。
- **运行记录**：active / pending / interrupted 永不裁剪；已终态运行可在 UI 保留最近 20 条，旧记录按策略归档/摘要化。
- **staging**：发布完成或失败后按保留策略清理；中断期间必须保留。
- **applies / snapshots**：支撑撤销与版本恢复，建议设保留窗口（如 30 天或按最近 N 个版本，具体待定）；过期后在 UI 明示「已过撤销窗口」。
- **journal**：可按时间/条数裁剪，但不得删掉仍需恢复的 intent/未发布记录所需的证据（这些由 `runs`/`applies` 持有）。
- 所有清理都在锁内执行，先确认没有活动 run/未决 intent 引用；清理本身失败不阻塞主流程但需告警。

## 11. UI 与可观测状态

内部阶段不需要展示给普通用户，但对外状态要如实：

| 内部状态 | 用户可见 | 用户可做 |
|---|---|---|
| `pendingRequest` / 等待机会 | 「已排队，等有空的时机自动整理」 | 取消手动排队 |
| `running` | 「正在整理最近的记忆与打法… 可以继续手头的事」 | 不阻塞；无需操作 |
| `interrupted`（有检查点） | 「上次整理被中断；进度已保存，下次有空继续」 | 手动「继续」/取消（可选） |
| `completed` / `empty` | 报告 / 「没有需要修改的内容」 | 查看、处理建议 |
| `degraded` | 「部分候选未通过校验，已丢弃」 | 查看已发布内容 |
| `failed` | 「本次未完成，没有改动任何内容」+ 简短原因 | 重试（下次机会/手动） |
| apply `needs_attention` | 「这条改动与当前文件不一致，需要你看对照」 | 保留原文/返回重试，不自动覆盖 |
| 状态文件损坏 | 「整理状态暂时不可用；记忆文件未受影响」 | 重试/修复入口（高级） |

- 普通用户只看「排队/进行中/中断可续/成功/失败/需处理」；stage、attempt、generation、hash、文件路径只在诊断视图/日志。
- 中断不写成失败，失败不写成完成；用户对「有没有改动」永远有明确答案。
- 现有 `整理记录` 的默认展开、可选建议不涨徽标、失败/中断文案与本表对齐。

## 12. 验证矩阵

目标是证明**不变量**而不是堆用例。故障注入要覆盖每个可写入点；不引入重包。

| 注入/场景 | 预期验证 |
|---|---|
| 接受 trigger 后立刻杀进程 | 重启后 pending 仍在（或按到期条件重建）；不丢已接受请求 |
| 领取 run 后、gather 前杀进程 | 重启把 run 标 interrupted，下次机会续跑；无重复 run |
| 模型调用中断/超时 | 无 staging → 有限重试；不影响事实层 |
| 校验后 staging 已写、发布前杀进程 | 重启不重调模型，直接幂等发布；无重复提案 |
| 发布部分写入后杀进程 | 按 `opKey` 补齐；最终结果与一次成功发布相同 |
| 发布完成、清 pending 前杀进程 | 用 requestId 核对终态，避免多余 run；pending 清掉 |
| apply intent 后文件写入前杀进程 | 文件仍为前像；回退 intent、提案仍 pending |
| 目标文件写入后、提案状态更新前杀进程 | 文件哈希 == 后像；恢复补齐 applied 与缓存失效 |
| 目标在应用前被外部修改 | 拒绝应用；不覆盖；显示对照 |
| apply 后撤销，撤销中被外部修改 | 拒绝撤销；报告冲突；不覆盖 |
| 两个 worker / 旧 generation 同时提交 | 旧 generation 提交被拒；只有一个发布 |
| 两次并发手动触发 / 双击删除 | 单锁 + 状态机保证单次效果；第二次无副作用 |
| 源文件在中断期间变化 | staging 被丢弃；重新 gather；不发布陈旧操作 |
| 状态/队列文件损坏 | quarantine + 失败关闭；不当作空；记忆文件不变 |
| 队列达上限 | 未决项仍在；停止新生成；不自动丢旧待决 |
| 模型连续失败达到上限 | 失败终态、释放租约；后续按冷却/手动；不无限调模型 |
| 状态文件指针落后/缺失 | 扫描 runs 找到可恢复 run；不重复执行 |

测试落点建议复用现有故障矩阵/回放范式（`tests/host/coordinator-failure-matrix.spec.ts`、`tests/host/real-loop-replay-and-chaos.spec.ts`）和纯核单测；实际测试文件在实现切片中落。

## 13. 开放决策

1. **中断后自动续跑 vs 必须用户点「继续」**：建议默认自动续跑（符合「断断续续、有机会就跑」），手动可取消/重试。
2. **写入协议的覆盖范围**：先只覆盖 DREAM 作业与 DREAM apply（推荐），还是第一切片就统一所有记忆写入口？
3. **保留期限**：applies/snapshots（如 30 天或最近 N 个版本）、journal、run 历史；需要产品拍板。
4. **恢复冲突的处理体验**：`needs_attention` 时显示对照并让用户选（推荐）还是给高级「覆盖」按钮（不建议默认给）。
5. **线上多实例后端**：若上线时已有共享服务，是否把 runs/leases 放到事务性队列/DB；状态机与幂等键保持不变。

## 14. 相关材料

- 上一级研究底稿：[记忆体验与 DREAM 研究](./261215-memory-experience-research.md)
- 主评审稿（记忆体验 + DREAM + 原型）：[HTML](./261215-memory-experience-presentation.html)
- DREAM 机制卡：[261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md)
- 记忆体验卡：[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)
- DREAM 一手来源调研：[261215-dream-mechanism-research.md](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)
- 当前合同：[data-model.md](../../../docs/contracts/data-model.md) · [security.md](../../../docs/contracts/security.md) · [presets.md](../../../docs/contracts/presets.md)
