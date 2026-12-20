---
status: 待落地
opened: 2026-12-21
---

# 收口：Round-2 第一轮 27 项缺陷（BUG-714–BUG-740）全量修复

> 立卡：2026-12-21 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否
> 授权：用户 2026-12-21 明示「这些 bug 你好好研究一下，之后计划计划 setup goal，推动全部的修复，静默自主推动，遇到困难自行克服」——本批全部 27 张（含 P0 BUG-714 与触及 docs 合同/门禁的例外面）的放行依据。

**问题与期望结果：** Round-2 第一轮对抗审计开出 27 张缺陷卡（1 P0 + 20 P1 + 6 P2，BUG-714–BUG-740），全部停 `排查中`。期望：逐张复核根因、写 `## 修好定义` 四轴、翻 `修复就绪` → 落红→绿回归 → `修复落地` → `已修` 归档（`_backlog/_archive/fixed_bugs/`），最终 `pnpm check` 全绿、`vendor/dsh` 零改动、活跃缺陷清单清空。

**当前情况：** 审计卡与 27 张缺陷卡已提交（`cde12b6`）；Round-2 审计计划见 [261221-round2-first-round-adversarial-audit.md](261221-round2-first-round-adversarial-audit.md)。工作树在 `f566459` 已收进另一会话的 sidebar bento 视觉精修（未改合同）。

**未决问题：** 无阻件；用户已一次性授权全量修复。

**下一步：** 按 `## 切片台账` 逐片：复核根因 → 写修好定义 → 红测试 → 修 → 绿 → 翻状态 → 归档。

## 已知与未决

- 红线：`vendor/dsh` 只读（Gate 5）；安全合同不得放松；`ui-sidebar` 永不禁用；每次只 `git add` 本片改动路径。
- 反假绿：每条修好定义按四轴（值域 / 表示 / 时序 / 相反证据）给 `it()` id 或「不适用 + 理由」；新守卫要见过红。
- 修好定义模板与状态机以 [bugs/README.md](../bugs/README.md) 为准；本轮不新建 `修好定义` 之外的模板字段。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| R1 跨席泄漏 + 席位归属 + 窗口 | 已完成 | BUG-714, 719, 726, 727, 728, 729, 731 | 7/7 已修归档；`tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿；相关 host/core suite 65/65 绿 |
| R2 matters 裁剪 / 窗口边界 | 已完成 | BUG-730, 739, 740 | 3/3 已修归档；`tests/core/round2-r2-matter-trim-window.spec.ts` 2/2 + `tests/host/round2-r2-open-matter-cap.spec.ts` 1/1 绿 |
| R3 session_recall 污点 / 转义 | 已完成 | BUG-716, 717 | 2/2 已修归档；`tests/host/round2-r3-recall-meta-framing.spec.ts` 2/2 绿；ifc-taint-hardening 16/16 绿 |
| R4 CJK fallback 召回质量与成本 | 已完成 | BUG-718, 725, 732, 733, 734, 736, 737 | 7/7 已修归档；`tests/core/round2-r4-recall-lexical.spec.ts` 2/2 + `tests/host/round2-r4-recall-fallback.spec.ts` 5/5 绿；recall/snapshot suite 61/61 绿 |
| R5 客户端归档 / 撤销 / 批量 | 已完成 | BUG-715, 723, 724, 735 | 4/4 已修归档；`round2-r5-archive-undo.spec.ts` 3/3 + `round2-r5-batch-response-order.spec.ts` 1/1 + 既有 board suite 30/30 绿 |
| R6 客户端看板投影 / composer | 已完成 | BUG-720, 721, 722, 738 | 4/4 已修归档；`tests/client/round2-r6-board-projection.spec.ts` 4/4 绿；既有 board suite 30/30 绿 |

## 验收标准

1. 27/27 张卡 `git mv` 进 `_backlog/_archive/fixed_bugs/`，frontmatter `status: 已修`，状态行含 `审查：` 与 `去向：`，`## 修好定义` 非空且四轴齐全。
2. 每张缺陷至少 1 条对应回归测试（修复前红 / 修复后绿）；缺陷卡 `## 修好定义` 里能指到 `it()` id。
3. `pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；`pnpm verify` Gate 15 的 Next BUG ID 与盘上一致；`_backlog/bugs/` 活跃清单清空。
4. 无 `vendor/dsh` 改动；无安全边界放松；`docs/` 合同同步时点准确。
