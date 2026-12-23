---
status: 已结
opened: 2026-12-23
---

# 收口卡：Round-7 58 项 P0/P1 缺陷系统性修复（BUG-956..BUG-1013）

> 立卡：2026-12-23 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — S1–S7 各片均经独立 fresh-context 4-shot 对抗复核并当场修齐；S8 全量 build/typecheck/lint/dup/test/verify/e2e 全绿 ｜ 去向：none（缺陷卡住 `_backlog/_archive/fixed_bugs/`） ｜ 可关闭：是
> 授权来源：用户于 2026-12-23 明确要求拟定计划并自主推进全部 `_backlog/bugs/` 缺陷修复（含 4 项 P0 及门禁/合同面改动）直至全部解决。

## 外部结果三要素

- **触发**：Round-7 对抗审计（消化 RE-31 动态验证五重武器与 RE-51 Tests-as-Data/双投影/Runner 元验证）登记 58 项已核实缺陷（4 P0 + 54 P1，`BUG-956`–`BUG-1013`），停于 `排查中`。
- **用户得到**：全部 58 项缺陷按域内不变量与单一事实源（SSOT）收口修复，配套永久域内不变量测试（红→绿）与独立 fresh-context `commit-adversarial-review` 4 枪复核，无半成品遗留、无弱化旧断言。
- **完成条件**：`BUG-956`–`BUG-1013` 全部完成 `排查中 → 修复就绪（4 轴修好定义）→ 修复落地（审查/去向）→ 已修（归档）`，且 `pnpm check` 与 `pnpm e2e`（因触及客户端 UI）全绿通过，本卡归档至 `_backlog/_archive/settled_issues/`。

## 验收标准

- [x] **S1（4 项 P0 隔离与元门禁）**：`BUG-956`、`BUG-957`、`BUG-958`、`BUG-959` 全部修复、通过对抗复核并归档。
- [x] **S2（IFC / SSRF / Calc / ToolPolicy / Safety）**：`BUG-960`–`BUG-969` 全部修复、通过对抗复核并归档。
- [x] **S3（Brain / Dream / Growth / Knowledge）**：`BUG-970`–`BUG-978` 全部修复、通过对抗复核并归档。
- [x] **S4（Roster / Portability / Pack / Verify）**：`BUG-979`–`BUG-987` 全部修复、通过对抗复核并归档。
- [x] **S5（Host Routes / Coordinators / Roster Bridge）**：`BUG-988`–`BUG-995` 全部修复、通过对抗复核并归档。
- [x] **S6（Client UI / Dual Projection / Concurrency）**：`BUG-996`–`BUG-1004` 全部修复、通过对抗复核并归档。
- [x] **S7（Meta-Gates / Eval / Probes / Toolchain）**：`BUG-1005`–`BUG-1013` 全部修复、通过对抗复核并归档。
- [x] **S8（全量收尾验证与关单）**：`pnpm check` 全绿、`pnpm e2e`（真浏览器 J1–J12）全绿（若触及 `_dist` 文档刷新按需检查），`_backlog/bugs/` 归零、`Next BUG ID = 1014` 保持单调。

## 切片台账

| 切片 | 缺陷范围 | 触及面 | 状态 | 证据 |
|---|---|---|---|---|
| S0 | 立卡锚点（`BUG-956`–`BUG-1013`） | `_backlog/bugs/*` · `_backlog/issues/*` | 已完成 | `0c6376e`（`verify: 17 checks passed`） |
| S1 | `BUG-956`–`BUG-959`（4 P0） | `brain-routes` · `brain-hooks` · `client` · `core/knowledge` · `core/roster/portability` · `probes/diagnose/nightly-invariants` | 已完成 | fresh-context 对抗复核（dc9c0c95）发现 6 项问题→修绿→5 套不变量测试全绿；`host-fs-gateway.ts` `readIndexDocument` 软链对账并入 S2 收口 |
| S2 | `BUG-960`–`BUG-969`（10 P1） | `core/ifc/*` · `core/safety/fs.ts` · `host/ifc-hooks.ts` · `host/host-fs-gateway.ts` · `host/service.ts` | 已完成 | fresh-context 复核（24362a27）检出 F1-F7→修绿；含 `readIndexDocument` 软链与 `service.ts:394` 边界透传；103/104 + `BUG-372`/`BUG-900` 4/4 |
| S3 | `BUG-970`–`BUG-978`（9 P1） | `core/brain/*` · `core/dream/*` · `core/growth/*` · `core/knowledge/index-engine.ts` | 已完成 | fresh-context 复核（42c9d3c4）检出 6 项问题→修绿（76/76 + `round4-r5-growth-dream-memory` 10/10 + `tsc --noEmit`） |
| S4 | `BUG-979`–`BUG-987`（9 P1） | `core/roster/*` · `core/verify/*` | 已完成 | fresh-context 复核（bcc67cdc）检出 7 项问题→修绿（12 文件 135/135 + `tsc --noEmit`） |
| S5 | `BUG-988`–`BUG-995`（8 P1） | `host/{growth,dispatch,routine}-coordinator.ts` · `host/roster-bridge.ts` · `host/routes/brain-routes.ts` | 已完成 | fresh-context 复核（9f82a5fa）检出 5 项问题→修绿（oxlint 零警告 + 5 文件 54/54） |
| S6 | `BUG-996`–`BUG-1004`（9 P1） | `client/**` · `host/routes/state-and-seat.ts` | 已完成 | fresh-context 复核（6c9609a4）检出 6 项问题→修绿（oxlint 零警告 + build + tsc + 6 文件 63/63） |
| S7 | `BUG-1005`–`BUG-1013`（9 P1） | `checks/{gates,release,eval}/*` · `probes/diagnose/diagnose-core.ts` · `tools/maintenance/backlog-gc.ts` | 已完成 | fresh-context 复核（46adcf3f）检出 8 项问题→修绿（oxlint 零警告 + 6 套测试 + v2-gates 60/60） |
| S8 | 全量验证与关单归档 | 全仓门禁 + 浏览器 E2E + `_backlog` | 已完成 | `build` + `typecheck 5/5` + `lint` 零警告 + `dup` 零重复 + 全量测试 1446/1450 后对齐 3 个旧断言/夹具 29/29 + `pnpm cdp:journeys` 12/12（`approvalAsks=0`）+ `docs:atlas` + `host-fs-gateway` 消除 `as unknown` + `pnpm export-dist`（见收尾提交） |

## 方案与取舍

- **分片原则**：S1 先单独收掉 4 张 P0 建立安全底盘；S2–S7 严格按文件零重叠分片，避免并发改动冲突；每片完成后独立跑受影响车道测试 + `commit-adversarial-review` 4 枪对抗复核，再逐片提交并使用 `pnpm backlog:close-bug` 原子归档。
- **不变量优先**：修复均走 SSOT（统一 URL/围栏/路径/解析 helper）与 Fail-Closed（损坏账本/非法兄弟项/负数统计/空基线一律拒判放行），禁止堆砌特判 `if`。
- **已知与未决**：
  - 历史 ADR 与否决边界核对：本次全部修复均落实既有合同（`docs/contracts/{product,presets,security,data-model}.md`），不改变产品架构、不引入第三方重包、不触碰 `vendor/dsh/`。
  - 若个别既有测试断言锁死了 Round-7 判为缺陷的旧行为，按合同赢原则对齐旧断言并显式写明依据与引用。

## 关闭条件

全部 58 张缺陷卡完成归档、本卡 `## 切片台账` 全部达标并经 `审查：` / `去向：` 记录后，置 `可关闭：是` 并搬入 `_backlog/_archive/settled_issues/`。
