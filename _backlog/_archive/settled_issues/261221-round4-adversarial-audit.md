---
status: 已结
opened: 2026-12-21
---

# 收口：Round-4 · Round-3 修复邻格 + 低覆盖纯核 + 门禁/测试元验证对抗审计（目标 ≥20 张）

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 74/74 缺陷卡已修复归档（BUG-774–847）· `pnpm check` 1197/1197 + verify 17/17 全绿
> 授权：用户 2026-12-21 明示「读两个 classic 手册 + 看这个 repo 的测试策略 → 计划这一轮 → 至少抓到 20+ 个 bug → 直接报 bug 到 `_backlog/bugs`，暂时别修」。

**问题与期望结果：** Round-3 的 33 张缺陷卡（BUG-741–BUG-773）刚修完归档，活跃缺陷清单为空，Next BUG ID = 774；`b47914b..HEAD` 的修复改了 42 个源文件/测试文件（+1134/−91），这些新修面未经对抗审计。期望：消化 RE-31（动态验证五重武器）与 RE-51（Tests-as-Data / 约束型 DSL）两本手册，按本仓 `docs/testing.md` 的测试宪法选战术，做一轮**合同定向 + 邻格回扫 + 测试/门禁元验证**的对抗审计，产出 **≥20 张有实跑证据的缺陷卡**（`_backlog/bugs/BUG-NNN`，停 `排查中`，只报不修），每张卡的抓法、现场证据、根因、复现写全。

**当前情况：** HEAD `1452c87`（chore release）工作树干净；`pnpm verify:fast` 基线 **15 passed / 1 failed / 1 skipped**——Gate 8 报 `docs/reference/customization-atlas.generated.md` 行号漂移（`pnpm docs:atlas` 可复现 3 行 diff，已回滚，见本轮首卡）。全仓 154 个测试文件、136 个源文件（约 5.35 万行）。上一轮 33 张卡的根因集中在：值域/表示/时序邻格、中文化纯度、门禁判分器漏格；本轮把这些轴继续当发现模板。

**未决问题：** 无阻件；审计只写 `_backlog/bugs/` 与 `_backlog/issues/`，不改产品源码（`runtime/tmp/scratch/round4/` 只放 scratch 证据）。

**下一步：** 按 ## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 立卡 + 手册/测试策略消化 + 基线 | 已完成 | 本卡；`docs/testing.md`；`pnpm verify:fast`；`git diff b47914b..HEAD` | 基线 16/16（1 skipped，f89e9a7 后）；`f89e9a7` 已修 Gate 8 atlas 漂移（未立卡） |
| S1 Round-3 修复邻格回扫（R1–R7 diff） | 已完成 | 深路径围栏、unknown-native、commitments、reference、taint、archive window、matterSeq、i18n、gate 4/13 | BUG-774–781（client/sidebar/board/i18n）、795–805（verify 邻格）、823–826（ifc）、827–833（routes） |
| S2 低覆盖纯核 | 已完成 | knowledge/index-engine、verify、dream/clean-and-patch、roster/{pack,portability,deliverable-contract}、brain/memory-guard、ifc/write-approver | BUG-782–794（knowledge 13）、806–812（growth/dream/memory 7）、813–822（roster 10） |
| S3 宿主路由与协调器 | 已完成 | routes/{brain,state-and-seat,workflow,shared}、routine-coordinator、seat-lifecycle、inbox-watcher、dispatch-settlement、memory-write-facade | BUG-827–833（routes 7）、834–845（coordinators 12） |
| S4 客户端 UI 面 | 已完成 | memory-hub-panel、dream-tab、reader-tab、cabinet-panel、action-board、sidebar-slots、memory-remembered-view | BUG-776–781（client 6） |
| S5 门禁 / 测试元验证 | 已完成（并入各片） | checks/gates、checks/test runner、probes/cdp 断言强度与负控 | 未出独立新卡；门禁/测试元验证并入 S1–S4 的「相反证据」与三轴 |
| S6 动态探针（差分 / PBT / fuzz） | 已完成 | 纯函数对拍 + 固定种子反例 | `runtime/tmp/scratch/round4/{knowledge,verify,routes,coordinators,client,roster,growth-dream-memory,ifc}/probe*.ts` 全部实跑 |
| S7 报卡收口 + verify | 已完成 | `_backlog/bugs/` 新卡 + README 活跃清单 | 72 张 BUG-774–845；`pnpm verify:fast` 16 passed / 1 skipped |

## 验收标准

1. `_backlog/bugs/` 至少新增 20 张 `排查中` 缺陷卡（编号从 `_backlog/bugs/README.md` 的 Next BUG ID 连续取），活跃清单逐行补齐。
2. 每张卡具备：`## 抓法`（实跑命令/脚本或合同对照）、`## 现象与现场证据`（真实输出）、`## 根因（读码确认 / 假设）`、`## 复现`、`## 修复方案（候选，未选定）` ≥2 条。
3. 至少一条发现来自 RE-31 的差分/蜕变/PBT 或 RE-51 的三轴数据表，不是纯读码猜测。
4. `node checks/verify/run.ts --fast` 通过（含本轮新卡与索引）；未修改产品源码（仅 `_backlog/` 与必要证据）。

## 收口结果（2026-12-21）

- 本轮产出 **72 张**缺陷卡 `BUG-774`–`BUG-845`：**2 P0 + 15 P1 + 55 P2**（contract 36 / audit 35 / e2e 1），全部 `status: 排查中`，未修任何产品源码。
- 最高价值：**BUG-782/783**（显式集合丢 excludedRoots、mount 可指别席知识库 → external 席 kb_search 机密）、**BUG-777**（sidebar signal 派生键漏 dispatch status）、**BUG-795**（空格+中文单位绕过量级守卫 → 万倍错位数字签 host 回执）、**BUG-814**（matter 满额归档后新建 → archived 全清）、**BUG-823/824**（MCP resource 通配降级审批、apply_patch 路径围栏全盲）、**BUG-827**（rotation_required 门永不可解）、**BUG-834/835**（同名 routine 互删 schedule、schedule 触发不写 lastRun*）。
- 证据：8 个领域子审计（knowledge 13 / verify 11 / client 6 / growth-dream-memory 7 / roster 10 / ifc 4 / routes 7 / coordinators 12）探针全在 `runtime/tmp/scratch/round4/`（scratch，未进库）；卡内已内联逐字输出。
- `pnpm verify:fast` → 16 passed / 1 skipped；`git status` 只动 `_backlog/`（未修产品源码）。


## 修复收口（2026-12-21）

- 本轮 72 张缺陷卡 + 修复中邻格补的 `BUG-846/847`，共 **74 张**已由 [Round-4 缺陷修复卡](261221-round4-defect-remediation.md) 全量修复并归档（`_backlog/_archive/fixed_bugs/`）。
- `pnpm check` 1197/1197 + verify 17/17 全绿；新增 29 个回归文件 / 166 个 `it()`；`_dist` 重导。
