---
status: 已结
opened: 2026-12-21
---

# 收口：Round-3 · 全界面中文化新面 + Round-2 邻格对抗审计（目标 ≥20 张 P0/P1）

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 33 张缺陷卡全部修复归档（BUG-741–773）· `pnpm check` 1031/1031 + verify 17/17 全绿
> 授权：用户 2026-12-21 明示「消化两个 classic 手册 + 看 git 变化 → 计划新一轮 → 抓到至少 20+ 个 P0、P1 的 bug → 直接报 bug，暂时别修」。

**问题与期望结果：** `c90f68b` 刚落全界面中文化（`i18n-labels.ts`、`fmtErr` 结构化 `errorCode`、locale preflight、`zh-CN` 纯度单测）与归档 Bento 精修；Round-2 的 27 张缺陷卡已清零。期望：用 RE-31（动态验证五重武器）与 RE-51（Tests-as-Data / 约束型 DSL）的战术再做一轮合同定向对抗审计，产出 **≥20 张 P0/P1 缺陷卡**（`_backlog/bugs/BUG-NNN`，停 `排查中`，只报不修），每张卡的抓法、现场证据、根因、复现写全。

**当前情况：** Round-2 修复收口在 `0b91188`；`c90f68b` 改 57 文件 +1202/−268（`i18n-labels.ts` 267 行新文件、`i18n.ts` 的 `fmtErr` 结构化错误码字典、5 份宿主路由补 `errorCode`、`preflight-core.ts` 新增 `inspectLocaleSettings`、`start.sh` 报语言行、`action-board.tsx` 归档 Bento 改版）；`f566459` 的 sidebar bento 视觉精修（280 行 action-board 改动）在 Round-2 审计后才落地，未经过对抗审计。活跃缺陷清单为空，Next BUG ID = 741。`pnpm verify:fast` 16 passed / 1 skipped；`chinese-locale-purity.spec.ts` 4/4 绿。

**未决问题：** 无阻件；审计只写 `_backlog/bugs/` 与卡内证据，不改产品源码。

**下一步：** 按 ## 切片台账 顺序推进；每片独立报卡；收口时跑 `node checks/verify/run.ts --fast`。

## 已知与未决

- ADR 三步找法：已读 `docs/contracts/{product,security,data-model,presets}.md`、`docs/testing.md`、`docs/policy.md`、`_backlog/triggers.md` 与 `notes/implemented|rejected` 相关 owner；红线：`vendor/dsh` 只读、`ui-sidebar` 永不禁用、安全合同不得放松、只报不修。
- 两个 classic 手册：`20-deliverables-classics-dynamic/re-31-dynamic-verification-weapons/` 与 `20-deliverables-classics-craft/re-51-tests-as-data-and-constrained-dsls/`（Round-2 已 digest，本轮沿用其战术投影并补读「三轴 + 相反证据」与动态五武器的具体落点）。
- Round-2 审计卡 S6「Round-1 已修根因的邻格回扫」**部分完成**：安全围栏 / 工具策略 / verify / 门禁判分器未出独立 P0/P1，本轮把它当独立切片。
- Round-2 复盘教训（值域 / 表示 / 时序 / 相反证据四轴）仍作本轮发现模板。

## 本轮战术（RE-31 × RE-51 的投影）

1. **合同定向探索（最高产）**：先读合同/源码，再写临时 tsx PoC 直接调用纯核 / 路由 / 投影；只认实跑输出。
2. **差分 / 蜕变（RE-31 Ch.02）**：同一语义的两条路径对拍（`fmtErr` 的 errorCode 字典 ↔ 宿主实际发射的 errorCode、`i18n-labels` zh 分支 ↔ 真实 state 值、服务端 state ↔ 客户端投影、中文化前后行为）。
3. **PBT（RE-31 Ch.03）**：对纯函数（`fmtErr` / `localize*` / `inspectLocaleSettings` / `role-projection` / `isMatterWithinContinuationWindow` / 路径围栏）用固定种子生成相邻输入，断言不变量；只留可复现反例。
4. **Fuzzing（RE-31 Ch.04）**：畸形 state / 未知枚举 / Unicode（CJK 扩展区、全角、大小写）/ 长标题 / 空数组 / `undefined` / `null`。
5. **特征快照 / 三臂证明（RE-31 Ch.05）**：新面「声称的 UI 行为」↔ 实际 DOM/状态；新测试是否真的见过红（负控）。
6. **Tests-as-Data 三轴表（RE-51 Ch.02/03）**：每条发现追问值域 / 表示 / 时序 / 相反证据；同一发现只按根因合并一张卡。
7. **Runner 元验证（RE-51 Ch.05）**：检查新测试/新门禁本身能否杀死结构变异（如 `zh-CN` 纯度断言漏掉哪些视图、`inspectLocaleSettings` 是否只测了理想快照）。
8. **分诊纪律（RE-31 Ch.06）**：只报有实跑证据的卡；猜测降级为「假设」且不单独成卡；P0/P1 才进本批目标，P2 另计。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 立卡 + 读手册 + 读 git diff + 基线 | 已完成 | 本卡；`git show c90f68b`；`git show f566459`；`pnpm verify:fast` 16 passed / 1 skipped；`chinese-locale-purity.spec.ts` 4/4 | 见「当前情况」 |
| S1 中文化 / errorCode / fmtErr / locale preflight 新面 | 已完成 | `i18n.ts`、`i18n-labels.ts`、5 份宿主路由 `errorCode`、`preflight-core.ts`、`start.sh` | BUG-749、753–764、772、773；`runtime/tmp/scratch/round3/i18n/errorcode-gap.mjs`、`loc-audit/probe.spec.ts` |
| S2 归档 Bento / action-board 新面（f566459 + c90f68b） | 已完成 | `action-board.tsx`、`board.module.css`、`role-projection.ts` | BUG-767、773（Bento 新面未出独立 P0/P1，hover/搜索/折叠经 30 项既有 board suite + `walk:dirty` 绿） |
| S3 Round-2 已修根因邻格回扫 | 已完成 | 归档窗口 updatedAt、CJK fallback、session_recall 包裹、角色投影、批量撤销、toast 队列 | BUG-741、750–752、765–769；`neighbor-audit/probe1–7` |
| S4 Round-1 遗留 S6：安全围栏 / 工具策略 / verify / 门禁判分器 | 已完成 | `checkHardGuardSync`、`tool-policy-hooks`、`verify-tool`、`checks/gates` | BUG-742–748、770、771；`security-audit/probe.ts`、`corrupt-index-probe.ts`、`gate4-probe.ts` |
| S5 动态探针（PBT / 差分 / fuzz） | 已完成 | `fmtErr` 字典、`inspectLocaleSettings`、`role-projection`、matters 窗口 | 静态对账脚本 + 三个子审计探针；逐条实测反例已内联进卡 |
| S6 报卡收口 + verify | 已完成 | `_backlog/bugs/` 新卡 + README 活跃清单 | 33 张卡 BUG-741–773（1 P0 + 21 P1 + 11 P2）；`node checks/verify/run.ts --fast` 16 passed / 1 skipped |

## 验收标准

1. `_backlog/bugs/` 至少新增 20 张 `severity: P0|P1` 的 `排查中` 缺陷卡（编号从 `_backlog/bugs/README.md` 的 Next BUG ID 连续取），活跃清单逐行补齐。
2. 每张卡具备：`## 抓法`（实跑命令/脚本或合同对照）、`## 现象与现场证据`（真实输出）、`## 根因（读码确认 / 假设）`、`## 复现`、`## 修复方案（候选，未选定）` ≥2 条。
3. 至少一条发现来自 RE-31 的差分/蜕变/PBT 或 RE-51 的三轴数据表，不是纯读码猜测。
4. `node checks/verify/run.ts --fast` 通过；未修改产品源码（仅 `_backlog/` 与必要证据）。


## 收口结果（2026-12-21）

- 本轮产出 **33 张**缺陷卡 `BUG-741`–`BUG-773`：**1 P0 + 21 P1 + 11 P2**；全部 `status: 排查中`，未修任何产品源码。
- 最高价值：**BUG-741**（seat.yaml 覆盖层丢 retiredSessionIds → 重启后旧章回落 primary-topic，BUG-714/726 回归）、**BUG-742**（损坏 index.yaml 被 ingest 降级）、**BUG-743/744**（MCP 值围栏深度截断）、**BUG-749**（中文化删掉审批卡 tool+hash）、**BUG-750/751/752**（归档窗口/matterSeq/并发 close）。
- 探针：`runtime/tmp/scratch/round3/{i18n,neighbor-audit,security-audit,loc-audit}/`（scratch，未进库）；临时 `tests/client/zz-round3-probe*.spec.ts` 已删（不留在树内）。
- `node checks/verify/run.ts --fast` → 16 passed / 1 skipped（Gate 7 fast skip）；`git status` 只动 `_backlog/`。
