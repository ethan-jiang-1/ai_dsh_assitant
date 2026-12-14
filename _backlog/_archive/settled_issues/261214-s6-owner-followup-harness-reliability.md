---
status: 已结
opened: 2026-12-14
---

# 收口卡：S6 后置 Harness 可靠性补强（J6 探针竞态 / MCP 诊断 / 写所有权释放）

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — 语义自审 + `pnpm check` 827/827 + `pnpm verify` 17/17 + 3 轮 `pnpm e2e` 12/12 ｜ 可关闭：是

**问题与期望结果：** S0–S6 收口后，维护者要求以 repo owner 视角复盘“计划外可选项/残余风险”，并推进值得做的部分。本卡只处理已具备清晰根因、低风险且可独立验收的三项：① CDP J6 委派菜单探针的“过早二次点击把刚打开的菜单关掉”竞态；② 外部 `mcp__*` HTTP-200 软失败在 diagnose 侧只有 trace 没有独立 smell；③ `SubagentWriteOwnership` 只在 agent dispose 时释放，长生命周期的复用专席可能在 dispatch 结束后仍长期占有路径。目标是在不放宽断言、不改 `vendor/dsh`、不牺牲 `BUG-095/096` 的前提下让这三项闭环。
**当前情况：** S1–S3 已落地：J6 探针改为等待菜单状态（`9528291`）、MCP 软失败增加 `mcp-silent-failure` diagnose smell（`c374b13`）、dispatch 终结清理释放子代理写所有权（`de0ab7e` + `_dist` `8f71811`）。既有 Owner Note 已就地补强；J9 复发已由 [BUG-665](../fixed_bugs/BUG-665-e2e-j9-citation-source-recurrence.md) 修复并归档。
**未决问题：** 本卡无未决；J9 的根因取证与修复已由 BUG-665 闭环。
**下一步：** 无（本卡与 BUG-665 均已归档）。

## 外部结果三要素

- **触发条件**：`pnpm e2e`/`pnpm check:ui` 在 J6 委派菜单打开窗口内偶发超时；diagnose 复盘外部 MCP HTTP-200 软失败时只看得到 trace；多专席复用场景下，已结束 dispatch 的子代理仍长期持有共享 `deskDir` 路径所有权。
- **用户得到什么**：J6 探针不再自造“菜单打不开”的假故障；MCP 软失败在诊断报告的 smells 列表里有可检索项；子代理 dispatch 终结后路径所有权及时释放，同时在并发活跃期仍严格保持写互斥与 `BUG-095/096` 单子席多文件放行语义。
- **完成条件**：S1–S3 每项有先红/转绿证据，`pnpm check`、`pnpm verify` 与适用的 `pnpm e2e`/`pnpm check:ui` 实跑通过；改动 `packages/` 后完成 `pnpm export-dist` 溯源提交；既有 Owner Note 就地更新；本卡归档。

## 验收标准

1. `probes/cdp/webui-frozen-journeys.ts` 的 J6 不再在 150ms 后二次点击仍可能尚未完成渲染的菜单锚点（该二次点击会关闭已打开菜单）；改为显式等待菜单状态，不新增固定 `delay`/无条件重试来刷绿。至少用连续多轮真实 `pnpm e2e`（含 J6/J9）验证。
2. `probes/diagnose/diagnose-smells.ts` 对 `plugin:cabinet/ifc-gate` 且 `kind === 'mcp-silent-failure'` 的 trace 产出独立 `mcp-silent-failure` smell；新增纯/宿主负控测试覆盖正例与 clean 负例。
3. `SubagentWriteOwnership` 在 dispatch 进入终结态（完成/错误/中断/被 dismiss）并完成 tracking cleanup 时释放对应子代理路径所有权，同时 agent dispose 释放保留；新增测试证明“结算后、dispose 前”即可释放，且原有并发互斥/BUG-095/096 用例保持通过。
4. 既有 [Owner Note](../../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) 就地记录三项补强，不另建重复 Note；`pnpm verify` 17/17、`pnpm check` 全绿、适用的 CDP 复跑全绿；本卡归档与 `_dist/安装手册.md` 溯源闭合。

## 切片台账

| 切片 | 状态 | 交付面 | 验证证据（先红 → 转绿 → 地板） |
|---|---|---|---|
| **S1：J6 委派菜单探针竞态** | 已完成 | `probes/cdp/webui-frozen-journeys.ts`（`9528291`） | 先红：S6 后置复跑 J6 超时，DOM `aria-expanded=false`/`menuItems=[]`，根因是 150ms 后二次点击切换锚点；修复后 `pnpm cdp:journeys` 12/12 且连续 3 轮 `pnpm e2e` 12/12 全绿（J6/J9 均过） |
| **S2：MCP 200 diagnose smell** | 已完成 | `probes/diagnose/diagnose-smells.ts` + `tests/host/session-diagnose.spec.ts`（`c374b13`） | 先红：新增测试 1 failed / 15 passed；转绿 16/16；`pnpm check` 104 文件 827/827、`pnpm verify` 17/17 |
| **S3：dispatch 终结释放写所有权** | 已完成 | `src/host/dispatch-coordinator.ts` + `tests/host/cabinet-host-and-roster.spec.ts`（`de0ab7e` + `_dist` `8f71811`） | 先红：新增测试 1 failed / 13 passed；转绿 14/14（原并发互斥与 BUG-095/096 用例仍通过）；`pnpm check` 827/827 |
| **S4：Owner Note 更新与结案归档** | 已完成 | 既有 Owner Note、本卡、索引与安装手册 | Owner Note 就地补强；`pnpm check` 104 文件 827/827、`pnpm verify` 17/17、3 轮 `pnpm e2e` 12/12；本卡归档；BUG-665 随后修复并归档 |

## 已知与未决

- **已查边界**：既有 [Owner Note](../../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) 已拥有 S2 运行态熔断/所有权与研发态探针的决定，本次只就地补强，不另立新 Note；不触碰 [`vendor/dsh`](../../../vendor/dsh/)；尊重 [2026-11-29 重框架否决](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与门禁冻结纪律。
- **不做的 owner 判断**：
  - 不改 `TurnCircuitBreaker` 默认阈值（24 步/同目标 4 次）：没有真实使用分布，凭直觉调参只会把误伤窗口换方向；保持可配置并在 Owner Note 中留作观察项。
  - 不给直接 `tools/execute` 调用加“无 pre-step 即计数”门控：生产模型调用都经过 agent loop，给程序化调用制造额外语义只会增加复杂度。
  - 不加整个 dispatch 信封的额外总上限：当前单位报告 `4,000` 字符溢流契约已落地；批量总上限需要新的预算分配与丢段语义，超出本次瑕疵级补强。
  - 不在本卡猜修 J9：复用 Reader 重载清空源片段的假设仍需取证，按 [BUG-665](../fixed_bugs/BUG-665-e2e-j9-citation-source-recurrence.md) 独立修复并归档；不以固定 `delay` 或无条件重试刷绿。
- **J6 关联观察**：J6 的失败现场 `aria-expanded=false`、`menuItems=[]`，与“150ms 后菜单仍未渲染 → 第二次点击把已打开的菜单关掉”一致；已按此修复：等待菜单项状态，不再在固定短延迟后补点。

## 方案与取舍

- **S1**：去掉 150ms 后基于菜单项的二次点击；改为点击一次后显式等待财务/`finance` 菜单项出现，未保留自动重试（点击丢失应作为产品/测试缺陷暴露）。不改产品 `NMenu`，因为点击本身能打开菜单，问题在探针的二次点击时序。
- **S2**：在既有 `evaluatePluginTraceSmells` 中增加 `plugin:cabinet/ifc-gate` 的 `mcp-silent-failure` 分支；它是诊断规则，不新增 trace 字段、不改 MCP 工具的领域 DTO。
- **S3**：在 dispatch 的 terminal cleanup 路径释放该子代理的 `SubagentWriteOwnership`；等待审批（非终结）不释放；单子席多文件写入与 `overflow-allow` 逻辑不动。释放只影响“已终结但尚未销毁”的活会话，下一次写入会重新按路径互斥。
- **S4**：更新既有 Owner Note 的运行态/研发态段落与测试清单，归档本卡；J9 由 BUG-665 修复并归档。

## 关闭条件

S1–S3 全绿、Owner Note 就地更新并仍从 docs/ 原地挂链、`pnpm check` 与 `pnpm verify` 实跑通过、适用 CDP 复跑通过、改动 `packages/` 后的安装手册溯源提交完成；本卡状态翻 `已结`、`可关闭：是` 并 `git mv` 到 `_backlog/_archive/settled_issues/`。BUG-665 独立处理，随后已修复并归档。
