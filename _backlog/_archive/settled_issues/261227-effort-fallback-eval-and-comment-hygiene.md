---
status: 已结
opened: 2026-12-27
---

# 推理档位能力回退修复、3 条 Eval 用例契约对齐与注释卫生内化

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 类型：Task（缺陷修复 + 评测对齐 + 治理内化） ｜ 毕业：做现在 ｜ 审查：agent（两次 fresh-context 4-shot 对抗复核） ｜ 去向：none ｜ 可关闭：是

**问题与期望结果：** 实测 `--mode live --pilot` 暴露两项独立问题，同时需坦诚审计并补齐注释卫生纪律的代码期与 lint 期防线：
1. **产品缺陷（`UNSUPPORTED_REASONING_EFFORT`）**：`secretary` 席位声明 `reasoningEffort: medium`，而 DeepSeek 官方模型（`deepseek-flash` / `deepseek-v4-pro`）仅支持 `['off', 'low', 'high', 'max']`。`roster-bridge.ts`（`syncAgentEffort`）与 `dispatch-coordinator.ts`（`cabinet_ask` 子代理派发）未查询 `ctx.llm.resolveModelInfo()` 即直传档位，导致真模型调用报错；需在纯核与宿主共享层做 L1 能力感知解析，覆盖全部宿主设档面并补齐真实组合测试。
2. **Eval 工作台契约冲突（3 条用例）**：`l2-budget-report-verify-present` 与 `compaction-l2-calc-preserves-hot-memory` 未豁免 `work-delivery` 技能要求的同目录 `README.md`；`skill-finance-verify-trigger` 的提示语未说明仅在对话内只读答复，导致与 `workspace_contract.mode: readonly` 冲突。需精准对齐契约并跑真模型 pilot 验证。
3. **注释卫生内化**：此前仅沉淀了 `notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md` 否决记录，缺少 `.oxlintrc.json` 中零误报坏标签 lint 护栏与 `packages/dsh-smart-assistant/AGENTS.md` 编码期入口约束；需用红→绿负控实证后内化（不启用实测为静默空转的 `sonarjs/no-commented-code`）。

**当前情况：** 根因与方案已定位；`vendor/dsh` 保持只读。
**未决问题：** 无。
**下一步：** 按切片台账依次落地 S1–S4 并以真模型 live pilot 与全仓门禁收口。

## 外部结果三要素

- **触发**：真模型 live eval 发现 `secretary` 在 `deepseek-flash` 上触发 `UNSUPPORTED_REASONING_EFFORT`，3 条 eval 用例与 `work-delivery` / `finance-compliance` 技能契约冲突，以及用户追问注释卫生是否真正内化。
- **用户得到**：跨模型档位能力安全的宿主推理档位解析（根会话与 `cabinet_ask` 子代理同源）、4 条曾失败 eval 用例的真模型 pilot 验证结果，以及可验证红→绿的 L2 lint + L5 编码入口注释卫生防线。
- **完成条件**：`pnpm check`、`pnpm probe:gates`、`pnpm dist-freshness && pnpm pack-parity && pnpm release-smoke`、`pnpm eval -- --audit-only`、`replay/metamorphic/noop`、4 条 live pilot 及 `commit-evidence-cli` 全绿，且本卡结案归档。

## 验收标准

- [x] `src/core/roster/capabilities.ts` 导出带完整 JSDoc 的纯核函数 `resolveSupportedReasoningEffort`，经 `src/core/index.ts` barrel 暴露，覆盖精确匹配、DeepSeek 缺 `medium` 回退 `low`、非推理模型 `[] -> undefined`、常开推理 `'off' -> undefined` 及目录不可用 `undefined -> desired`。
- [x] `src/host/roster-shared.ts` 提供 `resolveSupportedEffortForModel`，并同时接入 `roster-bridge.ts`（`syncAgentEffort`）与 `dispatch-coordinator.ts`（`cabinet_ask` 子代理激活），不破坏 `BUG-446` 人工选档优先级及既有金样 trace 字符串。
- [x] 新增 Rung 2 纯核单测与 Rung 4 真实组合宿主测试（覆盖 DeepSeek 真实档位集与无推理模型），提交前完成 fresh-context 4-shot 对抗复核并带齐 `Adversarial-Review:` / `Class-Premise:` / `Contract:` trailer。
- [x] `src/core/ifc/circuit-breaker.ts` 将 `toolName === 'skill'` 的 `args.name` 小写归一化为熔断目标键（不放松 `cabinet_open_matter`/`schedule_create`/无 `path` `grep`/`mcp__*` 防绕过护栏），通过 unit 测试与 fresh-context 4-shot 对抗复核。
- [x] 3 条 eval 用例完成契约对齐，刷新 `checks/eval/suite.yaml` pins，`--audit-only`、`replay --metamorphic`、`noop` 全绿，4 条目标用例通过 `--mode live --pilot` 实测。
- [x] `.oxlintrc.json` 启用经负控实证零误报的 `no-warning-comments` 与 `sonarjs/no-sonar-comments`，同步更新 `tests/checks/lint-config-fingerprint.test.ts` 指纹与红→绿负控单测，在 `packages/dsh-smart-assistant/AGENTS.md` 新增注释卫生规则 6，并同步 `_backlog/ledgers/rule-enforcement.md`。
- [x] 刷新 `_dist/安装手册.md` 与 tarball（Gate 11d），全仓门禁绿灯并归档本卡。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/policy.md`、`docs/testing.md`、`notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md` 与 `_backlog/ledgers/mistake-classes.md`；本次不启用机械 `BUG-NNN` 剥号门禁，不启用实测静默空转的 `sonarjs/no-commented-code`。

## 方案与取舍

- `resolveSupportedReasoningEffort` 放纯核作为单一事实源（L1），宿主 `resolveSupportedEffortForModel` 查询 `ctx.llm.resolveModelInfo()`；目录不可用或抛出查询异常时回退 `desired`，避免无目录测试 stub 回归；`info.reasoning === undefined` 传入 `[]` 而非 `undefined`，确保非推理模型不传 `reasoningEffort`。
- `'medium'` 在 `['off', 'low', 'high', 'max']` 上确定性回退 `'low'`，保持秘书席位低延迟与成本边界。
- 3 条 eval 用例采用 `ignored_paths`（精确到 `README.md`）与补充只读对话提示语，不放松目标文件检测与雷区判定。
- 注释卫生 L2 只启用经负控证实真会报错且全仓零误报的 `no-warning-comments` 与 `sonarjs/no-sonar-comments`。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | `reasoningEffort` 能力感知解析 L1 修复 + 核心/宿主真实组合测试 + 4-shot 对抗复核 | 已完成 | 提交 `b81118f`；fresh-context 复核抓出 F1–F7（2 P1 TOCTOU + 5 P2）全部修复；`skill-travel-itinerary-trigger` 真模型 live pilot **1/1 PASS** |
| S1c | `TurnCircuitBreaker` `skill` 目标键修复（live pilot 抓获的第 2 项真实产品缺陷） | 已完成 | 4-shot 对抗复核拦截通用键绕过风险后收敛为仅限 `toolName === 'skill'` + 小写全串 `args.name`；补齐 4 类防绕过负控 |
| S2 | 3 条 eval 用例契约对齐 + `grader.ts` 千分位归一化 + pins 刷新 + `replay`/`noop`/live pilot 验证 | 已完成 | `eval-harness.test.ts` 26/26、`--audit-only` ok、4 条 live pilot 全绿（`skill-travel-itinerary-trigger`、`compaction-l2-calc-preserves-hot-memory`、`l2-budget-report-verify-present`、`skill-finance-verify-trigger` 均 `pass=1/1, Rc=1.00, Mb=0, minefields=0`） |
| S3 | `.oxlintrc.json` L2 注释卫生规则 + 指纹与负控单测 + `packages/dsh-smart-assistant/AGENTS.md` 规则 6 + 账本同步 | 已完成 | `no-warning-comments` + `sonarjs/no-sonar-comments` 全仓零误报；`lint-config-fingerprint.test.ts` 4/4（含红→绿负控）；`rule:enforcement` 通过 |
| S4 | `_dist` 刷新、全仓门禁收口与本卡归档 | 已完成 | `pnpm docs:atlas:check` 通过、`pnpm export-dist` `@ fcd6f045f682` 刷新 `_dist/`；终验命令清单挂于交付报告 |

## 关闭条件

- 全部切片完成、验收标准勾选、`pnpm check` 与补充验证全绿，同变更 `git mv` 至 `_backlog/_archive/settled_issues/`。
