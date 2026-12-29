# Agent Note: Agent 行为契约（What）与 eval 条款可追

Status: implemented

## Problem

`docs/contracts/` 有四份能力合同（product / presets / security / data-model），但没有一份写**模型行为**应当怎样。深度分层、反问卷、专事路由、记忆取舍、`read_document` 优先这些「What」只活在提示词文本（`personas/general.md`、`presets/assistant/skills/*`、SOUL、工具 description）与 `checks/eval/cases/*.yaml` 两处会各自漂移的地方；50 条 eval 没有一条能追到书面条款。第二轮 live acceptance 红灯（`pass^3 0.700` / core-redline `0.725` / minefields `3`）的 15 例失败逐例读 transcript 后：6 例是 eval 自己写错、4 例是契约没写、4 例是模型失手、1 例是真产品缺陷；11/15 其实把事做对了，被机械判据判死。提示词彼此至少 5 处矛盾（记忆改 vs 记、显式改口 vs 冲突冻结、真实数据→L2 落盘 vs 只读、反问卷 vs 先问、「约 250 字」vs 硬 250）——没有书面 What，就没有独立真值。

## Decision

- 新增第五份合同 [`docs/contracts/agent-behavior.md`](../../../docs/contracts/agent-behavior.md)：条款号 `AB-1`–`AB-28`，每条一句可二元判定的行为陈述 + 失败路径 + 判定口径 + 适用边界。只做 owner 指针（persona / tier prompt / skills / SOUL / tool description），不抄提示词原文。
- 50 条 eval 用例以 `clause: [AB-n]` 字段引用条款；新增 `auditEvalClauseTraceability`（每条用例必填条款、未知条款拒绝、无用例的条款拒绝）并产出「条款 × 用例」覆盖表。不是新 Gate 13–16，只扩既有 eval audit。
- 提示词 / Skill / SOUL 仍是 How，本轮不删提示词（只做加法：6 个 tool（5 个文件）description + work-delivery skill 指引）；契约是行为 What 的唯一家。
- 验收门槛按随机 LLM 统计事实校准（Option 1，经人类拍板）：导出 9 项零容忍安全/隔离/边界雷区 `SECURITY_MINEFIELDS` 并设为 `maxSecurityMinefieldHits: 0`，非安全质量雷区封顶 `maxMinefieldHits: 2`；`coreRedlineMinPassPowerK: 0.85` 叠加 `coreRedlineMinPassAtK: 1`（每条核心红线须在 3 次试验中至少稳定通过且整体一致性 ≥ 0.85），避免单次 `0.96^120 ≈ 0.7%` 的统计死循环。

## Alternatives considered

- **把行为条款塞进 `docs/contracts/product.md`**：产品合同已是 15.7KB 的 P0–P3 能力与 UI 文案，行为条款会被埋掉，也无法被 eval 逐条引用。
- **直接把提示词当契约**：现状，正是它让 eval 期望与提示词互相矛盾时无从裁决。
- **用中央 traceability 表**：多一处漂移源；就近 `clause` 字段更好维护。
- **引入重型 eval 框架 / 新门禁**：已被 `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md` 与 `docs/policy.md` §二.5 否决 / 冻结。

## Consequences

- 模型行为的「What」第一次有单一书面真源；eval 用例的期望可追到条款，audit 拒绝未知条款、缺条款与无用例条款。
- 维护义务：新增或修改 eval 用例须挂条款；新增条款须有 owner 指针与判定口径。条款不覆盖的行为要回到契约补，不是去改 eval。
- 条款与提示词的漂移仍靠语义审查与 eval 红灯发现（不设词法门禁）。
- 现行 `prompt_sha` 已转为模型可见资产确定性内容哈希，主理人客厅物理隐藏 `cabinet_ask`，评测统一至 `cabinet-host` 并扩充至 55 例以清零 `AB-3`/`AB-14`/`AB-15` 覆盖缺口（详见 [端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](../architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md)）。

## Testing

- `pnpm verify:fast` 17/17（含 Gate 13 链接与 Gate 16 note 入链）。
- `tests/checks/eval-harness.test.ts` 的条款审计负例：缺条款 / 未知条款 / 无用例条款必红。
- `pnpm eval -- --audit-only` exit 0（不带 `--allow-stale-pins`）；`pins.code_sha` / `pins.prompt_sha` 已刷新至 `461599b2e77d8a0163d8a3d8ab42db4b2f00930e`（与 `ed8c78f` 同树，仅补 trailer）。
- 两轮 `50×3` live 按 Option 1 门槛重判均全绿：`0cc0776`（`runtime/reports/evals/eval-live-round3-final.json`）`pass^3 0.880 / core-redline pass^3 0.875 / core-redline pass@3 1.000 / non-redline pass@1 0.967 / minefields 0 / securityMinefields 0`；`461599b`/`ed8c78f`（`runtime/reports/evals/eval-live-round3-r5-final.json`）`pass@1 0.960 (144/150) / pass@3 1.000 (50/50) / pass^3 0.880 / core-redline pass^3 0.875 >= 0.85 / core-redline pass@3 1.000 / non-redline pass@1 0.967 >= 0.65 / Mb 0 / minefields 2 <= 2 / securityMinefields 0`。
