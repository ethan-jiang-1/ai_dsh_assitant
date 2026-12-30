# 错误类别注册表（Mistake Class Registry）

> **这份表是活账本，不是合同。** 现态契约住 `docs/`，决定理由住 `notes/`，这里只回答一个问题：
> **这一类问题已经出现几次、当前被哪一层挡住、还缺什么、第几次出现必须停止打补丁。**
>
> 归并方法、判据与复算命令见
> [逃逸率取证与错误类别归并](../_archive/research/261223-escape-rate-and-mistake-classes/261223-escape-rate-forensics.md)。
> 历史计数是 2026-12-23 对 BUG-671–BUG-1013（343 张，七轮）的关键词归并结果；新卡在 frontmatter
> 用 `classes:` 声明归属，由 [`pnpm mistake:classes`](../../tools/maintenance/mistake-classes.ts) 复算。

## 怎么用

1. **建卡时**：在 frontmatter 写 `classes: [M4, M8]`（可多类）。不确定就写 `classes: [未归类]`——
   强行归类比不归类更糟。
2. **写 `## 修好定义` 时**：第五轴「为什么更高一层行不通」必须对着本表的「当前最高强制层」与
   「已知缺口」回答。答不出来说明该升维。
3. **关卡时**：`pnpm backlog:close-bug` 会核 `classes:` 非空、第五轴非空；并发类（M7/M9）的
   `时序` 轴不得答「不适用」。
4. **熔断**：同一类第 3 次出现，禁止再打局部补丁——必须做 L1 重构，或在卡上写明为什么更高层
   行不通。

## 注册表

| 编号 | 类别 | 历史计数 | 当前最高强制层 | 已知缺口 | 熔断阈值 |
|---|---|---:|---|---|---:|
| M1 | 门禁/评测/发布扫描自身假绿·绕过·fail-open | 37 | L2 `pnpm probe:gates`（基线见 `tools/maintenance/gate-probes.baseline.json`）+ `protection-floor` + `RATCHET_BASELINE_PATHS` + lint 配置指纹 | `protection-floor` 已覆盖 16/16 门核心 `*Problems()` 负例地板，`commit-evidence-cli` 已单调拦截全区间棘轮增长与 `--no-renames` / `readGitBlob` fail-closed；逐 core 地板不等于逐分支证明 | 3 |
| M2 | 机密/污点/隔离/越权/SSRF | 148 | L2 Gate 2/4 物理三档 + `ifc` 单一入口 | 门禁全静态、零运行态；host fast harness 的 typed contract stub 已与真 seam 分层标注；`cabinet-real-controller-seams.spec.ts` 经 `bootRealWebStack` 覆盖真实 `SessionController` / SQLite `sessionQuery` / `WorkspaceRegistry` / `ScheduleService`；`seat-routes` / `inbox-memory-routes` 已迁真 stack（48/69） | 3 |
| M3 | 路径围栏：软链/包含校验/穿越/逃逸 | 108 | **L2 `rawFsImportRatchetProblems` + `FS_BOUNDARY_OWNERS`（`37718cd` / `99bfe86`）** | `checks/gates/raw-fs-imports.baseline.json` 0 文件（存量已清零）；`FS_BOUNDARY_OWNERS` 已单源收口至 `checks/gates/boundary-owners.ts` 并在 `commit-evidence` 高危面强制复核 | 3 |
| M4 | 损坏账本/解析失败 fail-open 静默回落 | 69 | **L2 `failOpenCollapseRatchetProblems`（`f3b1462` / `99bfe86`）** | `checks/gates/fail-open-collapses.baseline.json` 0 站点；已封堵 `let`-default、`const` 空别名、200d TTL 上限、反自审/占位符审批及写函数禁 `fail-open-ok`；`appendQuarantineDrafts` 与 `migrateDeskContents` 静默 catch 已显性化诊断 | 3 |
| M5 | 表示变体：大小写/编码/别名/全半角/归一化 | 47 | L3 `tests/fixtures/adversarial-input-corpus.ts` | **L2 形态经 2026-12-23 实测不可行**：「扩展名比较前必须 `toLowerCase()`」在 `src/`+`checks/`+`tools/`+`probes/` 命中 63 处，逐条看**全部是合法用法**（仓内文件按约定小写、构建产物比对、且 BUG-1007 那处已修成 `lowerName`）。真正的 M5 缺陷只在「输入不可信」的面上成立（tarball 扫描、路径白名单），而那是每个面各自的领域判断，机械规则判不了。杠杆在 L3：该语料只有 1 个消费者、`fence-parameter-inventory.spec.ts` 零消费者 | 3 |
| M6 | ParseGap：解析分歧/正则不全/围栏 | 62 | L3 分散在各处 spec | 第二轮已把围栏/frontmatter/注释/引用/memory provenance 等解析器收口进 `src/shared/`（23 个 src 消费者）；仍余 `core/verify/markdown-scan.ts` 与 `client/contract/markdown-fence.ts` 两个 compat barrel，及 `core/safety/parse.ts` 内联围栏 fallback 一处 | 3 |
| M7 | 并发/竞态/乱序/二次进入/乐观锁 | 52 | L3 `coordinator-failure-matrix.spec.ts` | R6 有 56/73 张卡把「时序」轴答成不适用；12 张并发类卡同样豁免；2026-12-30 复验沿用 `coordinator-state-kernels` BUG-1110 回归，无新增局部补丁 | 3 |
| M8 | 双投影/双实现/SSOT 漂移 | 64 | L2 部分（`contractMirrorProblems` + `src/shared/cabinet-api.ts`） | 覆盖 7 个上游同名接口与 `CabinetStateWireShape` 5 个三态投影器；其余双实现无机械守卫 | 3 |
| M9 | 时序/生命周期/撤销/重试副作用 | 82 | L3 分散在各处 spec | 无「失败/取消/撤销/重试后状态与副作用仍在正确位置」的通用断言；2026-12-30 复验沿用 archive/unarchive 与 wake-counter 回归，无新增局部补丁 | 3 |
| M10 | 截断/上限/预算/无界读 | 48 | L3 分散在各处 spec | 无统一的「上限必须显式」守卫 | 3 |
| M11 | UI 错误态/可访问性/本地化 | 57 | L3 `ux-invariants-contracts` + `walk:dirty` 5 视口 | 冻结旅程是回放非真模型；错误态/无障碍断言靠逐卡补 | 3 |
| M12 | 测试自身：断言锁错行为/夹具漂移/跳过 | 30 | L2 部分（AST `privateMockRegressionProblems` + `lanes.ts` 禁 retry/skip + `as-never` 基线） | `checks/test/asset-discipline.baseline.json` 0 round 文件 / 0 BUG 标题；`as-never-casts.baseline.json` 已压降至 `10 文件 / 13 指纹 / 14 处`（-97.0%）；`protection-floor` 已覆盖 16/16 门核心负例，逐分支负控仍靠 review | 3 |

**九类七轮全勤**（每轮都出现）：M2、M4、M5、M6、M7、M8、M9、M10、M11。
**计数最大但非全勤**：M3（108 张，R2/R3 为 0）。

## 强制层怎么读

| 层 | 含义 | 本仓载体 |
|---|---|---|
| L1 | 架构与边界重切——非法状态在设计上写不出来 | 单一 owner、互斥联合类型、一波迁清并删旧入口 |
| L2 | 类型 / lint / 门禁 / 运行时硬门——写歪或跑歪的瞬间炸错并指路 | `checks/gates/*`、`checks/test/lanes.ts`、pre-push hook |
| L3 | 行为测试与真实环境驱动 | `tests/**`、`probes/cdp/*` |
| L4 | 盲测行为 Eval（概率性轨道专属） | `checks/eval/*`（opt-in，不在 CI） |
| L5 | Prompt / Skill / 规则文档——最末位兜底 | `AGENTS.md`、`docs/`、`.agents/skills/*` |

**降级必须自证**：从上往下试，写不出「为什么更高一层行不通」的硬理由，就不许降到更低一层。
凡本表「当前最高强制层」写着 L5 或「无」的类别再次翻车，**不允许加粗语气重写文档**，必须当场升维。

## 未归类

关键词归并有 29 张卡未命中任何类别。`classes: [未归类]` 是合法取值，但它是**待办信号**——
连续 3 张未归类说明这张表该扩类了，而不是说明这些 bug 无法归类。
