---
status: 已结
opened: 2026-12-16
---

# 收口：修复 0.3.0 升级探索测试发现的三项 P1 缺陷（BUG-666/667/669）

> 立卡：2026-12-16 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在（用户 2026-12-16 明示「接下来就是要修了……全面解决」）
> 结论：三项 P1 全部修复落地并验收归档（BUG-666/667/669 → `_archive/fixed_bugs/`，状态 `已修`）；BUG-668 依 vendor 只读铁律挂起 `待修`（`_archive/suspended_bugs/`）。验收：build/typecheck/lint/verify:fast 16 项全绿 + 12 条冻结旅程 ALL GREEN + 活体复测（Session panel 消失、技能目录 16→14、主链路发送正常、定时任务准点触发、continuable 续聊正常）。产出的卡：见各缺陷卡。
> 审查：agent — 机械（build/typecheck/lint/verify:fast/ journeys）全绿 + 语义自审（逐 diff 复核：禁用行归属、台账/atlas 同步、纯函数化防御）完成；审查：跳过 — 业务验收，用户明示静默自主推进，留待日常使用反馈。
> 去向：none（修复事实与验收住各缺陷卡与 git 历史；台账/契约更新在 `docs/contracts/product.md` 与 atlas 现态页原地生效）

**问题与期望结果：** 0.3.0 升级探索测试（2026-12-16）发现三项 P1 缺陷（BUG-666/667/669）与一项 vendor 侧 P2（BUG-668）。期望：三项 P1 修复落地并走完缺陷卡状态机（修复就绪 → 修复落地 → 已修归档），BUG-668 按 vendor 只读铁律做出处置（适配绕行评估，不可行则挂起待修），门禁全绿。
**当前情况：** 三张 P1 卡均处 `排查中`，根因证据已闭环（vendor 行号 + 活体复现 + dump 佐证）。修复路径见各卡「修复方案」与下方切片。
**未决问题：** 无——快照夹具是否需随 BUG-667 重新生成，按实测结果处理（切片 S3 内含验证步骤）。
**下一步：** 按 `## 切片台账` 顺序执行；每片独立提交并回写证据。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/contracts/product.md` §三 覆盖台账（本仓全部裸 `- id:` 行覆盖须登记，Gate 8 机械校核）、`notes/rejected/`（CUA 非幕僚台能力、calm cockpit 隐藏清单归属 executive-shell）、`_backlog/triggers.md`；无冲突。红线：`ui-sidebar` 永不禁用（Gate 3）；`vendor/dsh` 只读（BUG-668 受此约束）。
- BUG-669 修法已定：`sessionProjections` 读 API 迁移到 `getProjections(session, ['userQuestions'])`，wire 视图形状 `{ active, settled }`（`vendor/dsh/packages/interaction/user-questions/src/projection.ts:317-332`）。

## 方案与取舍

- BUG-666 → 方案 A（executive-shell 禁用 `ui-session-panel` 行）：与既有 21 行 UI 隐藏清单同类；代价是面板功能整体下线（产品合同「calm cockpit」优先）。
- BUG-667 → 方案 A（cabinet-core 禁用推荐链 6 行）：红线清单化，与 `cua-runtime`/`message-feedback` 同类；代价是推荐能力整体下线。
- BUG-669 → 方案 A（`getProjections` 迁移 + 回归测试）：本仓完全可控；不选 deprecated `snapshot`（避免欠账）。
- BUG-668 → vendor `ui-sidebar-right/session-view.ts:34` 把预期 teardown 竞态以 console.error 记出，本仓无法在不动 vendor 的前提下消除；无可靠本仓绕行（时序避让不能区分「预期 release」与「真实打开失败」）→ 挂起待修（`待修`），保留信号价值。

## 验收标准

1. `pnpm dsh --profile dev --dump-config`：`ui-session-panel` 与推荐链 6 行均 `disabled: true`；`docs/contracts/product.md` §三 台账与 `docs/reference/customization-atlas.generated.md`（`pnpm docs:atlas`）同步更新。
2. 活体验证：刷新 dev 页面无 "Session panel" 入口；席位技能目录（模型自述）不再含 `personalized-pages` / `official-plugins`；主链路发送→回复依旧可用。
3. BUG-669：`hasActiveQuestion` 改读 `getProjections`；新增回归测试覆盖「原生活跃提问 → 事项不被自动结算」；`pnpm typecheck` 与相关 host 测试绿。
4. `pnpm verify`（或 `verify:fast` 至少）全绿；`pnpm build` 产物与 src 一致。
5. 缺陷卡状态机走完：666/667/669 → `已修` 归档（`git mv` 至 `_archive/fixed_bugs/`，状态行含 `审查：` 与 `去向：`）；668 → `待修` 归档（`_archive/suspended_bugs/`）。

## 切片台账

- [x] S1 立卡与授权固化：本卡 + bugs/README 指向（本轮无新卡）。
- [x] S2 BUG-669：matter-coordinator `getProjections` 迁移（抽纯函数 `hasActiveProjectionQuestion`）+ 回归测试 5/5 + matter/observability 21/21 绿；卡翻 `修复就绪`（含 `## 修好定义`）。
- [x] S3 BUG-666：executive-shell 禁用 `ui-session-panel` + product.md 台账行 + atlas 再生（check 绿）；dump disabled + live DOM 无面板入口。
- [x] S4 BUG-667：cabinet-core 禁用推荐链 6 行 + product.md 台账行 + atlas 再生；快照/组合 21/21 绿（夹具无需再生）；dump 6 行 disabled + 活体技能目录 16→14。
- [x] S5 BUG-668：vendor 只读铁律下无仓内可行修复 → `待修` 归档（`_archive/suspended_bugs/`），状态行记录评估理由。
- [x] S6 全量收口：build/typecheck/lint/verify:fast 16 项绿；12 条冻结旅程 ALL GREEN；666/667/669 翻 `已修` 归档（`_archive/fixed_bugs/`，含审查与去向）；`pnpm export-dist` 干树重导 + 手册提交；bugs/README 活跃清单清空。
