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

## 根 `AGENTS.md` 十四条硬规则

| # | 规则 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|---|
| 1 | 绝不碰 `vendor/dsh` | Gate 5 + CI 末步 + pre-commit/pre-push + `sync-dsh` 需 `--confirm-human-sync` | L2 | BUG-1012：Gate 5a `git status` 失败时 fail-open（已修） |
| 2 | 双 home | Gate 9 `dshHomeInheritanceProblems` | L2 | 取样只喂 `tools/`+`probes/` 的 `.mjs`/`.ts`；`checks/**` 与所有 `.sh` 不在取样内；BUG-711、BUG-1013 绕过 |
| 3 | ADR 三步找法 | Gate 16 `adrDiscoveryGuardProblems`（只校验入口文档提到 `notes/rejected/` 与 `.rgignore`） | L2 部分 | 「真的做了检索」无守卫 |
| 4 | 窄证据 / DSH-First / 反假绿 | Gate 2 `privateMockRegressionProblems` + 跑器禁 `.skip`/`.only`/空跑/快照刷绿 | L2 部分 | 共享 harness 内的手写 stub 与 `vi.mock` 不受管；5 个 legacy 文件永久白名单 |
| 5 | 物理分层与零硬编码 | Gate 1/2/3/4 | L2 | 席位 ID 只查 4 个固定字面量 |
| 6 | 先立卡（跨面 / ≥3 文件） | `commit-evidence.ts`（`pre-push` + CI）：改动 `>= 3` 个代码文件须同提交更新 `_backlog/{issues,bugs}/` 或带 `Card:` trailer | L2 | trailer 可指向已有活跃卡；是否严格在写第一行码前立卡仍靠作者自律 |
| 7 | 步步为营、死路回退留负知识 | **无** | — | 「死路是否留了 note」无守卫 |
| 8 | 生态只借思路、不装重包 | Gate 6/8 `dependencyPoseProblems` + `compositionHygieneProblems` | L2 部分 | 「不引入重型 eval 框架」无守卫（靠 `notes/rejected/` 的否决记忆） |
| 9 | 临时文件只落 `runtime/tmp/`、测试数据只落 `runtime/e2e/` | Gate 10 `scratchPathProblems` | L2 部分 | 取样 = `checks`/`probes`/`tools`；脚本搬到 `packages/` 或 `tests/` 即逃逸；BUG-121 绕过 |
| 10 | 入库边界 / 仓根闭集 | Gate 11 `rootLayoutProblems` + `trackedContentProblems` | L2 | gitignored 新根目录不可见；BUG-120 绕过 |
| 11 | 决策记忆的家 | Gate 16 `noteOwnerProblems`（只管「写了之后格式/入链对不对」） | L2 部分 | 「该不该写这条 note」被明确否决为门禁（`notes/rejected/process/2026-11-30-…`） |
| 12 | 静默运行（零自找授权） | CDP 冻结旅程的零 `approval/asked` 回归断言 | L3 部分 | 只覆盖 12 条被脚本化的旅程 |
| 13 | 调研先行（先 research 后 issue） | 无 | — | 默认建议靠语义审查；`research/` 题名页的「产出的卡」与 Gate 15 活消费者是两侧兜底 |
| 14 | 收口即归档（issue / bug / research 自动退场） | Gate 15 拦已结滞留与无活消费者 research；触发点靠常驻规则 + `backlog-closeout` skill | L2 部分 | 「已经落地却还没翻状态」没有机械信号，只能靠语义审查 |

## `docs/testing.md` 关键条文

| 条文 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|
| §一.1 只 Mock 昂贵或非确定性边界 | Gate 2 具名清单 + 跑器 | L2 部分 | harness 内部 stub 不查；46/59 host spec 共用 stub 掉 `sessionQuery`/`sessionController` 的 harness |
| §一.2 拒绝行覆盖率 KPI | 设计上无阈值 | — | 等价于「未覆盖代码可静默发版」（有意分歧，见 §八） |
| §一.3 Plane 4 行为评测 | **无**（opt-in，不在 `check`/`check:ci`/CI） | — | `pins.code_sha` 落后 HEAD 346 提交；`--metamorphic` 只覆盖 6/35 题 |
| §一.5 探索必经分诊再冻结 | **无** | — | 靠人排期 |
| §五 三轴 + 相反证据 | **部分**：`backlog:close-bug` 机械拦第五轴与 M7/M9 的时序豁免（`b14f715`） | L2 | 值域/表示/相反证据三轴仍无守卫 |
| §五.3 分级提交前 fresh-context 对抗复核 | **已装**：`pre-push` + `.github/workflows/ci.yml` 要求 `Adversarial-Review:` trailer（覆盖 `core/{ifc,knowledge,verify,roster 状态+portability/store}`、`host/{routes,coordinators,core-surfaces,fs-gateway}`、`client/api`） | L2 | trailer 可被伪造；无法证明复核真的发生 |
| §五.4 小提交与二犯必重构 | **已装**：`backlog:close-bug` 机械熔断（`checkCircuitBreakerForCloseout`：同类达阈值 3 无 `- L1重构：` 阻断关单） | L2 | 仅守 BUG-1014+ 新卡关单，不拦截未立卡的直接提交 |
| §五 停止按轮次堆叠 `roundN-*` 补丁测试 | **已装**：`checks/test/lanes.ts` `assetDisciplineProblems` AST 棘轮（`36925b0`） | L2 | 74 个 round 文件 + 657 个 BUG 标题 `it()` 在棘轮里，只降不升 |
| §七 负控是义务，新门禁必配红测 | **已装**：`tests/checks/protection-floor.test.ts` 校验 16/16 道门每门核心 `*Problems()` 均在 `tests/checks/*.test.ts` 有负例调用 | L2 | 仅核存在核心调用，不静态证明每个分支均看过红 |
| §七 金样 refresh 每个 diff 必须人工过目 | 部分：跑器阻断 refresh 环境变量 | L2 部分 | 「看了 diff」无守卫 |
| §八 全层禁 retry | **已装**：`checks/test/lanes.ts` `testDirectiveProblems` 机械拦截 `vi.retryTimes()` 与测试级 `{ retry/retries: >0 }` | L2 | 不覆盖 `vitest.config.ts` 手改（靠 review） |
| §三 改动面 → 最小必跑命令 | **无** | — | `pnpm check` 不按改动面强制附加 `check:ui` / `cdp:journeys` / `pack-parity` |

## `docs/policy.md` 关键条文

| 条文 | 强制手段 | 层 | 已知缺口 / 复发 |
|---|---|---|---|
| §二.5 冻结 Gate 13–16 词法扩容 | 靠人不改（无机械守卫） | — | 方向是「不再长」 |
| §二.5 新增门禁必须消灭可复现的产品级缺陷类 + 先红后绿负例 | **部分**：`tests/checks/protection-floor.test.ts` 强制每道门在 `tests/checks/*.test.ts` 配核心函数测试 | L2 部分 | 缺陷类可复现性仍靠评审判断 |
| §二.6 门禁退役三处同步 | 部分：`protection-floor` 强制改 baseline | L2 部分 | `docs/policy.md` 与 `notes/rejected/process/` 登记无守卫 |
| §一 表头「全部配备负例单测」 | **已装**：`tests/checks/protection-floor.test.ts` 校验 16/16 门核心函数负例覆盖 | L2 | 仅核存在核心调用 |

## 本轮新增的强制器（2026-12-23）

| 强制器 | 封死的错误类别 | 提交 | 形态 |
|---|---|---|---|
| `rawFsImportRatchetProblems` | M3 路径围栏（108 张） | `37718cd` | Gate 2 棘轮：38 个历史文件只降不升 |
| `failOpenCollapseRatchetProblems` | M4 fail-open 静默回落（69 张） | `f3b1462` | Gate 2 棘轮 + `fail-open-ok: 原因｜owner｜expires` 豁免（到期即红） |
| 错误类别注册表 + `mistake:classes` | 全部 12 类 | `b14f715` | 账本 + 审计脚本（不进 `pnpm verify`，守住 Gate 13–16 冻结） |
| `backlog:close-bug` 三项前置 | M7/M9 时序豁免、缺第五轴 | `b14f715` | 关卡卡点（工具，不是门禁） |
| `assetDisciplineProblems` | M12 测试锁实例（30 张） | `36925b0` | 跑器 AST 棘轮：74 文件 + 657 标题只降不升 |
| `pre-push` + CI `commit-evidence` | 高危面复核跳过 / 多文件无卡 | `03c8794` / S2 | `pre-push` + `ci.yml`：`Adversarial-Review:` / `Contract:` / `Card:`（覆盖返工热点） |
| `protection-floor` 16/16 门负例地板 | M1 门禁缺负例 | S2 | `tests/checks/protection-floor.test.ts` 核心 `*Problems()` 覆盖校验 |
| `testDirectiveProblems` 禁 retry | M12 测试 retry 掩盖 flake | S2 | `checks/test/lanes.ts` 拦截 `vi.retryTimes()` 与测试级 `{ retry > 0 }` |

## 无强制且已翻车 —— 必须处理

`pnpm rule:enforcement` 会逐行列出这一节。**这里的每一条要么升维、要么删除，不允许再写一遍散文。**

| 规则 | 复发证据 | 建议方向 |
|---|---|---|
