---
topic: 后棘轮时代缺陷制造机取证：BUG-1085..1120、近两次巨型提交实时造错与「零产品发现率」悖论
intent: 在第一轮汇总表（1,120 张总账、12 类全破熔断）基础上继续剥洋葱，用 2026-12-23 防线升级之后的真实缺陷、实时提交审出缺陷与 git 共变耦合证据，定位本仓持续造错的精确机械根因
---

# 后棘轮时代缺陷制造机取证

> 快照基准：`HEAD bdae696`（2026-12-28）。所有计数均直接取自盘上 `_backlog/_archive/{fixed_bugs,suspended_bugs}/`、755 次提交 `git log` 及 `7dbd19a` / `bdae696` 提交差异。不重复第一轮已汇报的总账数字（详见 [第一轮取证](../../_archive/research/261228-what-and-eval-not-how-adoption/261228-01-bug-forensics-and-four-root-causes.md)）。

## 一、为何第一轮（`bdae696`）只剥到了第一层

第一轮采纳在治理表层做了对的事——建立 `GLOSSARY.md` 与 `CODING_STANDARDS.md`、把 `AGENTS.md` 与 `docs/testing.md` 大幅瘦身、抽出 `memory-llm-seams.ts` 与 4 条 DREAM Eval、退役 Gate 11d / 全量 `src/host/` Eval watch / `Class-Premise:` 仪式。但对照实证证据，**造错机器的 5 个承重部件几乎纹丝未动**：

- 静态门禁与语法棘轮对产品缺陷的发现率仍是 **`0%`**，且防御层自身已开始制造新缺陷（包括直接打崩插件启动的 `BUG-1099`）；
- `40–54` 文件的巨型批次提交仍在连续制造本应靠小切片与真接缝拦住的 P1 回归（`7dbd19a` 11 处、`bdae696` 6 处）；
- 真正造错最密的跨表面粘合层（`client/contract/api.ts`、`state-and-seat.ts`、`reader-tab.tsx`、`memory-hub-panel.tsx`、`service.ts`、`roster-bridge.ts`）未做 L1 深模块重切；
- `49/67` 宿主测试继续运行在伪造字段的共享 harness 上，掩盖了真实生产缺陷；
- `checks/eval/` 存在 2 组戏台型套件与多处零覆盖工具，且 `HEAD` `--audit-only` 已直接变红。

## 二、后棘轮时代缺陷解剖（`BUG-1085`–`BUG-1120`，n=36，2026-12-25..27）

这 36 张卡均建于 2026-12-23 四重防线升级（`37718cd` M3 棘轮、`f3b1462` M4 棘轮、`b14f715` 错误类别注册表、`36925b0` 资产纪律棘轮、`03c8794` `commit-evidence`）以及 R8（`ca98c61`，71 张卡）**之后**。

### 定量分布

- **处置**：34 张已修（`_archive/fixed_bugs/`），**2 张撤回为非缺陷**（`_archive/suspended_bugs/`：`BUG-1111` 已有合法 `fail-open-ok` 到期豁免至 2027-06-30；`BUG-1112` 审计员误读 `dream-coordinator.ts:474` 已调用 fail-closed `readValueOrAbsent`）。
- **严重级**：**29 P1**、**7 P2**（已修 29 P1 / 5 P2；撤回 2 张均为 P2）。
- **来源（`source:`）**：`audit` **26**（24 修 + 2 撤）、`e2e` **8**（全修）、`gate` **2**（`BUG-1090` / `BUG-1091`，均属共享宿主机 CPU 负载 flake）、`contract` **0**、`runtime` **0**。
- **真产品 vs 设施/假阳性**：**26 张真产品缺陷**（25 P1 + 1 P2 `BUG-1109`）、8 张探针/测试/flake 缺陷（`BUG-1085..1087, 1089` CDP、`BUG-1090..1091` Vitest 负载、`BUG-1095..1096` eval/测试守卫）、2 张审计假阳性。
- **类别声明（可多选）**：`M9=11`、`M11=11`、`M8=10`、`M12=8`、`M4=8`（剔除撤回后 6）、`M7=8`、`M3=2`、`M1=2`、`M2=2`、`M6=1`、`未归类=1`（`BUG-1087`）。
- **子系统热点（按卡命中）**：`src/host/` **13**（`service.ts` 4、`brain-hooks.ts` 2、`memory-write-facade.ts` 2、`roster-bridge.ts` 2、`dream-coordinator.ts` 2、`matter-coordinator.ts` 2、`routine-coordinator.ts` / `host-fs-gateway.ts` / `dispatch-coordinator.ts` / `verify-tool.ts` 各 1）；`src/client/panels/` **6**（`cabinet-panel.tsx` 3、`memory-hub-panel.tsx` 2、`dream-tab.tsx` 1）；`probes/cdp/` **5**；`src/host/routes/` **4**；`src/client/contract/` **3**；`src/core/safety/` **3**；`src/client/reader/` **2**。

### 五条结构性逃逸机理（为何 16 门禁 + 1,752 测试 + 4 棘轮没拦住）

1. **打地鼠式邻格遗漏与修复/棘轮诱发回归（`18/36 = 50%` 的卡片显式回引前卡或修复提交）**：例如 `BUG-1088 → BUG-1099`（清棘轮直接打爆旧修法）、`BUG-1033 → BUG-1106`、`BUG-1032 → BUG-1101`（修了 `disableRoutine` 漏了 `deleteRoutine`）、`update`/`rotate` 有忙锁而同文件 `toggle-disabled` 漏了 `isSeatBusy`（`BUG-1119`）、`BUG-880/975 → BUG-1094`、`BUG-909 → BUG-1114`、`BUG-943/1002 → BUG-1115`、`BUG-1058 → BUG-1116`、`BUG-945 → BUG-1117`、`BUG-810 → BUG-1103`、`BUG-1085 → BUG-1086`。
2. **上游事件与落盘边界缺真实类型约束**（盲 `unknown` 转型 + 假桩测试 harness）：运行态和 `vendor/dsh` 真实事件形状不一致却能过 TS 与全部 1,752 条测试（`BUG-1097`、`BUG-1110`、`BUG-1093`）。
3. **跨层状态机未建模与静默吞信号**（Host ↔ Client 契约断裂）：静态门禁无法校验客户端是否响应 `noop: true`、持久化守卫判内容还是判数组长度、表单保存是否抹掉未渲染字段（`BUG-1098, 1100, 1102, 1104, 1105, 1107, 1108, 1109, 1113, 1118, 1120`）。
4. **棘轮基线豁免壳与正则锚点盲区**：历史 `raw-fs-imports.baseline.json` 庇护了写路径 fail-open 代码（`BUG-1092`）；正则守卫漏掉了文件名中段与 `describe()` 标题（`BUG-1095, 1096`）。
5. **非行为型测试基础设施竞态与无断言检查**：CDP 探针和 UI 退出动画/释放窗口竞态（`BUG-1085/1086/1087`），`J12` 双击检查用固定 `delay(250)` + 无条件 `ok: true`（`BUG-1089`）。

### 八个典型解剖标本

| 卡号 | 严重级 / 来源 / 类 | 精确失效机理 |
|---|---|---|
| **`BUG-1099`** | P1 / `e2e` / `M4,M11` | **清棘轮直接打爆插件启机与 `BUG-1088` 修法**：12-25 `BUG-1088`（`8763505`）修好了损坏 `matters.json` 返回 `mattersError: true`；两天后为清零 `fail-open-collapses.baseline.json`，`8713db9` 机械把 `service.ts` 构造期 `reloadMattersAndBindings` 改为 `readValueOrAbsent(loaded, [])`，导致重启遇坏账本直接抛异常、Cordis 拒激活、`api` 全 404。测试全绿是因为旧测试只在启动**之后**才写坏账本。 |
| **`BUG-1097`** | P1 / `audit` / `M8,M12` | **`unknown` 转型背后 100% 死代码**：`roster-bridge.ts:250` 把 `event.data.message` 传进 `dispatch-coordinator.ts:387`（`noteDispatchToolResult`），后者首行判 `payload.name !== 'verify_deliverable'` 即 return；而上游 `vendor/dsh/packages/llm/llm/src/message.ts:198-205` 的 `ToolResultMessage` **根本没有 `name` 字段**，且 `:393` 错把 `isError === true` 当失败而 `verify-tool.ts:1239` 返回 `{ ok: false }` + `isError: false`。 |
| **`BUG-1113`** | P1 / `audit` / `M8,M9` | **编辑任一席位静默抹光 `routing` 合同**：`cabinet-panel.tsx:527,556,674` 只用页面上唯一有输入框的 `whenToConsult` 重建 `routing` 对象，服务端 `state-and-seat.ts` 整对象替换，每次保存直接抹掉 `cannotHandle` 与 `typicalOutputs`。 |
| **`BUG-1106`** | P1 / `audit` / `M7,M8` | **旧修法反杀乐观锁**：R8 修 `BUG-1033` 加的 `rebindSeatDraftRevision`（`cabinet-panel.tsx:311-332`）在轮询时悄悄更新了 `baseRevision` 却没刷新表单字段，导致陈旧草稿顺利骗过服务端 `expectedRevision` 覆盖他页修改。 |
| **`BUG-1098`** | P1 / `e2e` / `M9,M11` | **改后即忘反而复活旧值**：`memory-hub-panel.tsx` 的 `forgetEntry` 对任何 `status === 'applied'` 条目都调 `revert` → 整文件恢复 `beforeSnapshot`；`append` 看似删掉了，但先 `edit` 再点「忘记」会直接把编辑前旧行复活。 |
| **`BUG-1110`** | P1 / `audit` / `M7,M9` | **上游事件时序 + 异步空窗致归档永久分叉**：DSH 的 `domain/changed` 早于 `workspaceRegistry.setState` 更新 `this.state` 发出（新集合只在 `change.value.archivedSessionIds`）；同时 `closeAndArchiveMatter` 在锁 `matters:all` 前先 `await` 记忆巩固，取消归档可被反手覆写回 `archived`。 |
| **`BUG-1102`** | P1 / `audit` / `M9,M8` | **拿数组长度当持久化脏标**：`supersedePriorOptionalGrowthProposals`（`core/growth/proposals.ts:358-369`）原地改 `status` 不改数组长度，而 `dream-coordinator.ts:916-941` 仅在 `nextGp.length !== existingGp.length` 或有新发布时才落盘，导致静默丢状态迁移。 |
| **`BUG-1092`** | P1 / `audit` / `M4,M3` | **基线豁免壳绕过 M4**：`brain-hooks.ts` 的 `readSafeUtf8` 躲在 `raw-fs-imports.baseline.json` 中且不返回 `ReadResult`，把软链/读失败静默塌缩为 `''` 后回写，M3 与 M4 双棘轮全哑火。 |

*另有典型邻格逃逸与静默忽略*：`BUG-1114`（`deliverable-routes.ts:369-388` 在多文件交付默认打开 `activeFileName = undefined` 时绕过 `BUG-909` 的 README 收据核对）；`BUG-1120`（`client/contract/api.ts:394-414` 忽略服务端 `{ ok: true, noop: true }` 照常弹「6 步无损搬迁成功」）。

## 三、实时造错解剖：最近两次大提交（`7dbd19a` & `bdae696`）

两次提交都是在 **17 道门禁 + 全部棘轮 + 1,752 条测试全绿** 的状态下完成的，依然在提交前 fresh-context 对抗审查中被截下 **17 处真实缺陷（6 P1 + 11 P2）**。

### `7dbd19a`（2026-12-28 10:34，40 文件，`+2,322/-230`）—— 2 轮 FAIL 共 11 处缺陷

即便开工前做了 4 轮深取证（[归档研究](../../_archive/research/261228-role-click-feedback-divergence/README.md)），审查仍拦截了 3 P1 + 8 P2：
- `matter-coordinator.ts` 过早于 `tool/call` 落定归属且未排除 `verify_deliverable`，让核验席污染起草归属；
- `deliverable-routes.ts` 将非收据核验混入 `verifierSeatIds` / `receiptStale`；
- 未统一 `normalizeReceiptDir` 且漏传 `activeFileName = bundle.primaryFile`，**24 小时内原样复发 `BUG-1114`**；
- `cabinet-panel.tsx` 与左栏 `buildRoleBoardEntries` 的状态优先级（`waiting > running` 及直连活跃态）当场漂移；
- `reader-model.ts` 对 `receiptStale === true` 判定过松；
- `as-never-casts.baseline.json` 残留 2 条陈旧条目。

### `bdae696`（2026-12-28 14:02，54 文件，`+2,547/-1,302`，第一轮采纳本身！）—— 3 P1 + 3 P2

已通过 `pnpm check`（217 文件 / 1,752 用例）、`pnpm verify`（17/17）与 `--mode live`，仍被审出 6 处真实缺陷：
1. **P1**：`core/dream/plan.ts` 归一化验证 `contradicts` 后未映射回磁盘原行（`* foo` vs `- foo`），导致下游 `applyConflictClaim` 匹配失败并**重复追加**条目；
2. **P1**：作者在 Prompt 加了 Rule 6（禁 `delete` + `contradicts` 且 `contradicts ∈ targetLines`）并见真模型 `3/3` 过关，却**忘了在 `validateDreamModelOutput` 代码里强校验**；
3. **P1**：收窄 `EVAL_PROMPT_WATCH_PATHS` 时漏掉了 `core/ifc/taint.ts`、`core/ifc/guard.ts`、`host/host-fs-gateway.ts`、`host/routes/growth-routes.ts` 4 个模型可见文件，**在修复 watch 过宽的提交里亲手复发了 `BUG-1063`**；
4. **P2**：实现并测好了 `dream_fabricates_evidence` 雷区，却忘了在 4 条新 YAML 用例里声明它；
5. **P2**：单测覆盖了 `releaseManualProvenanceProblems`，却忘了把 `--check-manual` 接进 `dist-freshness.ts` CLI 入口，且 `_dist/README.md` 存在被 `.gitignore` 误挡风险；
6. **P2**：`memory-llm-seams.ts` 注册 `parentSignal.addEventListener('abort', ...)` 前未检查 `parentSignal.aborted`，预中止信号会挂死到超时。

### 作者自测闭环为何漏掉全部 17 处缺陷

- **40–54 文件巨型提交**：单窗塞入 4 条工作流，直接打穿人类与模型的跨边界不变量追踪上限；
- **同源作者测试**：只测「自己记得写的那条路」，不测未接上的 seam（没跑 `validate → applyConflictClaim` 往返、没跑 CLI 入口、没测预中止信号、没测 `activeFileName = undefined`）；
- **散文替代执行（Prose-as-Enforcement）**：以为写在 Prompt Rule 6 或合同里就算守住了，未在确定性边界 fail-closed；
- **零跨表面与人工清单守卫**：没有机械机制阻止 `cabinet-panel` 相对 `sidebar-slots` 漂移，也没有机制校验手写 `EVAL_PROMPT_WATCH_PATHS` 遗漏。

## 四、`src/` 修复密度与 Shotgun Surgery 共变簇

基于规范化重命名后的全部 755 次提交与近 200 次窗口统计：

### `fix:` 提交爆炸半径

| 窗口 | 含 `src/` 的 `fix:` | 文件数（均值 / 中位 / p90 / 最大） | `>=3` 文件 | `>=5` 文件 | `>=10` 文件 | 跨层（`core`/`host`/`client`） |
|---|---:|---|---:|---:|---:|---:|
| **近 200 次**（12-23..28） | 38（15 非批次 + 23 批次） | **8.1 / 7 / 14 / 42** *（非批次 **6.8 / 6 / 17**）* | **87%** *（80%）* | **71%** *（67%）* | **29%** | **63%** |
| **协调器拆分后**（12-05..28） | 121 | **7.4 / 5 / 17 / 42** | **72%** | **57%** | **26%** | **60%** |
| **全历史**（755 次） | 164 | **7.4 / 5 / 17 / 55** | **71%** | **55%** | **24%** | **60%** |

> 即使剔除批量扫 bug 提交，**80% 的日常修复仍动 `>=3` 个 `src/` 文件，67% 动 `>=5` 个**——结构上就是典型的 *Shotgun Surgery*。

### 修复密度最高文件（拆分后 `n=121`，每千行修复次数）

| 文件（`packages/dsh-smart-assistant/src/`） | 行数 | 近 200 次 `fix:` | 拆分后 `fix:` | 拆分后密度（`/kLOC`） |
|---|---:|---:|---:|---:|
| `client/contract/api.ts` | 719 | 7 | **28** | **38.9** |
| `host/routes/state-and-seat.ts`（`bdae696` 前 1,087 行） | 696 | **11** | **26** | **37.4** |
| `client/reader/reader-tab.tsx` | 508 | 4 | 16 | **31.5** |
| `client/panels/memory-hub-panel.tsx` | 1,104 | 4 | 21 | **19.0** |
| `client/board/action-board.tsx` | 1,029 | 3 | 19 | **18.5** |
| `host/host-fs-gateway.ts` | 1,134 | 8 | 19 | **16.8** |
| `client/panels/cabinet-panel.tsx` | 1,272 | 5 | 20 | **15.7** |
| `client/conversation/sidebar-slots.tsx` | 1,017 | 4 | 16 | **15.7** |
| `host/growth-coordinator.ts` | 1,412 | **12** | 22 | **15.6** |
| `host/roster-bridge.ts` | 1,193 | 8 | 18 | **15.1** |
| `host/service.ts` | 1,733 | **12** | 23 | **13.3** |
| *(对比)* `host/dispatch-coordinator.ts` | 1,782 | — | 15 | **8.4** |

> **关键发现**：最易出错的不是单纯行数最大的文件，而是**跨层状态/投影粘合面**（修复密度比 `dispatch-coordinator.ts` 高 `3–4.6×`）。

### 四个高耦合共变簇（剔除 >15 文件巨型扫盘，按 Jaccard 系数）

1. **Memory / DREAM / Growth 六方碎片簇**：`core/brain/proposals.ts ↔ core/growth/proposals.ts`（`J=0.80`）、`dream-tab.tsx ↔ memory-hub-panel.tsx`（`J=0.75`）、`dream-coordinator.ts ↔ memory-write-facade.ts`（`J=0.50`）、`memory-write-facade.ts ↔ brain-routes.ts`（`J=0.44`）、`dream/schema.ts ↔ memory-write-facade.ts`（`J=0.45`）、`growth-coordinator.ts ↔ growth-routes.ts`（`J=0.44`）。
2. **`service.ts` + `roster-bridge.ts` 中心辐射轨道**：`brain-hooks ↔ service`（8×，`J=0.40`）、`roster-bridge ↔ seat-lifecycle`（6×，`J=0.43`）、`brain-hooks ↔ matter-coordinator`（6×，`J=0.40`）、`dispatch-coordinator ↔ roster-bridge`（`J=0.50` 近 200 次）。拆成 4 个协调器文件但共享可变状态留在双中心里。
3. **`client/contract/api.ts` 投影扇出簇**：`api.ts ↔ memory-hub-panel.tsx`（`J=0.50` 近 200 次）、`api.ts ↔ cards.tsx`（`J=0.30`）、`cabinet-panel ↔ reader-tab`（8× 全史）、`sidebar-slots ↔ cabinet-panel`（8× 全史）。
4. **IFC 安全双生簇**：`core/ifc/guard.ts ↔ core/ifc/paths.ts`（6× 拆分后，`J=0.55`）。

## 五、「零产品发现率」悖论与 `HEAD` 现态实证缺陷

### `BUG-671`–`BUG-1120`（n=450）来源与自动门禁真发现率

| 时期 | 卡数 | `audit` | `contract` | `gate` | `e2e` | `toolchain` | `runtime` | 静态门禁 / 冻结 CDP 抓到的产品缺陷 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| R1–R7（棘轮前） | 343 | 143 | 170 | 16 | 1 | 13 | **0** | `gate` **`0/16`** · 冻结 `e2e` **`0/1`** |
| R8（后棘轮第一波） | 71 | 36 | 11 | 24 | 0 | 0 | **0** | `gate` **`0/24`** · 冻结 `e2e` **`0/0`** |
| Post-R8（最新 36） | 36 | 26 | 0 | 2 | 8 | 0 | **0** | `gate` **`0/2`** · 冻结 `e2e` **`0/8`** |
| **合计** | **450** | **205 (45.6%)** | **181 (40.2%)** | **42 (9.3%)** | **9 (2.0%)** | **13 (2.9%)** | **0 (0.0%)** | **`gate`: `0/42 (0%)` · 冻结 `e2e`: `0/9 (0%)`** |

- 26 张后棘轮 `source: gate` 卡中：**24 张全是防线自身漏洞**（其中 12 张直接打穿 2026-12-23 新装的 4 道棘轮与 `commit-evidence`），2 张是共享宿主机 CPU 负载 flake——**`0/26` 产品缺陷**。
- 8 张后棘轮 `source: e2e` 卡中：4 张是 CDP 探针自身缺陷，4 张真 P1 产品缺陷（`BUG-1088, 1098, 1099, 1118`）**全部来自一次性探索脚本或手工 `pnpm e2e:ui` 走查，零张来自自动化冻结 `cdp:journeys` 或 `walk:dirty`**。
- **真正有效的发现通道全部是对抗与探索**（`audit`+`contract` 占 `86%`、探索 `e2e`、提交前 fresh-context 4-Shot 对抗审查截下 17 处），而防线层则呈现明显的 `M1`/`M12` 自我喂养递归。

### 本轮直接核实的 `HEAD bdae696` 现态问题汇总

| 编号 | 位置 | 性质 | 一句话证据 |
|---|---|---|---|
| **L1** | `src/host/routes/state-route.ts:102` | 产品缺陷（被假桩掩盖） | 上游 `SessionSummary` 无顶层 `agentPreset` 字段，代码缺省回落 `'cabinet-general'`，非主理人档位非空会话可能混入主理人分话题；被 `real-cabinet-harness.ts:678` 伪造字段掩盖。 |
| **L2** | `src/host/service.ts:1484` | 提示词自相矛盾 | `consumeTurnGuidance` 未区分客厅 vs 专事，直接命令调用 `cabinet_ask(to=...)`，撞上客厅禁调 `cabinet_ask` 雷区。 |
| **L3** | `src/host/routes/workflow-routes.ts:141` | 架构规则违例 | 收件箱默认唤醒提示硬编码「交断网财务专席离线核验」，违背零示范席位硬编码。 |
| **L4** | `src/host/service.ts:596` 及 10 处调用 | 并发丢失更新风险 | `commitMatter` 无内部锁/CAS，17 个调用点中 10 个完全无锁覆盖写 `matters.json`；且 `GET /api/cabinet.state` 暗藏 3 处状态变异。 |
| **D1** | `docs/contracts/data-model.md:29` | 活合同漂移 | 仍写 `SQLite v3`，实际与 `security.md:13` 及 `index-engine.ts:39` 为 `Schema v5`。 |
| **E1** | `checks/eval/suite.yaml` + `run.ts` | 评测基线失鲜/戏台 | `--audit-only` 退出码 `1`（4 文件改后 `prompt_sha` 失鲜）；`minPassPowerK: 1` 拒收第一轮无雷区 DREAM live 结果（`0.750`）；2 组套件为戏台型假安心。 |
