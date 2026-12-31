# 规则 ↔ 强制器对照表

> **这张表的用途只有一个：让「这条规则又翻车了」变成一个机械动作，而不是一次礼貌的反省。**
>
> 两条铁律（照抄自 pstack `correct`，本仓 2026-12-23 采纳）：
>
> 1. **强制手段写着「无」的规则再次翻车，不允许加粗语气重写**——必须当场升维到更高一层
>    （架构 → 类型/lint/门禁 → 行为测试 → Eval → 文档），或删除。
> 2. **已被架构消灭的规则，直接从表里删掉**，不留两份事实源。
>
> 审计：`pnpm rule:enforcement`（[`tools/maintenance/rule-enforcement.ts`](../../tools/maintenance/rule-enforcement.ts)）
> 会报出「强制手段 = 无 且已有复发记录」的行——那是必须处理的，不是可选的。
>
> 数据底座见 [逃逸率取证与错误类别归并](../_archive/research/261223-escape-rate-and-mistake-classes/261223-escape-rate-forensics.md)。
> **本表是账本，不是合同**：现态契约住 `docs/`，决定理由住 `notes/`。

## 强制层

| 层 | 含义 |
|---|---|
| L1 | 架构与边界重切——非法状态在设计上写不出来 |
| L2 | 类型 / lint / 门禁 / 运行时硬门——写歪或跑歪的瞬间炸错并指路 |
| L3 | 行为测试与真实环境驱动 |
| L4 | 盲测行为 Eval（概率性轨道专属） |
| L5 | Prompt / Skill / 规则文档——最末位兜底，跳过它不会有任何东西报错 |

## 根 `AGENTS.md` 硬规则表

| # | 规则 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|---|
| 1 | 绝不碰 `vendor/dsh` | Gate 5 + CI 末步 + pre-commit/pre-push + `sync-dsh` 需 `--confirm-human-sync` | L2 | BUG-1012：Gate 5a `git status` 失败时 fail-open（已修） |
| 2 | 双 home | Gate 9 `dshHomeInheritanceProblems`：覆盖 `checks`/`tools`/`probes` 的 TS/JS/`.sh`；shell 必须 source `tools/dev/env.sh`，进程内隔离写入只走 `tools/dev/dsh-home-env.ts`（`swapDshHomeEnv`） | L2 | 新增 direct-read 仍必须结合 `fail-open` 语义审；Gitignored 的临时脚本不在 `git ls-files` 管理内 |
| 3 | ADR 三步找法 | Gate 16 `adrDiscoveryGuardProblems`（只校验入口文档提到 `notes/rejected/` 与 `.rgignore`） | L2 部分 | 「真的做了检索」无守卫 |
| 4 | 窄证据 / DSH-First / 反假绿 | Gate 2 AST `privateMockRegressionProblems` + 跑器禁 `.skip`/`.only`/空跑/快照刷绿 + `as-never` 基线（`14` 处） | L2 部分 | 共享 harness 内的手写 stub 仍需人工审（已对齐 `Pick<SessionQueryEngine/SessionController>` 与非弃用 `readEvents()`）；动态槽位/Cordis 事件测试辅助保留局部结构类型转换 |
| 5 | 物理分层与零硬编码 | Gate 1/2/3/4 | L2 | 席位 ID 只查 4 个固定字面量 |
| 6 | 先立卡（跨面 / ≥3 文件） | `commit-evidence.ts`（`pre-push` + CI）：改动 `>= 3` 个代码文件须同提交更新 `_backlog/{issues,bugs}/` 或带 `Card:` trailer | L2 | trailer 可指向已有活跃卡；是否严格在写第一行码前立卡仍靠作者自律 |
| 8 | 生态只借思路、不装重包 | Gate 6/8 `dependencyPoseProblems` + `compositionHygieneProblems` | L2 部分 | 「不引入重型 eval 框架」无守卫（靠 `notes/rejected/` 的否决记忆） |
| 9 | 临时文件只落 `runtime/tmp/`、测试数据只落 `runtime/e2e/` | Gate 10 `scratchPathProblems` | L2 部分 | 取样 = `checks`/`probes`/`tools`；脚本搬到 `packages/` 或 `tests/` 即逃逸；BUG-121 绕过 |
| 10 | 入库边界 / 仓根闭集 | Gate 11 `rootLayoutProblems` + `trackedContentProblems` | L2 | gitignored 新根目录不可见；BUG-120 绕过 |
| 11 | 决策记忆的家 | Gate 16 `noteOwnerProblems`（只管「写了之后格式/入链对不对」） | L2 部分 | 「该不该写这条 note」被明确否决为门禁（`notes/rejected/process/2026-11-30-…`） |
| 12 | 静默运行（零自找授权） | CDP 冻结旅程的零 `approval/asked` 回归断言 + `dev-startup` 模型可见性单测 | L3 部分 | 只覆盖 12 条被脚本化的旅程与启动入口的模型可见性 |
| 14 | 收口即归档（issue / bug / research 自动退场） | Gate 15 拦已结滞留与无活消费者 research；触发点靠常驻规则 + `backlog-closeout` skill | L2 部分 | 「已经落地却还没翻状态」没有机械信号，只能靠语义审查 |

## `docs/testing.md` 关键条文

| 条文 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|
| §一.1 只 Mock 昂贵或非确定性边界 | Gate 2 具名清单 + 跑器 | L2 部分 | host fast harness 的 `sessionController`/`sessionQuery` typed contract stub 已在 `docs/testing.md` §一.1 明确标注（非真控制器证明）；真接缝由 `bootRealWebStack` 的 `cabinet-real-controller-seams.spec.ts` 覆盖；`seat-routes` / `inbox-memory-routes` 已迁真 stack，fast harness 文件数 50/69→48/69；剩余迁移属质量改善项而非口径冲突 |
| §一.2 拒绝行覆盖率 KPI | 设计上无阈值 | — | 等价于「未覆盖代码可静默发版」（有意分歧，见 §八） |
| §五 三轴 + 相反证据 | **部分**：`backlog:close-bug` 机械拦第五轴与 M7/M9 的时序豁免（`b14f715`） | L2 | 值域/表示/相反证据三轴仍无守卫 |
| §五.3 分级提交前 fresh-context 对抗复核 | **已装**：`pre-push` + `.github/workflows/ci.yml` 要求 `Adversarial-Review:` trailer（覆盖 `core/{ifc,knowledge,verify,roster 状态+portability/store}`、`host/{routes,coordinators,core-surfaces,fs-gateway}`、`client/api`） | L2 | trailer 可被伪造；无法证明复核真的发生 |
| §五.4 小提交与二犯必重构 | **已装**：`backlog:close-bug` 机械熔断（`checkCircuitBreakerForCloseout`：同类达阈值 3 无 `- L1重构：` 阻断关单）+ `commit-evidence` 保留高危 `Adversarial-Review:` / 跨测 `Contract:` / 多文件 `Card:` 与全区间棘轮基线单调校验（已退役空转 `Class-Premise:` 样板 trailer，见 `notes/rejected/process/`） | L2 | BUG 关单熔断仍在；普通低风险单文件不设重复填表 |
| §五 停止按轮次堆叠 `roundN-*` 补丁测试 | **已装**：`checks/test/lanes.ts` `assetDisciplineProblems` AST 棘轮（`36925b0`） | L2 | 历史 round 文件与 BUG 标题 `it()` 已清零，基线保持为空；新增即红 |
| §七 负控是义务，新门禁必配红测 | **已装**：`tests/checks/protection-floor.test.ts` 逐 core 校验每个 `*Problems()` 都在 `tests/checks/*.test.ts` 有负例调用 | L2 | 每个分支仍可能未看过红；逐 core 地板不是逐分支证明 |
| §七 金样 refresh 每个 diff 必须人工过目 | 部分：跑器阻断 refresh 环境变量 | L2 部分 | 「看了 diff」无守卫 |
| §八 全层禁 retry | **已装**：`checks/test/lanes.ts` `testDirectiveProblems` 机械拦截 `vi.retryTimes()` 与 `tests/` 级 `{ retry/retries: >0 }`；`tests/checks/test-runner.test.ts` 断言 `vitest.config.ts` 零正整数 `retry`/`retries` | L2 | 已覆盖配置与单测层；环境变量动态覆写靠 review |

## 已降级为流程提醒（非硬规则）

- 根 `AGENTS.md` #7（步步为营、死路回退）与 #13（调研先行）：没有可判定的代码后置事实，已从硬规则表移出，留在对应 on-demand skill。
- `docs/testing.md` §一.3（Plane 4 opt-in）、§一.5（探索分诊）与 §三（改动面速查）：是流程建议，不设机械强制；不再计入 `rule:enforcement` 的未强制清单。

## `docs/policy.md` 关键条文

| 条文 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|
| §二.5 冻结 Gate 13–16 词法扩容 | 靠人不改（无机械守卫） | — | 方向是「不再长」 |
| §二.5 新增门禁必须消灭可复现的产品级缺陷类 + 先红后绿负例 | **部分**：`tests/checks/protection-floor.test.ts` 强制每道门在 `tests/checks/*.test.ts` 配核心函数测试 | L2 部分 | 缺陷类可复现性仍靠评审判断 |
| §二.6 门禁退役三处同步 | 部分：`protection-floor` 强制改 baseline | L2 部分 | `docs/policy.md` 与 `notes/rejected/process/` 登记无守卫 |
| §一 表头「全部配备负例单测」 | **已装**：`tests/checks/protection-floor.test.ts` 逐 core 校验 16/16 门核心函数负例覆盖 | L2 | 每个分支仍可能未看过红 |

## 本轮新增的强制器（2026-12-23）

| 强制器 | 封死的错误类别 | 提交 | 形态 |
|---|---|---|---|
| `rawFsImportRatchetProblems` + `FS_BOUNDARY_OWNERS` | M3 路径围栏（108 张） | `37718cd` / `99bfe86` | Gate 2 棘轮：`checks/gates/raw-fs-imports.baseline.json` 已清零（0 文件），边界拥有者单源定义于 `checks/gates/boundary-owners.ts` |
| `failOpenCollapseRatchetProblems` | M4 fail-open 静默回落（69 张） | `f3b1462` / `99bfe86` | Gate 2 棘轮 + `fail-open-ok` TTL（<=200d，反自审/占位符审批）+ `let`-default / `const` 空别名 / 写函数禁 `fail-open-ok` |
| `RATCHET_BASELINE_PATHS` + 全区间 `commit-evidence-cli` | M1 基线只增不减与重命名绕过 | `99bfe86` | `checks/gates/ratchet-growth.ts` 纯 JSON 基线单调校验（Gate 2 与 `commit-evidence` 共享）+ 单次 `git rev-list` 祖先集合 + `--no-renames` + `readGitBlob` fail-closed |
| AST `privateMockRegressionProblems` + `vitest.config.ts` 零 retry | M12 假 Mock / retry 掩盖 flake | `99bfe86` | AST 拦 `FakeAgent` / `h.makeFakeAgent` / 常量服务名假注入 + `tests/checks/test-runner.test.ts` 断言 `vitest.config.ts` 零正整数 `retry`/`retries` |
| `src/shared/cabinet-api.ts` + `request-schema.ts` | 外部 HTTP 边界与非法状态 | `d97864a` | 单源 `CabinetStateWireShape`、5 个三态投影器（含 `projectMattersState`）与 14 个 POST 路由 `400 invalid_request` 校验 |
| `waitForArchiveIdle()` + `as-never` 清债 | M12 盲等与类型逃逸 | `7e96d3c` | 无副作用确定性等待 barrier、`Pick<SessionQueryEngine/SessionController/ScheduleService>` harness、`as-never` 461→14（-97.0%） |
| 错误类别注册表 + `mistake:classes` | 全部 12 类 | `b14f715` | 账本 + 审计脚本（不进 `pnpm verify`，守住 Gate 13–16 冻结） |
| `backlog:close-bug` 三项前置 | M7/M9 时序豁免、缺第五轴 | `b14f715` | 关卡卡点（工具，不是门禁） |
| `assetDisciplineProblems` | M12 测试锁实例（30 张） | `36925b0` | 跑器 AST 棘轮：round 文件 0、BUG 标题 0，新增即红 |
| `pre-push` + CI `commit-evidence` | 高危面复核跳过 / 多文件无卡 / 棘轮基线回涨 | `03c8794` / S2 / S4 | `pre-push` + `ci.yml`：`Adversarial-Review:` / `Contract:` / `Card:` + 全区间棘轮单调校验（退役样板 `Class-Premise:`） |
| `protection-floor` 16/16 门负例地板 | M1 门禁缺负例 | S2 | `tests/checks/protection-floor.test.ts` 核心 `*Problems()` 覆盖校验 |
| `testDirectiveProblems` 禁 retry | M12 测试 retry 掩盖 flake | S2 | `checks/test/lanes.ts` 拦截 `vi.retryTimes()` 与测试级 `{ retry > 0 }` |
| 注释卫生 L2 拦截栈（`no-warning-comments` + `sonarjs/no-sonar-comments`） | 坏注释 / 敷衍标签 / 抑制绕过 | S3 | `.oxlintrc.json` 拦截 `TODO`/`FIXME`/`HACK`/`XXX`/`NOSONAR`，叠加既有 `reportUnusedDisableDirectives`、`typescript/ban-ts-comment`、Gate 2 `fail-open-ok` TTL、Gate 6 `exportJsdocProblems` 与 `lanes.ts` `assetDisciplineProblems`（不启用实测静默空转的 `sonarjs/no-commented-code`） |

## 无强制且已翻车 —— 必须处理

`pnpm rule:enforcement` 会逐行列出这一节。**这里的每一条要么升维、要么删除，不允许再写一遍散文。**

| 规则 | 复发证据 | 建议方向 |
|---|---|---|
