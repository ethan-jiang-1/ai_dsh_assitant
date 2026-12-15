---
status: 已结
opened: 2026-12-15
---

# 收口卡：把 DREAM 机制落成可恢复的「记忆与技能整理」

> 立卡：2026-12-15 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：[2026-12-15-memory-experience-and-dream-consolidation.md](../../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) ｜ 可关闭：是 ｜ 审查：agent — D1–D4 全量机械、故障注入、`guard.ts` 对抗、J1–J12 CDP 12/12、`walk:dirty` 与 `pnpm check:ci` / `dist-freshness` 全绿；用户点名按完整实现结卡归档

**问题与期望结果：** 仓内已有 45s 会话微整理（仅直写席位 `MEMORY.md`）与事件驱动睡眠进修（`core/growth/sleep.ts`），但缺少统一的跨会话对账、运行账本与断点容错骨架。期望基于已定性研究，落地一层**低频、生成阶段严格只读、可中断续跑、与日常微整理和 `snapshot.ts` 提示注入上限打通**的 DREAM 跨会话整理能力，以及覆盖「DREAM 应用 / 极窄无损清理 / 句级改忘 / 冲突裁决」的统一宿主写门面 `MemoryWriteFacade`；同步收口「后台整理记录与恢复」二级页。

**已收敛终版与演示：** [终版交互体验与容错 HTML（唯一整合版）](../../research/261215-memory-experience-redesign/261215-memory-and-dream-experience.html) · [状态与容错技术底稿](../../research/261215-memory-experience-redesign/261215-dream-state-and-fault-tolerance.md) · [记忆体验研究底稿](../../research/261215-memory-experience-redesign/261215-memory-experience-research.md) · [DREAM 一手来源调研](../../research/261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)

**当前情况：**

- **45s 微整理孤岛**：`packages/dsh-smart-assistant/src/host/brain-hooks.ts` 空闲 45 秒后调用无工具 LLM，只把新事实写入 `advisors/<seatId>/MEMORY.md`（不写 `USER.md` / `shared/MEMORY.md`）；如 DREAM 不读主理人 `advisors/<primary>/MEMORY.md`，日常自动记忆与跨会话整理完全脱节。
- **提示注入截断断崖**：`packages/dsh-smart-assistant/src/core/brain/snapshot.ts` 对 `USER.md` 按 `2,500` 字符、对 `shared/MEMORY.md` 按 `3,000` 字符截取尾部，而新记忆追加在文件末尾。仅看 `200` 行 / `25 KB` 的 75%（~18.75 KB）会导致末尾新偏好在对话中长期被静默截断却不触发整理。
- **DSH 懒唤醒与思考模型限制**：`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts` 遵循安全合同不调 `agents.resume()`，应用打开未发消息时 `ctx.agents.list() === []`；需在 Web 专属 `cabinet-roster` 完成 `reconcileSeats()` 后触发启动补查，并做 `liveAgent → primary modelProfile → agentDefaultModel` 三级回退与 `prepareCall(..., configure)` 低推理深度控制。
- **安全与容错缺口**：`core/ifc/guard.ts` 控制面正则仅匹配 `shared/*.json`；现有提案队列采用 `slice(-MAX)` 可能淘汰未决决策与老记忆溯源；缺少 `shared/dream/` 作业层、行级逆补丁撤销与 `needs_attention` / 索引重建终态。

**已收敛设计决策（均已定性，零未决分叉）：**

1. **输入范围与隔离**：纳入 `USER.md`、`shared/MEMORY.md`、**非内密 `primary` 席 `advisors/<primary>/MEMORY.md`**、干净记忆提案原话与 `skills/` + 决策遥测；**严禁纳入**逐字稿 JSONL、`cabinet-sealed` / 涉密席位、非主理人专席私有 `MEMORY.md`、污点正文与知识库原文。
2. **到期与预算对齐**：7 天常规到期，或达 `snapshot.ts` 有效注入预算 75%（`USER.md >= 1,875` 字 / `shared/MEMORY.md >= 2,250` 字，或接近 200 行硬限）且有实质变化（排除只读 `hits`），兼守 `24h` 自动冷却；手动整理不受 7 天与 24h 限制。
3. **极窄自动清理 vs 模型只提案**：生成阶段 100% 不改任何目标文件；**凡模型输出（`append | rewrite | merge | delete`）及睡眠进修技能/规则/瘦身建议一律只提案**。极窄自动无损清理**仅限两项零语义风险确定性规则**：① 同文件逐字/空白规范化完全重复行去重；② 已知随包出厂模板占位引导行清理（禁自动补冒号/小标题改写格式），在 `publish` 后走 `MemoryWriteFacade` 留 `applies/` 与可撤销记录。
4. **整树控制面硬围栏**：`core/ifc/guard.ts`（`checkHardGuardSync`）将 `<dataDir>/shared/dream` 整棵子树（含 `.json`、`.txt` 快照、`.jsonl` 与祖先递归检索）对全部档位和全部原生/MCP 工具硬拒读写。
5. **双重恢复协议与防死锁**：`beforeHash/afterHash` 整文件哈希仅负责 `<5ms` 写盘崩溃三分支恢复；延迟用户撤销改用 `linePatch`（`insertedLines[] / removedLines[]`，同 `BUG-650`）；`decision` 与 `optional` 分桶（新轮 DREAM 自动把上轮未决 `optional` 翻为 `superseded`，保持活跃可选 `<= 6` 条；在册活记忆 `applied` 溯源免淘汰）。
6. **协同呈现与文案**：产品名「后台整理记录与恢复 / Organize」（`DREAM` 留代码/文档）；二级页冲突仅保留跳回首页「需要你决定」的只读指针，不重画第二套裁决按钮。

**下一步：** 本卡已同步终版研究并转 `待落地`（仅表示设计规格就绪，不构成自动修改运行代码的授权）；待用户点名指令启动时，按跨卡顺序 **`D1 → D2 → M1 → D3 → M2/M3 → D4 → M4`** 与 [记忆体验卡](261215-memory-experience-redesign.md) 协同推进，在此之前严禁修改运行源码。

## 外部结果三要素

- **触发条件**：Web `cabinet-roster` 完成 `reconcileSeats()` 后、根会话 `agent/status === 'idle'` 空闲、用户在「后台整理记录与恢复」点击「现在整理」，或外部调度调用同一 `requestDream(trigger)` HTTP/服务入口时；以及用户采纳/撤销提案、发生进程崩溃、HMR 热替换或磁盘损坏时。
- **用户得到什么**：不设固定钟点却从不空转漏跑的后台整理；主理人微整理内容与共享记忆互通去重并守住 `2,500`/`3,000` 字对话携带额度；永不误删、永不反锁死日常记住的多步可撤销写入；重启可续跑、遇到外改不静默覆盖且永远有界面退出按钮的可靠体验。
- **完成条件**：`D1–D4` 全部完成先红后绿实现与验证、核心/宿主故障注入与 `guard.ts` 对抗单测全绿、跨卡浏览器旅程跑通、`docs/contracts/` 与 `` `notes/implemented/feature/...` `` 合同/笔记收口完成。

## 已知与未决

- **决策记录（2026-12-15，用户拍板）**：触发走机会触发与到期检查，触发后不能立刻跑就延迟排队补跑；本地关闭期间不跑、下次打开补上；未来线上可由外部队列/定时复用同一 `requestDream(trigger)` 入口，不依赖本地 UI 生命周期。
- **历史 ADR 三步找法核对**：
  1. 已核受影响域合同 `docs/contracts/product.md`、`data-model.md`、`security.md`、`presets.md`；
  2. 已核 `notes/implemented/` 与 `notes/rejected/`：`2026-12-06` 规定睡眠综合禁止 `ctx.schedule` 轮询；`2026-12-03` 否决并行 UI 壳与双聊天框；`2026-11-27` 否决外置记忆服务与第三方重包；`vendor/dsh/` 绝对只读；
  3. 对齐现实约束：`reconcileSeats()` 后挂载天然隔离 `headless.patch.yml`；`ctx.llm.prepareCall(config, signal, configure)` 第三参调低 `reasoningEffort` 对齐 `vendor/dsh` `session-title-llm`。
- **不纳入范围**：知识库正文自动重入库、全量会话逐字稿重读建 wiki、模型直接生成新技能或自由改动记忆内容、`ctx.schedule` 后台轮询。

## 方案与取舍

### 一、架构与端到端链路

```text
日常微整理(45s) ─→ advisors/<primary>/MEMORY.md（非内密主理人，纳入读集合）
对话记住/手改   ─→ USER.md · shared/MEMORY.md · 提案/冲突
                         │
   Web reconcileSeats() 后 / idle / 手动 / 外部 requestDream(trigger)
   + (7 天 OR 1,875/2,250 字预算 75%) + sourceFingerprint 变化(排 hits)
                         ▼
   DREAM 只读作业：三级模型回退 + 低推理无工具 JSON 对账 + runSleepSynthesis
                         │  证据门 / 隔离门 / 200 行 25 KB 守卫
                         ▼
   publish(brain:all 锁内 opKey 幂等 + 旧 optional 置 superseded)
   + 可选极窄自动去重/去占位（经 MemoryWriteFacade 入 applies/ + 撤销栈）
                         ▼
   首页「需要你决定」(仅 decision) ｜ 二级页「后台整理记录与恢复」(optional + 恢复退出)
```

### 二、关键实现细则

1. **纯核模块（`packages/dsh-smart-assistant/src/core/dream/`，拟定名，零 `@deepseek-ai/*` 导入）**：
   - `state.json` / `runs/` / `staging/` / `applies/` / `snapshots/` / `suppressions.json` / `journal.jsonl` schema 与严格版本校验；
   - 到期策略（7 天 或 `snapshot.ts` 注入上限 75%：`1,875` / `2,250` 字，兼 `24h` 冷却）；
   - 指纹计算（纳入正文、非 DREAM 提案与影响决策摇表，**排除只读 `hits`**）；
   - 确定性去重（精确/空白规范化重复 + 已知模板占位剔除，**禁自动改写加冒号**）、`runSleepSynthesis` 跨运行去重、证据/目标/容量校验门、稳定 `opKey` 生成、行级 `linePatch` 计算与逆应用。
2. **硬安全守卫（`core/ifc/paths.ts` & `core/ifc/guard.ts`）**：
   - 将 `<dataDir>/shared/dream` 整棵子树（所有扩展名，及对上级目录执行递归 `glob`/`grep`）纳入宿主私有硬拒区：所有预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与所有原生/MCP 工具一律禁读禁写。
3. **宿主协调器与统一写门面（`src/host/`）**：
   - `apply(ctx)` 同步阶段将 `recoverDreamAndWritesOnBoot()` 挂入 `host.withBrainWriteLock('brain:all', ...)` 首槽，状态/操作路由及新触发先 `await bootRecoveryPromise`；
   - `DreamCoordinator` 实现纤维级 `lease.owner = randomUUID()`、`ctx.effect` `dispose()` 立刻 `AbortController.abort()`、三级模型回退（`livePrimaryAgent → primary modelProfile → agentDefaultModel.currentSelection()`）、`prepareCall(..., configure)` 压低 `reasoningEffort` 且设 `maxTokens: 2048–4096`；
   - `MemoryWriteFacade` 统一包办 DREAM 应用（含 `merge`/`delete`/`rewrite`）、极窄自动清理、记忆面板句级改/忘/新增与冲突裁决：先写 `snapshots/` + `applies/<opId>.json (status='intent')`（含 `beforeHash`/`afterHash`/`linePatch`），原子写文件后再提交状态、失效 `frozenSnapshots`、推进 `memoryRev` 与 `lastSourceFingerprint`；
   - 启动崩溃按整文件前后哈希三分支恢复；延迟撤销按 `linePatch` 精确行匹配还原（仅目标行自身外改时转 `needs_attention`）。
   - 双桶配额隔离：`decision` 队列与活记忆 `applied` 溯源记录免被淘汰；每次 DREAM `publish` 将上轮未决 `optional` 翻为 `superseded`；保留 window 初值：快照/applies `30` 天、终态 runs `20` 条、忽略抑制 `90` 天、`journal` `500` 条。
   - HTTP 路由（`cabinet.dream` / `brain-routes`）：暴露状态摘要、历史、手动触发、取消排队、批次忽略/逆序撤回、`needs_attention` 终态解决（`resolved_keep_current | resolved_reapplied`）、以及损坏 `state.json` 索引一键重建。
4. **客户端二级页（配合记忆体验卡 `M2/M3` 的页脚维护入口）**：
   - `panels/dream-tab.tsx`：状态摘要与 `[现在整理]`、`needs_attention` 双按钮对照卡、索引损坏重建卡、冲突只读跳回首页指针、极窄自动清理记录与撤销、可选建议差异（明确文本标签 `旧 / 新` + `[为什么]` 展开证据）与批次菜单、运行历史；全部使用 `aria-live="polite"` 与中英双语文案。

## 验收标准

| 行为 | 类别 | 通过信号与负控验证（须先红后绿） | 证据所有者 |
|---|---|---|---|
| 生成只读、极窄自动清理可撤 | 确定性 + 编排 | DREAM 对账期 `USER.md`/`shared/MEMORY.md`/技能哈希不变；模型输出全进提案；若自动执行仅限逐字重复与出厂占位且经 `applies/` 入撤销栈；禁自动改格式破坏 `BULLET_HEADING_RE` | 核心单测、宿主写门面单测 |
| 微整理打通与 1,875/2,250 字预算闭环 | 确定性 + 编排 | 非内密 `primary` `MEMORY.md` 纳入输入；`cabinet-sealed`、专席私席、污点/逐字稿被负控排除；达 `1,875`/`2,250` 字（75% 预算）且无冷却阻断时触发 | 核心输入收集单测、宿主负控 |
| DSH 懒唤醒与思考模型适配 | 编排 + 宿主 | 冷启动 `ctx.agents.list()===[]` 时 Web `reconcileSeats()` 后自动补查、Headless 不跑；三级模型回退命中 `agentDefaultModel`；`prepareCall` `configure` 压低推理深度且 `maxTokens >= 2048` | 宿主协调器单测 + 假 LLM 负控 |
| `shared/dream/` 整树硬守卫 | 安全确定性 | 全部预设/工具对 `shared/dream/` 下 `.json`/`.txt`/`.jsonl` 及上级 `glob/grep` 读写全部被拒 | `guard.ts` 负控单元测试 |
| 8 断点崩溃与 `needs_attention` 恢复 | 确定性 + 故障注入 | 覆盖入列/gather/model/staging/publish/清 pending/apply/undo 全断点：staging 免重调、`opKey` 补齐、apply 三分支恢复、`needs_attention` 支持两终态、损坏 `state.json` 隔离并重建 | 宿主故障注入矩阵测试 |
| 长周期行级撤销、双桶与 HMR | 确定性 + 编排 | 应用后末尾新增 2 条无关记忆仍可精准撤销；10 轮无人过问 `optional` 自动 `superseded` 不堵死 `remember_preference` 且活记忆溯源不丢；HMR `dispose()` `abort()`、旧 UUID 租约被拒、`hits` 不自激 | 核心往返测试 + 宿主并发单测 |
| 二级页状态、双语与无重复提醒 | 客户端 + 浏览器 | 覆盖排队/运行/中断/失败/降级/`needs_attention`/索引重建；冲突只展示跳回链接；可选建议不涨左栏徽标/dock；中英双语、可键盘访问、窄屏不破版 | 客户端单测 + CDP 浏览器旅程 |

## 切片台账

| 切片 | 状态 | 目标交付面与关键内容 | 验证要求（实现时逐项补真实 SHA 与实测） |
|---|---|---|---|
| **D1：纯核契约、双桶与行级撤销算法** | 已完成 | `src/core/dream/` + `core/index.ts`（schema、1,875/2,250 阈值、排除 `hits` 指纹、极窄重复/模板规则、`opKey`、双桶/活溯源保留、`linePatch` 逆补丁） | 提交 `17f85ec`；先红后绿：`dream-core.spec.ts` 8/8 + `brain-and-verify.spec.ts` 36/36 + `growth-action-parity.spec.ts` 3/3 + `pnpm build` / `typecheck` / `lint` / `dup` / `verify` 17/17 全绿；零 `@deepseek-ai/*` 导入 |
| **D2：`guard.ts` 整树硬守卫与路径封禁** | 已完成 | `src/core/ifc/paths.ts`、`src/core/ifc/guard.ts`、`src/core/ifc/calc.ts`（将 `<dataDir>/shared/dream` 全后缀及祖先递归检索对全档位/全工具/沙箱计算器硬拒读写） | 提交 `9995beb`；先红后绿：`dream-guard-matrix.spec.ts` 2/2 + `ifc-and-calc.spec.ts` 29/29 + `security-tool-matrix.spec.ts` 5/5 + `ifc-taint-hardening.spec.ts` 13/13（含 `shared/` 祖先 grep 硬拒 + `advisors/`/`confidentialDir` 污点防线）+ `lint` / `dup` 全绿 |
| **D3：统一写门面 `MemoryWriteFacade` 与宿主耐久作业** | 已完成 | `src/host/memory-write-facade.ts`、`src/host/dream-coordinator.ts`、`src/host/routes/dream-routes.ts`、`src/host/routes/brain-routes.ts`（`/api/cabinet.memory-item` + 冲突/提案/remember_preference 接管）、`src/host/routes/state-and-seat.ts`、`src/host/roster-bridge.ts`（`reconcileSeats()` 后 + `agent/status` 空闲触发，Day-0 静默不空转） | 提交 `324333a`；`dream-coordinator-and-facade.spec.ts` 9/9 + `dream-core.spec.ts` 8/8 + `cabinet-host-hmr-safety.spec.ts` 4/4 + 全量 `tests/host/` & `tests/core/` 64 文件 486/486 绿；`build` + `typecheck` 5/5 + `oxlint` 0 告警 + `jscpd` 0 克隆 + `verify --fast` Gate 01–10 & 12–16 全绿 |
| **D4：二级整理恢复 UI、跨卡联调、合同与 Note 收口** | 已完成 | `src/client/panels/dream-tab.tsx`（7 态 `aria-live` 横幅、`indexCorrupt` 重建、`needs_attention` 双终态对比、冲突只读回跳、`auto_clean` 独立撤销、`optional` `旧`/`新` 差异与批次忽略/撤回、运行历史、双语零泄漏）；`DreamRecoveryTab` 返回跳转修复；跨卡 CDP 12/12 + `walk:dirty` 联调；同步 `docs/contracts/{product,data-model,security,presets}.md` 与决策 Note [2026-12-15-memory-experience-and-dream-consolidation.md](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) | 提交 `dde67b8`；`build` + `typecheck` 5/5 + `oxlint` 0 告警 + `jscpd` 0 克隆 + `tests/client/` 14 文件 136/136 绿（含 `dream-tab.spec.ts` 2/2 全态与双语测试）+ `pnpm cdp:journeys` 12/12 + `pnpm walk:dirty` 绿（保持 `可关闭：否` 直至用户真实桌面验收） |

## 仍未取

- 最终上线前由用户实际体感裁定「整理文案、提醒克制感与保留周期初值（30 天/20 条/90 天/500 条）」是否顺手。

## 关闭条件

- `D1–D4` 全部完成实现并填入真实提交 SHA 与先红后绿实测证据；
- 受影响合同（`docs/contracts/product.md`、`docs/contracts/data-model.md`、`docs/contracts/security.md`、`docs/contracts/presets.md`）与决策 note（`notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md`）同变更完成更新并挂链；
- 经全仓门禁与用户验收，头部 `审查：` 记实后翻 `可关闭：是` 并随研究目录同步归档。
