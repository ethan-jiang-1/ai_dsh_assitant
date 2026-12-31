---
status: 待落地
opened: 2026-12-31
---

# 审计残余 Harness 闭环：D4 guard context / D10 扫描盲区 / D15 证据与卫生债

> 立卡：2026-12-31 ｜ 状态：待落地 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — fresh-context 4-shot PASS（同一 vendor，2026-12-31）

**问题与期望结果：** 上一轮只读审计确认了 D4 的 `verify_deliverable` 双 guard context、D10 的 Gate 9/10 `.tsx` 扫描盲区、D15 的 live eval pin 漂移，及四条卫生债。期望把这些残余从“审计结论”变成已落地的结构修复和先红后绿防线，并恢复当前 HEAD 的合规证据。
**当前情况：** 源码、门禁核心与现有测试均在 HEAD `185fa72861d0f57e21f038cf9b2852a7f8ee27d9` 上可复现；审计是静态/只读结论，未执行 live eval。
**未决问题：** 当前环境能否提供有效 DeepSeek 凭据并在本轮成本/时间预算内跑完 HEAD 的 live eval。
**下一步：** 按切片先修 D4 与 D10 并见红，再处理 D15 与卫生债；最终执行可用检查并完成对抗复核。

## 已知与未决

- 已核对 `docs/contracts/security.md`、`docs/contracts/data-model.md`、`docs/policy.md`、`docs/testing.md` 与 `.agents/skills/commit-adversarial-review/SKILL.md` 的受影响域边界；vendor/dsh 只读。
- D4 的核心缺口在 `src/host/tools/verify-deliverable-tool.ts:115-138` 的局部 `guardCtx` 缺 `otherSeatSensitiveRoots`；完整 context builder 在 `src/host/service.ts:1082-1099`。
- D10 的 Gate 9/10 输入在 `checks/verify/run.ts:510-516` 只取 `.mjs/.ts/.sh/.py/.cjs/.js`，无 `.tsx`。
- D15 的 `checks/eval/suite.yaml:4` 的 `code_sha=c020c1d6...` 距 HEAD 5 个 commit，`evalPinStalenessProblems` 允许 1；最新 live 报告只覆盖 6/55 例，pins 还是 `f1c8ff...`。
- 卫生债：PDF `opRe` 潜在 O(N²)、receipt 复合键 `::` 碰撞、client `unarchiveSession` 双调、live 报告文件名与内嵌 pin 不一致。

## 方案与取舍

- **不叠局部补丁。** D4 用同一完整 `HardGuardContext` 消掉第二套手拼 context；D10 用共享扩展名常量消掉两处重复 walk；两者都配先红后绿的负控，不靠 prose。
- **不放宽门禁。** 不提升 baseline、不加 `--allow-stale-pins`、不修改 vendor/dsh、不用台账/备注代替代码修复。
- D15 优先真跑当前 HEAD 的 live 证据并回写三枚 pin；缺凭据则保持 `有缺口`，不把旧证据当当前绿。
- 卫生债按影响独立处理：PDF 正则改线性扫描；receipt key 改可逆无碰撞编码并兼容旧行；unarchive 只留 host 单主权；报告标签以 run 当时的 pin 为准。

## 验收标准

1. D4：citation 预检与后循环共用完整 guard context；另一席机密 `authorizedDirs` 的 citation 在读盘前拒绝，本席授权对照仍绿；负控在旧实现上见红。
2. D10：Gate 9/10 共享扩展名常量并覆盖 `.tsx`；合成 `.tsx` 负例见红并转绿，现有空语料/双 home 规则不放松。
3. D15：HEAD 的 live eval 证据适用且 pin 一致；无凭据则明确 BLOCKED 并保持发布就绪为有缺口，不伪造刷新。
4. 四条卫生债各有最小修复或明确不修的边界证据；不得引入新 baseline 或跳过门禁。
5. 至少运行对应定向测试、`pnpm typecheck`、`pnpm verify`（或可执行的等效命令），记录真实输出；高危机改变过 fresh-context 4 枪对抗复核后入账。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | D4 统一 verify_deliverable guard context + 跨席机密 citation 负控 | 已完成 | `verify-citation-guard` 1/1；旧代码退路径见红（`ok` 为 true），新代码 issue + `confidentialRead=false`；typecheck 5/5 |
| S2 | D10 共享维护扫描扩展名、纳入 `.tsx` + 负控 | 已完成 | `maintenance-scan-corpus` 2/2（`.tsx/.mts/.cts/.jsx` + Gates 9/10 接线）；`verify:fast` 17/17 |
| S3 | D15 当前 HEAD live eval/pin 或诚实 BLOCKED | 进行中 | 待本代码提交后在干净 HEAD 跑 live 并刷新 `code_sha` |
| S4 | 卫生债：PDF 线性扫描、receipt 无碰撞 key、unarchive 单主权、报告标签 | 已完成 | PDF comment 1/1 + reader 31/31；receipt-key 3/3；client unarchive 四套 55/55；docs 契约/策略同步 |
| S5 | 定向测试、类型检查、门禁、对抗复核与收口 | 进行中 | fresh-context 4-shot PASS（修复 PDF comment/CR、legacy key 等 6 个发现）；待全量与 live 后收口 |

## 仍未取

- 当前环境是否具备可用的 live eval 凭据及预算，开始执行前确认。

## 关闭条件

切片台账全部完成且验收标准逐条有真实证据；最终同一变更把本卡移入 `_backlog/_archive/settled_issues/` 并同步索引。失败或凭据不足时保留诚实 `有缺口`，不把未验证写成通过。
