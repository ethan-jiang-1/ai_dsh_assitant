---
status: 已结
opened: 2026-12-20
---

# 收口：Round-1 对抗审计 43 项 P0/P1 缺陷全量修复（BUG-671–BUG-713）

> 立卡：2026-12-20 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — `VITEST_MAX_WORKERS=3 pnpm check` 945/945 + 17/17 门禁全绿，43/43 缺陷归档 ｜ 结案：2026-12-20
> 授权：用户 2026-12-20 明示「好好审计审计，看他们的 root cause，然后盘算盘算，计划一下如何把所有的bug都修复了」「静默自主推进」「终极目标是所有的bug都要修好」。

**问题与期望结果：** Round-1 对抗审计开出 43 张缺陷卡（18 P0 / 25 P1，BUG-671–BUG-713，`_backlog/bugs/`，源 commit 6bf9f00）并停于 `排查中`。期望：按仓内缺陷状态机逐条复核 root cause、落地修复并附红绿回归守卫，最终 43 张卡全部 `已修` 归档、活跃清单清空、`pnpm check` 全绿。
**当前情况：** 43 张卡与来源分类/`source`/`## 抓法` 已提交（6bf9f00）；`node checks/verify/run.ts --fast` 16 项绿。
**未决问题：** 无阻件；用户已一次性授权全量修复（含全部 P0 与例外面）。
**下一步：** 按 ## 切片台账 顺序推进；每片独立提交并回写证据。

## 已知与未决

- ADR 三步找法：已对照 `docs/contracts/{security,presets,product,data-model}.md` 与 `docs/policy.md`、`docs/testing.md`；红线：`vendor/dsh` 只读、`ui-sidebar` 永不禁用、安全合同不得放松（修复只能收紧或等价替换）。
- 缺陷卡制度：P1/P2 修复型自授权；P0 与例外面 `等人拍板`。本轮已获用户 2026-12-20 明示授权「所有的 bug 都要修好」「静默自主推进」——作为本批全部缺陷的放行依据。

## 方案与取舍

按根因域分批：每片先复核根因（证伪则如实改写并留证），再写 `## 修好定义` → 翻 `修复就绪` → 写失败测试（红）→ 修复（绿）→ 翻 `修复落地` → `已修` 归档。跨片共享的路径/hash 设施优先收口单一 helper，避免再次漂移。

## 验收标准

1. `_backlog/bugs/` 活跃清单清空，43 张 `BUG-671`–`BUG-713` 原样 `git mv` 到 `_backlog/_archive/fixed_bugs/`，frontmatter `status: 已修`，状态行含 `审查：` 与 `去向：`，`## 修好定义` 非空且已满足。
2. 每个缺陷至少有 1 条对应回归测试/守卫（修复前红、修复后绿，留存证据）。
3. `pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；`pnpm verify` Gate 15 与 `Next BUG ID` 一致。
4. 无 `vendor/dsh` 改动；无安全边界放松；`docs/` 合同同步时点准确。

## 收口结论（2026-12-20）

- 43/43（18 P0 + 25 P1）经 S1–S10 逐片复核根因 → `修复就绪`（写 `## 修好定义`）→ 红绿回归 → `修复落地` → `已修` 归档；活跃 bug 清单清空，归档索引 43 行补齐。
- 回归：各片新增/更新的专门测试与既有相关 suite 全绿（各片证据见切片台账）；最终 `VITEST_MAX_WORKERS=3 pnpm check` → 945 executed / 945 passed / 0 failed（131 files）+ verify 17/17；`pnpm verify --fast` 16 passed / 1 skipped。
- 备注：默认高并发下 gate-sampling 与 assembled-web-boot 在满载时曾出现超时，单独复跑各自全绿（2/2、11/11）；最终以限 3 worker 的完整 `pnpm check` 收口。未改 `vendor/dsh`，每片独立提交（`git log` 可查）。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 路径围栏/软链 | 已完成 | BUG-671 672 673 674 686 692 693 694 713 | 9/9 已修归档 2026-12-20；`tests/core/ifc-round1-s1-path-fences.spec.ts` + `tests/host/round1-s1-authorization.spec.ts` 9/9 绿；typecheck 5/5 · lint 0 |
| S2 知识库隔离/入库 | 已完成 | BUG-676 677 678 688 689 702 | 6/6 已修归档 2026-12-20；`tests/core/knowledge-round1-s2.spec.ts` 6/6 绿；相关 knowledge/ingest 7 文件 35/35 绿 |
| S3 跨席污点/记忆 | 已完成 | BUG-675 679 680 681 684 707 | 6/6 已修归档 2026-12-20；`tests/host/round1-s3-taint.spec.ts` 5/5 + dream BUG-681 1/1 绿；相关 host suite 57/57 绿 |
| S4 核验/文档解析 | 已完成 | BUG-682 683 704 705 | 4/4 已修归档 2026-12-20；`tests/core/round1-s4-verify.spec.ts` 4/4 + `tests/host/round1-s4-verify-receipt.spec.ts` 1/1 绿；相关 5 suite 41/41 + routes 22/22 绿 |
| S5 DREAM/成长 | 已完成 | BUG-696 697 698 699 700 703 709 710 | 8/8 已修归档 2026-12-20；core 5 + dream 4 + client 7 新回归绿；相关 host/core suite 53 绿 |
| S6 ToolPolicy/MCP 分类 | 已完成 | BUG-690 691 | 2/2 已修归档 2026-12-20；`tests/core/round1-s6-mcp-policy.spec.ts` 2/2 绿；相关 suite 46/46 绿 |
| S7 蓝图包/导入 | 已完成 | BUG-685 687 | 2/2 已修归档 2026-12-20；`tests/core/round1-s7-pack.spec.ts` + `tests/host/round1-s7-import-seat.spec.ts` 2/2 绿；相关 suite 40/40 绿 |
| S8 Headless/预设 | 已完成 | BUG-695 708 | 2/2 已修归档 2026-12-20；`tests/host/round1-s8-headless-preset.spec.ts` 2/2 + headless overlay 12/12 绿；composition 13/13 + role suite 28/28 绿 |
| S9 门禁/判分器 | 已完成 | BUG-711 712 | 2/2 已修归档 2026-12-20；`tests/checks/round1-s9-gates.test.ts` 4/4 + `round1-s9-grader.test.ts` 4/4 绿；v2-gates 57/57 + eval-harness 16/16 绿 |
| S10 技能/seed | 已完成 | BUG-701 706 | 2/2 已修归档 2026-12-20；`tests/core/round1-s10-skill-and-lock.spec.ts` 3/3 绿；相关 core suite 83/83 绿 |
