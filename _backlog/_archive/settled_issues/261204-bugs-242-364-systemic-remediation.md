---
status: 已结
opened: 2026-12-04
---

# BUG-242–364 系统性根因分析与全量修复收口（101 项）

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 全量 `pnpm check`（367/367 测试 + 17 门禁）+ `pnpm probe:gates`（7/7）+ `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）+ `pnpm cdp:journeys`（5/5）+ `pnpm walk:dirty`（全绿）

> 来源：用户授权作为 owner 对 [`../../bugs/`](../../bugs/README.md) 全部 101 张活跃缺陷卡（`BUG-242`–`BUG-321`、`BUG-344`–`BUG-364`）进行系统性根因分析并自主落地修复，严格遵守 `vendor/dsh` 只读铁律（Gate 5）、客户端 `<= 3,000` LOC 预算（Gate 7b）与 [docs/testing.md](../../../docs/testing.md) 五级测试台阶。

## 外部结果三要素

- **触发**：全仓源码深度审计与隔离探索暴露出 101 个缺陷（含 5 个 P0、73 个 P1、23 个 P2），系统性归纳为六大根因簇：
  1. **基础设施与门禁失明/假绿**：测试跑器 `allowSkip` 跨车道泄漏、反思评测永真析取假绿、PID 回收/空文件误杀进程组、门禁扫描器 `stripCodeComments` 误伤 `.sh`/正则、动态导入与重导出漏检、sweep 仅看顶层 `mtime` 与 CDP 驱动/walk/诊断脚本边界缺口；
  2. **核验、引用、算术与文档解析失真**：数量级量词与千分位边界错配、未执行脚本伪授予 `host-recomputed`、`figures.slice(0, 6)` 截断、逗号与 `%` 算术错算、Markdown 4 反引号围栏/否定标题/粗体状态/中英文引用/二进制文件读取与 PDF `TJ`/页码/XLSX 拼音/未缓存公式列错位；
  3. **安全围栏、IFC 污点、记忆防投毒与文件脑并发**：`cabinet-external` 控制面读洞、全局记忆广播与跨席 PII/密钥漏放、离线计算无上限读盘与 `dataDir` 越权、符号链接与悬空软链绕过、`sessionParent` 内存重启断链、零宽字符投毒、200 行替换边界、快照尾部截断、Skill/SOUL 与硬守卫冲突及异步 `atomicWriteFile` 缺 `mkdir`；
  4. **异步编排、子代理与专事状态机竞态**：`flushSettlements` `await` 前提前 `splice` 致并发审批变空正文「已完成」、错误派单假报完成、`waitForSessionTurn`/`sendMessage`/`startActivation`/`openMatter`/`closeAndArchiveMatter`/`reopenMatter`/`rotateSeat`/`reconcileActiveMatters` 跨 `await` 状态竞争与映射泄漏、插件卸载定时器/微任务未清、`slice(-N)` 驱逐活跃记录及轮转复活过期日程；
  5. **例行日程、收件箱、HTTP 路由与名册校验不一致**：`weekdays` `0..6` vs ISO `1..7`、例程改删/空列表/改 `seatId` 不同步与同步伪报 `ok`、收件箱滞留已删文件、路由缺共享文件锁 (`withBrainWriteLock`)、`pin-memory` 绕过校验与冒标来源、承诺整表覆写丢失非托管行、非法的 `turn-intent`/损坏 `verification.json`/错误码混用与名册/工作台祖先目录校验缺口；
  6. **客户端 UI 交互、同步与阅读器细节缺陷（受 `<= 3,000` LOC 预算约束）**：折叠轨被搜索清空、行内空编辑静默删行、禁用席位/孤儿会话提示泄漏、表单草稿与切换加载竞态覆写、`AmbientDock` 跳转与已读记忆状态、`MarkdownSafe` 剥除代码块尖括号与同级/锚点链接、阅读器段落与重置、`legacy` 提问误导交互、专席开场卡锁定、`useEffect` 未盯状态签名、`Alt+Cmd+N`/品牌键盘焦点、多槽位 Toast 兜底、模型推理深度同步与 `openDeliverableInReader` 竞态。
- **用户得到**：101 项缺陷全部经统一抽象与系统性修补落地，对应互补反例与五级测试补齐；客户端保持在 `<= 3,000` LOC 预算内；全仓 `pnpm check`、打包/安装一致门与实机 CDP 回归全绿。
- **完成条件**：7 个垂直切片全部 `已完成`，`BUG-242`–`BUG-364` 全部经 `修复就绪` → `修复落地` → `已修` 归档至 `_backlog/_archive/fixed_bugs/`，完成阶段收口 Agent Note 体检并归档本卡。

## 方案与取舍

- **Slice 1 · 基础设施、测试跑器、Eval、门禁、探针与发布链（BUG-264/265/266/267/310/311/312/313/314/315/321）**：优先修复测量尺子与进程安全，确保后续切片的测试、门禁与 CDP 验证真实可信。
- **Slice 2 · 纯核核验、引用定位、算术复算、文档提取与交付合同（BUG-242/243/252/253/254/255/293/294/296/297/298/299/301/344/345/346/357/361）**：抽取共享变长 Markdown 围栏/行扫描器、统一定位符解析器与二进制扩展名护栏，收口核验可信度边界。
- **Slice 3 · 安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发与技能对齐（BUG-246/248/258/259/282/283/284/286/287/288/308/347/348/349/351/360）**：建立 `CabinetHostService` 共享文件锁与可持久/惰性回溯血缘、收紧三档隔离与密钥/PII/凭证围栏、修正快照分段配额并对齐模型可见技能/SOUL 路径边界。
- **Slice 4 · `RosterBridge` 派单、子代理生命周期、专事状态机、轮转与日程编排（BUG-245/268/269/270/271/272/273/274/275/277/278/279/280/281/285/295/300/359）**：建立按会话串行结算与 `cleanupDispatchTracking` 单一收口、`openMatter` 按标题 single-flight 锁与回滚、插件生命周期定时器/中断注册表及活跃优先驱逐策略。
- **Slice 5 · 例行任务、收件箱、HTTP 路由、名册校验与诊断命令（BUG-244/247/249/257/260(host)/276/289/290/291/292/303/317/318/350/352/353/354/355/362）**：统一 ISO `1..7` 日程同步与孤儿清理、收件箱共享过滤、路由 RMW 互斥与原位更新、完整输入校验与 HTTP 状态码收口。
- **Slice 6 · 浏览器客户端 UI、阅读器、交互状态同步与 `< 3,000` LOC 预算收敛（BUG-250/251/256/260(client)/261/262/263/302/304/305/306/307/309/316/319/320/356/358/363/364）**：通过共用草稿缓存、脏守卫、动态 i18n 与 Toast 队列辅助消除重复逻辑，确保修全 20 项同时总行数稳定在 `<= 3,000` LOC。
- **Slice 7 · 全量回归验证、CDP 实机旅程、卡片归档与阶段收口 Note 体检**：全量跑绿 `pnpm check`、打包/发版一致性检查、`pnpm eval` 回放、`pnpm cdp:journeys`、`pnpm walk:dirty`，归档 101 张缺陷卡并完成 Note 全量体检。

## 验收标准

1. `BUG-242`–`BUG-321` 与 `BUG-344`–`BUG-364` 共 101 张卡全部补全 `## 修好定义` 并完成修复与回归测试，流转归档至 `_backlog/_archive/fixed_bugs/`。
2. `pnpm check`（`typecheck` + `build` + `test` + `verify` 全 17 项门禁，含 Gate 5 `vendor/dsh` 只读洁净与 Gate 7b 客户端 `<= 3,000` LOC）全绿。
3. 增补跨脚本/包/浏览器的外层验证：`tsc -p tsconfig.scripts.json --noEmit`、`pnpm probe:gates`、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys` 与 `pnpm walk:dirty`（阻塞项如有环境约束如实记录）。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · 基础设施、测试跑器、Eval、门禁、探针与发布链 | `BUG-264/265/266/267/310/311/312/313/314/315/321` | `pnpm typecheck && pnpm build && pnpm test:checks` (11/11, 75/75) + `verify:fast` (16/16) | 已完成 |
| Slice 2 · 纯核核验、引用定位、算术复算、文档提取与交付合同 | `BUG-242/243/252/253/254/255/293/294/296/297/298/299/301/344/345/346/357/361` | `pnpm test:spec` (81/81 across 9 suites) + `pnpm build` + `verify:fast` | 已完成 |
| Slice 3 · 安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发与技能对齐 | `BUG-246/248/258/259/282/283/284/286/287/288/308/347/348/349/351/360` | `pnpm typecheck && pnpm build && pnpm test:spec` (42/42, 280/280) + `pnpm eval -- --mode replay --metamorphic` + `verify:fast` | 已完成 |
| Slice 4 · `RosterBridge` 派单、子代理生命周期、专事状态机、轮转与日程编排 | `BUG-245/268/269/270/271/272/273/274/275/277/278/279/280/281/285/295/300/359` | `pnpm typecheck && pnpm test:spec` (6/6, 39/39) + `verify:fast` (16/16) | 已完成 |
| Slice 5 · 例行任务、收件箱、HTTP 路由、名册校验与诊断命令 | `BUG-244/247/249/257/260(host)/276/289/290/291/292/303/317/318/350/352/353/354/355/362` | `pnpm typecheck && pnpm build && pnpm test:spec -- roster-and-rotation brain-and-verify cabinet-routes bug-157-inbox-watcher observability` (5/5, 48/48) + `verify:fast` (16/16) | 已完成 |
| Slice 6 · 浏览器客户端 UI、阅读器、交互状态同步与 `< 3,000` LOC 收敛 | `BUG-250/251/256/260(client)/261/262/263/302/304/305/306/307/309/316/319/320/356/358/363/364` | `pnpm typecheck && pnpm build && pnpm test:spec` (6/6 client suites, 64/64) + `pnpm verify` (17/17 checks, `2955/3000` LOC) | 已完成 |
| Slice 7 · 全量回归验证、CDP 实机旅程、卡片归档与阶段收口 Note 体检 | 全量验证、`_backlog/` 归档、`notes/` 体检 | `pnpm check` (367/367, 17/17 门禁, Gate 7b `2955/3000` LOC) + `probe:gates` (7/7) + `pack-parity` (42 files) + `release-smoke` + `bootstrap-guards-smoke` + `eval --mode replay --metamorphic` (25/25 `pass^3=1.000`) + `cdp:journeys` (5/5) + `walk:dirty` + 101 缺陷卡归档 | 已完成 |

## 阶段收口 Agent Note 体检报告

- **现存总量盘点**（`git ls-files notes/`）：`implemented/` 共 15 篇（`architecture` 2 · `feature` 5 · `process` 5 · `testing` 3）、`rejected/` 共 1 篇（`2026-11-27-v1-pivot.md`）、`archived/` 共 1 篇（`2026-11-29-v3-quick-chat-and-first-mile-ux.md`）、`proposed/` 0 篇。
- **体检动作结果**：新建 0 篇 · 删除 0 篇 · 冻结 0 篇（已有 `archived/` 保持冻结）· 保留 15 篇 `implemented/` + 1 篇 `rejected/`；全仓已记录架构/流程决策均与 V2 现态及 Gate 16 对齐，本轮 101 项系统性缺陷修复按 `note-intake-owner-first` 原则计 `去向：none`。

## 关闭条件

- [x] 7 个切片状态均为 `已完成`；
- [x] `BUG-242`–`BUG-321`、`BUG-344`–`BUG-364` 全部验证归档至 `_backlog/_archive/fixed_bugs/`；
- [x] `pnpm check` 及适用外层验证全部通过；
- [x] 完成 `审查：agent — …`、阶段收口 Note 体检记录并归档至 `_backlog/_archive/settled_issues/`。
