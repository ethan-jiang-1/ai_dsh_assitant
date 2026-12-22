---
status: 已结
opened: 2026-12-22
---

# 收口：Round-5 · 动态探针（差分/性质/变异）+ 最近修复面 + 长尾交互对抗审计（目标 ≥20 张）

> 立卡：2026-12-22 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 35 张缺陷卡（BUG-848–882）全部修复归档 · `pnpm check` 1358/1358 + verify 17/17 全绿
> 授权：用户 2026-12-22 明示「读两个 classic 手册 + 看这个 repo 的测试策略 → 计划这一轮 → 至少抓到 20+ 个 bug → 直接报 bug 到 `_backlog/bugs`，暂时别修」。

**问题与期望结果：** Round-4 的 74 张缺陷（BUG-774–BUG-847）已修完归档，活跃缺陷清单为空，Next BUG ID = 848；`cca02a1..HEAD` 的 Round-4 修复与后续质量前移重构改了 248 个文件（+12423/−2266），其中 `ba2c395` 的 verify 解析/穷尽签名/事项注意力 SSOT、`fd4ee0c` 的 headless 守卫与 `9cf784f` 的发布守卫都是刚落地、未被对抗审计过的新面。期望：消化 RE-31（动态验证五重武器：变异/差分蜕变/PBT/Fuzz/特征）与 RE-51（Tests-as-Data、约束 DSL、双投影、三域保护、Runner 元验证），按本仓 `docs/testing.md` 的测试宪法选战术，做一轮**动态探针为主、最近修复面回扫 + 长尾交互**的对抗审计，产出 **≥20 张有实跑证据的缺陷卡**（`_backlog/bugs/BUG-NNN`，停 `排查中`，只报不修）。

**当前情况：** HEAD `ee91433`，工作树干净；`pnpm verify:fast` 基线 16 passed / 1 skipped。全仓 145 个源文件（约 5.5 万行）、约 154 个测试文件。Round-4 已覆盖：修复邻格、knowledge/verify/growth/roster/ifc 纯核、host 路由与协调器、client 6 张、门禁/测试元验证。本轮不重复已修根因，主攻四条新轴：① `cca02a1..HEAD` 新改面的回归与邻格；② **差分/蜕变**——同一语义的并行实现、表示变体（路径/大小写/全半角/编码/时区）必须同判；③ **性质/模糊**——round-trip、幂等、单调、任意值不崩；④ **变异元验证**——给门禁/判分器造变异看测试会不会红（Runner 自检），以及 host/client 双投影与状态机时序（失败/取消/重试/重启/并发）。

**未决问题：** 无阻件；审计只写 `_backlog/bugs/` 与 `_backlog/issues/`，不改产品源码（`runtime/tmp/scratch/round5/` 只放 scratch 证据）。

**下一步：** 按 ## 切片台账

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 立卡 + 手册/测试策略消化 + 基线 | 已完成 | 本卡；`docs/testing.md`；`pnpm verify:fast` | 基线 16 passed / 1 skipped；RE-31/RE-51 两册读完，Round-4 审计卡与修复提交面已读 |
| S1 最近变更面回扫（`cca02a1..HEAD`） | 已完成 | verification-trust/reader/citations、capabilities/routines、routine-coordinator、knowledge catalog/index/ingest、client api/sidebar/board、headless-guard、npm-pack-guard | BUG-848–851、858–861、873–876、882 |
| S2 差分/蜕变（并行实现、表示变体） | 已完成 | 同语义多实现、路径/大小写/编码/时区、UI↔落盘投影 | BUG-848、851、853、854、856、858–861、874–876 |
| S3 性质/模糊（解析器、持久化、边界） | 已完成 | JSON/YAML store 往返、损坏输入、上限、随机输入不崩 | BUG-852、855、857、864、869、877、880、881 |
| S4 变异元验证（门禁/判分器/测试自检） | 已完成 | 给 gate/validator 造变异，确认负测真红；判据是否同义反复 | BUG-862–866（node floor range、--fast gate07、文件级 oxlint 抑制、lib 孤儿、/models 绊线） |
| S5 时序/并发/重启与长尾交互 | 已完成 | 取消/重试/重启、锁、轮转、跨面板状态、快捷键/可访问性/本地化 | BUG-850、854、858、859、867、868、870–872、878、879、882 |
| S6 报卡 + 索引 + verify | 已完成 | `_backlog/bugs/` 新卡 + README 活跃清单 | 35 张 BUG-848–882；`verify:fast` 16 passed / 1 skipped |

## 验收标准

1. `_backlog/bugs/` 至少新增 20 张 `排查中` 缺陷卡（编号从 `_backlog/bugs/README.md` 的 Next BUG ID 连续取），活跃清单逐行补齐。
2. 每张卡具备：`## 抓法`（实跑命令/脚本或合同对照）、`## 现象与现场证据`（真实输出）、`## 根因（读码确认 / 假设）`、`## 复现`、`## 修复方案（候选，未选定）` ≥2 条。
3. 至少一条发现来自 RE-31 的差分/蜕变/PBT/Fuzz 或 RE-51 的双投影/三域保护/数据契约，不是纯读码猜测。
4. `node checks/verify/run.ts --fast` 通过（含本轮新卡与索引）；未修改产品源码（仅 `_backlog/` 与必要证据）。

## 收口结果（2026-12-22）

- 本轮产出 **35 张**缺陷卡 `BUG-848`–`BUG-882`：**0 P0 + 4 P1 + 31 P2**（audit 21 / contract 3 / gate 5 / toolchain 6），全部 `status: 排查中`，未改任何产品源码。
- 8 个领域子审计（verify 4 / knowledge 6 / roster 4 / gates 5 / toolchain 6 / client 4 / leftovers 5 / host 1），探针与逐字输出全在 `runtime/tmp/scratch/round5/`（scratch，未进库）；每张卡内联实跑输出与 `file:line` 根因。
- 最高价值：**BUG-852**（index.yaml `collections` 形状非法时静默回落 internal/curated → external 席读到机密）、**BUG-853**（反斜杠集合路径使 untrustedFiles 丢失 → untrusted 变 curated）、**BUG-854**（ingest slug 只哈希末两级目录 → 异源同名互覆）、**BUG-868**（export-seat 复用 outDir 泄漏别席私有 skill）、**BUG-858/859**（cron/小数秒规范化不匹配 → 每次 sync 删建日程）、**BUG-862**（Node engines range 判绿）。
- 证据：`node --import tsx/esm checks/verify/run.ts --fast` → 16 passed / 1 skipped；`git status` 只动 `_backlog/`（新卡 + 索引 + 本卡），无产品源码改动。

## 收口结论（2026-12-23）

- 审计产出 35 张有实跑证据的缺陷卡（`BUG-848`–`BUG-882`，0 P0 + 4 P1 + 31 P2），由 [`261222-round5-defect-remediation.md`](../settled_issues/261222-round5-defect-remediation.md) 全量修复并归档。
- 证据：35/35 `已修` 归档；`pnpm check` 1358/1358 + verify 17/17；`vendor/dsh` 零改动。审查：agent — 全量 check 绿；去向：none。
