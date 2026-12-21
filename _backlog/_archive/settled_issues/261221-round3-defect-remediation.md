---
status: 已结
opened: 2026-12-21
---

# 收口：Round-3 33 项缺陷（BUG-741–BUG-773）系统性修复

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 33/33 缺陷卡已修复归档（BUG-741–773）· `pnpm check` 1031/1031 + verify 17/17 全绿
> 授权：用户 2026-12-21 明示「好啊，bug都得修啊，你就计划计划，看怎么系统性地把它们修好。然后 set up goal 推动落地，静默自主执行，遇到困难自行克服」——本批全部 33 张（含 P0 BUG-741 与触及 docs 合同 / 门禁 / 公开行为的例外面）的放行依据。goal：`goal-e03ffed1-df9a-41f5-8f3a-a2622d7c6b7c`。

**问题与期望结果：** Round-3 审计开出 33 张缺陷卡（`BUG-741`–`BUG-773`：1 P0 + 21 P1 + 11 P2），全部停 `排查中`。期望：逐张复核根因、写 `## 修好定义` 四轴、翻 `修复就绪` → 落红→绿回归 → `修复落地` → `已修` 归档；最终 `pnpm check` 全绿、`vendor/dsh` 零改动、安全边界不放松、不改坏已有契约。

**当前情况：** 审计卡 `261221-round3-adversarial-audit.md` 的切片台账已全绿；`_backlog/bugs/README.md` Next BUG ID = 774；`verify:fast` 16 passed / 1 skipped。修复按下方切片推进，每片独立提交锚点。

**未决问题：** 无阻件。

**下一步：** 按 ## 切片台账 逐片推进；每片先写 `## 修好定义` 四轴、翻 `修复就绪`，再落红测 → 修 → 绿 → 翻 `修复落地` → 归档。

## 已知与未决

- 红线：`vendor/dsh` 只读（Gate 5）；`ui-sidebar` 永不禁用；安全合同不放松；不改其它契约。
- 修复顺序：先 P0/安全（R1–R4），再归档/排序邻格（R5），再中文化（R6），再门禁（R7），最后全量收口（R8）。
- 每张卡 `## 修好定义` 按四轴：值域 / 表示 / 时序 / 相反证据；每轴给 `it()` id 或「不适用 + 理由」。
- 反假绿：新回归测试必须见过红（记录 pre-fix 红）；修复后相关 suite + 最终 `pnpm check` 全绿。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| R1 归属回归 P0 | 已完成 | BUG-741 | `tests/host/round3-r1-seat-overlay-retired.spec.ts` 1/1；`roster-and-rotation` 32/32；`round2-r1-archive-ownership` 7/7 |
| R2 知识索引 fail-closed | 已完成 | BUG-742 | `tests/core/round3-r2-corrupt-index-ingest.spec.ts` 1/1 + 相邻 18 绿 |
| R3 值围栏深度 | 已完成 | BUG-743, BUG-744 | `tests/core/round3-r3-arg-depth-fences.spec.ts` 3/3（修前 3/3 红） |
| R4 安全围栏邻格 | 已完成 | BUG-745, BUG-746, BUG-747, BUG-748 | `tests/core/round3-r4-security-neighbors.spec.ts` 4/4（修前 4/4 红）；相邻 policy/taint suite 32/32 绿 |
| R5 归档/排序邻格 | 已完成 | BUG-750, BUG-751, BUG-752, BUG-765, BUG-766, BUG-767, BUG-768, BUG-769 | 2 个新 spec 文件 8/8（修前 8/8 红）；相关 Round-2 suite 23/23 绿 |
| R6 中文化 | 已完成 | BUG-749, BUG-753, BUG-754, BUG-755, BUG-756, BUG-757, BUG-758, BUG-759, BUG-760, BUG-761, BUG-762, BUG-763, BUG-764, BUG-772, BUG-773 | 4 个新 spec 文件 + 2 个既有 suite 更新；修前 13/13 红（pure/render/checks），修后全绿 |
| R7 门禁 | 已完成 | BUG-770, BUG-771 | `tests/checks/round3-r7-gates.test.ts` 2/2（修前 2/2 红） |
| R8 全量收口 | 已完成 | 33/33 归档 + `pnpm check` + verify | 33/33 已归档（`_backlog/_archive/fixed_bugs/`）；`pnpm check` → build/typecheck/lint/dup/test 1031/1031/verify 17/17 全绿；`_dist` 重导 |

## 验收标准

1. 33/33 张卡 `git mv` 进 `_backlog/_archive/fixed_bugs/`，frontmatter `status: 已修`，状态行含 `审查：` 与 `去向：`，`## 修好定义` 非空且四轴齐全。
2. 每张缺陷至少 1 条对应回归测试（修复前红 / 修复后绿）；缺陷卡 `## 修好定义` 能指到 `it()` id。
3. `pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；`pnpm verify` Gate 15 的 Next BUG ID 与盘上一致，`_backlog/bugs/` 活跃清单清空。
4. 无 `vendor/dsh` 改动；无安全边界放松；`docs/` 合同同步时点准确。


## 收口结论（2026-12-21）

- 33/33 缺陷卡（BUG-741–BUG-773）已修复并 `git mv` 进 `_backlog/_archive/fixed_bugs/`，全部 `status: 已修`。
- 新增回归测试 9 个 spec 文件（含 `round3-r1..r7` + `round3-r6` 纯核/渲染/门禁），每条缺陷至少 1 条 `it()`（先红后绿）。
- `pnpm check` 全绿：build → typecheck 5/5 → lint → dup → test **1031/1031** → verify **17/17**；`pnpm export-dist` 重导安装手册。
- `vendor/dsh` 零改动；安全边界不放松；`_backlog/bugs/` 活跃清单清空。
- 审查：agent — 全量 check 绿；去向：none。
