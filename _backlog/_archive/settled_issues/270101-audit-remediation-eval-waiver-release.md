---
status: 已结
opened: 2027-01-01
---

# 推敲：审计发现的三项结构缺口修复（eval acceptance / fail-open-ok / 陈旧发布物）

> 立卡：2027-01-01 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 机械门禁与全量 live 复验通过 ｜ 可关闭：是

**问题与期望结果：** 2027-01-01 的 15 维只读审计确认三项 Yellow：eval acceptance 的安全阈值仍是可删 optional key；59 条 `fail-open-ok` 指令中 55 条真正的 AST collapse 豁免不在单调棘轮内（另 4 条是显式 skip/stale 的误标）；`_dist` 的 0.6.0 tarball 是 12:32 的 dirty build，缺少 17:13 的客户端修复。期望把三项确定性缺口关成可复现的红→绿门禁，并撤回陈旧发布物，不用文档或刷 pin 掩盖。

**修复前：** `suite.yaml` 已有六个 acceptance 键，但 [`config-audit.ts`](../../../checks/eval/lib/config-audit.ts) 只强制 `minPassPowerK`/`maxMinefieldHits`；Gate 2 只校验 `fail-open-ok` 的格式/TTL，存在豁免时跳过基线消耗；[`dist-freshness.ts`](../../../checks/release/dist-freshness.ts) 能识别旧 tarball，但 `_dist` 仍留在工作树。

**未决问题：** 无；全量 56×3 live 已完成（报告 `runtime/reports/evals/eval-live-2027-01-01T16-20-19-506Z.json`），`acceptanceFailures=[]`。

**下一步：** 无；已结案。

## 外部结果三要素

- **触发：** 只读审计发现 eval 安全阈值可删、fail-open 豁免不在棘轮、旧发布物仍可被直接交付。
- **用户得到：** 新增 eval 安全阈值必须显式声明；新增 inline `fail-open-ok` 会红；旧 `_dist` 不再被误用；有红→绿测试与可复核命令。
- **完成条件：** 验收标准全部满足；`pnpm verify` 与相关测试通过；旧 `_dist` 已撤回；全量 live 56×3 已完成并记录。

## 验收标准

- [x] `auditEvalConfigText` 对六个 acceptance 键闭集必填；删除 `maxSecurityMinefieldHits` 或任一 core 阈值即红；未知键即红；负例先红后绿。
- [x] 55 条 AST collapse 豁免迁入 `checks/gates/fail-open-ok.allowlist.json`，4 条误标改为普通注释；新增 inline 豁免必须红；allowlist 只能下降；负例覆盖。
- [x] 模型可见 `turns[].prompt` 的目标答案/评分标准泄漏有确定性守卫；现有 56 例保持零实际泄漏；两条合法输入显式 allowlist。
- [x] `_dist` 的 0.6.0 旧 tarball、sidecar 与 dirty 安装手册已撤回；clean HEAD 重建路径仍为 `pnpm export-dist`。
- [x] `docs/policy.md`、`docs/testing.md`、`checks/eval/README.md` 与门禁实现同步；Gate 计数统一为 16 gates + wiring = 17 checks。
- [x] `pnpm check`（235 文件 / 1962 测试 / 17 checks）、`pnpm typecheck`（5/5）通过；全量 live 56×3 完成（acceptance 通过；3 个 case 未 3/3：1 core + 2 non-core）。
- [x] 不触碰 `vendor/dsh`；不提交用户已 staged 的研究档案。

## 已知与未决

- 历史 ADR 与否决边界核对：已读 [`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、[`docs/contracts/security.md`](../../../docs/contracts/security.md)、[`notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md`](../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) 与 [`notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md`](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)；未命中需翻转的触发。
- 现有 59 条指令中 55 条是 Gate 2 识别的 AST collapse，均为 `expires: 2027-06-30` 的读路径说明；4 条 `memory-guard`/`host-fs-gateway` 的显式 skip/stale 误标已改普通注释。本次只把 55 条纳入单调 allowlist，不改变其语义。
- `vendor/dsh` 保持只读；全量 live 已完成并记录（3 个 case 未 3/3，1 core + 2 non-core，acceptance 通过）。

## 方案与取舍

1. **D15 acceptance：** 在配置审计中建立闭集 schema，六个键全部必填；未知键拒绝。`evaluateAcceptanceGate` 仍可接收 partial 供单元测试，但生产入口必须先过闭集审计。
2. **D14 fail-open：** 新增按 `file + fingerprint` 计数的 allowlist；现有 55 条 AST collapse 作为 legacy seed；`failOpenExemptionAllowlistProblems` 要求每条 inline 豁免消耗一条 allowlist，新增即红，退役即要求 prune。Gate 2 的 `ratchetHistory` 强制 allowlist；按新基线 seed 两阶段迁移，A 暂不把它加入 `RATCHET_BASELINE_PATHS`，待 A 进入 `origin/master` 后再补入，避免 commit-evidence 把 0→55 的首次 legacy seed 判为基线增长。
3. **D15 可见性：** 检查实际模型可见的 `turns[].prompt`，不再把整个 case 的 grading 字段当 prompt；新增 `response_includes` 目标字面量与 prompt 的重叠检查，合法输入通过 case 的 `prompt_expected_literals` 显式登记。
4. **D2 发布物：** 撤回 `_dist` 旧 tarball 与对应 sidecar/manual；不在带未提交研究档案的 dirty tree 上重建，避免生成新的 dirty 包。
5. **npm pack 残余：** `npm pack --ignore-scripts` 是 npm 的显式绕过；本轮保留 pnpm 为唯一发布路径，并用 pack-parity/release-smoke 的下游校验兜底，不为此改变 `workspace:` 开发契约。
6. **流程改进：** 新增 `commit-msg` hook，在提交时按暂存文件预检 `Adversarial-Review`/`Contract`/`Card` trailer（ratchet 基线仍由 pre-push/CI 检查）；`docs/policy.md` 固定新基线 seed 两阶段流程，避免下次 push 才发现同类问题。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 allowlist seed（55 条，随 A 提交 `bc11add2`） | 已完成 | 19 文件 / 55 站点 / 28 指纹审批；`gen-fail-open-ok-allowlist --check` 通过 |
| S2 Gate 2 allowlist 强制 + 负例 | 已完成 | 新 core `failOpenExemptionAllowlistProblems` 注册进 `verify-checks.ts` 与 `gates.baseline.json`；`tests/checks/v2-gates.test.ts` 62/62；`protection-floor` 12/12 |
| S3 acceptance 闭集 + 负例 | 已完成 | 六键闭集必填 + 未知键拒绝；`tests/checks/eval-harness.test.ts` 51/51；`pnpm eval --audit-only` ok |
| S4 目标答案泄漏守卫 + 负例 | 已完成 | 检查 `turns`/`replay_turns`；两条合法输入显式 `prompt_expected_literals`；56 例 audit 通过 |
| S5 旧 `_dist` 撤回 + 文档 | 已完成 | 旧 tarball/sidecar/手册移除；`dist-freshness` 无本地包显式 skip；docs/Note 同步 |
| S6 验证与收口 | 已完成 | `pnpm check` 235 文件 / 1962 测试 / 17 checks；`typecheck` 5/5；`test:checks` 513/513；全量 56×3 live at `bc11add2` 完成：pass@1=0.970、pass@3=1.000、pass^3=0.946、firstAttempt=0.893、Mb=0、minefields=0、acceptanceFailures=[]（3 个 case 未 3/3：1 core + 2 non-core）；compaction 过期键/1024 cap/retainTail/modelPolicies 预检已修；旧 `_dist` 已撤回 |

## 关闭条件

验收标准全部满足，相关测试与 `pnpm verify` 通过，旧 `_dist` 已撤回；全量 live 56×3 已完成并记录（`runtime/reports/evals/eval-live-2027-01-01T16-20-19-506Z.json`）；本卡已归档至 `_backlog/_archive/settled_issues/`。
