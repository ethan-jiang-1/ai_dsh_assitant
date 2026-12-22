---
status: 已结
opened: 2026-12-22
---

# 收口：Round-5 35 项缺陷（BUG-848–BUG-882）系统性修复

> 立卡：2026-12-22 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 35/35 缺陷卡已修复归档（BUG-848–882）· `pnpm check` 1358/1358 + verify 17/17 全绿
> 授权：用户 2026-12-22 明示「你来盘算盘算系统性的修复，这些 bug 还是需要一个计划。等计划有了之后我们就 set up goal，静默自主推进，遇到困难自行克服，直到所有 bug 全部解决。」——本批全部 35 张（含 4 张 P1 与触及 docs 合同 / 门禁 / 公开行为的例外面）的放行依据。

**问题与期望结果：** Round-5 审计开出 35 张缺陷卡（`BUG-848`–`BUG-882`：0 P0 + 4 P1 + 31 P2），全部停 `排查中`。期望：按 8 个修复片 + 1 个收口片逐张复核根因、写 `## 修好定义` 四轴、落红→绿回归 → `修复就绪` → `修复落地` → `已修` 归档；最终 `pnpm check` 全绿、`vendor/dsh` 零改动、安全边界不放松、不改坏已有契约。

**当前情况：** 审计收口在 `bc23a12`；`_backlog/bugs/README.md` Next BUG ID = 883；活跃 35 张；`pnpm verify:fast` 16 passed / 1 skipped。修复按下方切片推进，每片独立提交锚点。

**未决问题：** 无阻件。

**下一步：** 按 ## 切片台账 逐片推进；每片先写 `## 修好定义` 四轴、翻 `修复就绪`，再落红测 → 修 → 绿 → 翻 `修复落地` → 归档。

## 系统性根因（不是 35 个孤立补丁）

1. **同一语义多处各写一份谓词/归一化**：路径归一化（853/860）、cron/时钟时间归一化（858/859/861）、引用路径解析（851）、waiting/pending 谓词与计数（873–876）、数字扫描与展示（848–850）。修法：一个语义一个函数，判定层与展示层共用。
2. **present-but-invalid / corrupt 持久化静默回落默认或空**：index 形状（852）、growth-proposals（880）、routines（869）。修法：`ReadResult` fail-closed + quarantine，不把坏文件当空。
3. **截断/上限没有 sentinel**：深度（855）、active growth 提案（879）、UTF-16 截断（881）。修法：按 code point 计数、pending 不静默丢、截断可观测。
4. **校验与执行器分叉**：routine timezone/cron（861/858/859）、citation 拼写（851）、反斜杠集合路径（853）。修法：parse-normalize 一次，和真正执行方（DSH / 文件系统）同一判定。
5. **门禁只查单向或字面量**：node range（862）、`--fast` 整条跳过（863）、文件级 oxlint 抑制（864）、lib 孤儿（865）、/models 绊线（866）、路径围栏（867/870）、CLI 参数（872）。修法：semver 求值、对称差分、URL 解析、realpath containment、严格参数解析。
6. **保护规则只在一条路径落实**：bullet-only 守卫只在 consolidate（877）、replaces 子串（878）。修法：抽共享谓词/精确匹配，歧义即拒。
7. **选项没有随状态持久化**：创建期 `supersedeOld:false`（882）。修法：选择写进 pending 记录，确认时取 `edits ?? 创建期 ?? 默认`。

## 已知与未决

- 红线：`vendor/dsh` 只读（Gate 5）；`ui-sidebar` 永不禁用；三档物理隔离与安全合同不放松；不改其它契约。
- 每张卡 `## 修好定义` 按四轴：值域 / 表示 / 时序 / 相反证据；每轴给 `it()` id 或「不适用 + 理由」。
- 反假绿：新回归测试必须先见红（在卡内记 pre-fix 红输出）；修复后相关 suite 绿；最终 `pnpm check` 全绿。
- 高危面（知识隔离 / IFC / 门禁 / 公开行为 / P1）提交前用 `commit-adversarial-review` 另起 fresh-context 只读子代理复核 diff。
- 证据：Round-5 探针在 `runtime/tmp/scratch/round5/`（scratch，未进库）；卡内已内联逐字输出。
- 不修则不改：本卡只列计划，不改产品源码。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 P1 隔离与泄漏（BUG-852, 853, 854, 868） | 已完成 | knowledge catalog/ingest-target、host-fs-gateway、portability | 4 卡已修归档；tests/core/round5-s1-knowledge-isolation.spec.ts 15/15（修前 12 红），对抗复核 PASS |
| S2 verify 信任链（BUG-848, 849, 850, 851） | 已完成 | core/verify/{verification-trust,citations,reader}、host/verify-tool、deliverable-routes | 4 卡已修归档；tests/core/round5-s2-verify-trust.spec.ts + tests/host/round5-s2-verify-receipt-formatter.spec.ts 20/20（修前 11 红），对抗复核 PASS（残余歧义已记录） |
| S3 knowledge 残余（BUG-855, 856, 857, 860, 882） | 已完成 | core/knowledge/*、core/brain/recall、core/roster/portability、host/growth-coordinator | 5 卡已修归档；tests/core/round5-s3-knowledge-residual.spec.ts + tests/host/round5-s3-pending-supersede.spec.ts 17/17（修前 11 红），对抗复核 PASS |
| S4 routine 时间语义（BUG-858, 859, 861） | 已完成 | core/roster/routines、host/routine-coordinator | 3 卡已修归档；tests/core/round5-s4-routine-time.spec.ts + tests/host/round5-s4-routine-canonical.spec.ts 10/10（修前 7 红），对抗复核 PASS |
| S5 gate 元验证（BUG-862–866） | 已完成 | checks/gates/{resolution,architecture-boundary,build-freshness}、checks/verify/{run,gate07}、checks/test/preload | 5 卡已修归档；tests/checks/round5-s5-gate-meta.test.ts 20/20，对抗复核 PASS |
| S6 toolchain 围栏（BUG-867, 869, 870, 871, 872） | 已完成 | tools/maintenance/{backlog-history,sweep}、tools/dev/e2e-world、core/roster/{portability,scaffold} | 5 卡已修归档；tests/checks/round5-s6-toolchain.test.ts 19/19，对抗复核 PASS |
| S7 client 投影（BUG-873–876） | 已完成 | client/conversation/sidebar-slots、client/board/action-board、client/contract/{api,cards}、probes/cdp/geometry-invariants | 4 卡已修归档；tests/client/round5-s7-client-attention.spec.ts 15/15（修前 10 红），对抗复核 PASS；atlas 已重生 |
| S8 memory/growth/dream（BUG-877–881） | 已完成 | core/dream/clean-and-patch、core/brain/proposals、core/growth/proposals、host/{dream,growth}-coordinator | 5 卡已修归档；tests/core/round5-s8-memory-boundaries.spec.ts 23/23（修前 13 红）+ host DREAM growthProposalIds 回归，对抗复核 PASS |
| S9 全量收口 | 已完成 | 35/35 归档 + `pnpm check` + verify | 35/35 已归档；`pnpm check` → build / typecheck 5/5 / lint / dup / test 1358/1358 (198 files) / verify 17/17；`pnpm export-dist` 重导安装手册；`vendor/dsh` 零改动 |

## 验收标准

1. 35/35 张卡 `git mv` 进 `_backlog/_archive/fixed_bugs/`，frontmatter `status: 已修`，状态行含 `审查：` 与 `去向：`，`## 修好定义` 非空且四轴齐全。
2. 每张缺陷至少 1 条对应回归测试（修复前红 / 修复后绿）；缺陷卡 `## 修好定义` 能指到 `it()` id。
3. `pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；`pnpm verify` Gate 15 的 Next BUG ID 与盘上一致，`_backlog/bugs/` 活跃清单清空。
4. 无 `vendor/dsh` 改动；无安全边界放松；`docs/` 合同同步时点准确。

## 收口结论（2026-12-23）

- 35/35 缺陷卡（`BUG-848`–`BUG-882`）已修复并 `git mv` 进 `_backlog/_archive/fixed_bugs/`，全部 `status: 已修`、`## 修好定义` 四轴齐全、含 `审查：` 与 `去向：none`。
- 回归测试：S1 15 + S2 20 + S3 17 + S4 10 + S5 20 + S6 19 + S7 15 + S8 23 = 139 条新 `it()`（另 S8 增 1 条 host DREAM growthProposalIds 回归），每张缺陷至少 1 条先红后绿；全部经 fresh-context 子代理 4-shot 对抗复核 PASS。
- `pnpm check` 全绿：build → typecheck 5/5 → lint → dup → test **1358/1358**（198 files）→ verify **17/17**；`pnpm export-dist` 重导安装手册（`_dist` 更新）；`vendor/dsh` 零改动；安全边界不放松。
- 审查：agent — 全量 check 绿；去向：none（缺陷卡住 `_backlog/_archive/fixed_bugs/`）。
