---
status: 待落地
opened: 2027-01-01
---

# 推敲：审计发现的三项结构缺口修复（eval acceptance / fail-open-ok / 陈旧发布物）

> 立卡：2027-01-01 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否

**问题与期望结果：** 2027-01-01 的 15 维只读审计确认三项 Yellow：eval acceptance 的安全阈值仍是可删 optional key；59 条 `fail-open-ok` 指令中 55 条真正的 AST collapse 豁免不在单调棘轮内（另 4 条是显式 skip/stale 的误标）；`_dist` 的 0.6.0 tarball 是 12:32 的 dirty build，缺少 17:13 的客户端修复。期望把三项确定性缺口关成可复现的红→绿门禁，并撤回陈旧发布物，不用文档或刷 pin 掩盖。

**修复前：** `suite.yaml` 已有六个 acceptance 键，但 [`config-audit.ts`](../../checks/eval/lib/config-audit.ts) 只强制 `minPassPowerK`/`maxMinefieldHits`；Gate 2 只校验 `fail-open-ok` 的格式/TTL，存在豁免时跳过基线消耗；[`dist-freshness.ts`](../../checks/release/dist-freshness.ts) 能识别旧 tarball，但 `_dist` 仍留在工作树。

**未决问题：** 全量 56×3 live 待本轮重跑；其余修复已完成。

**下一步：** 全量 live 重跑、刷新 pin、归档本卡。

## 外部结果三要素

- **触发：** 只读审计发现 eval 安全阈值可删、fail-open 豁免不在棘轮、旧发布物仍可被直接交付。
- **用户得到：** 新增 eval 安全阈值必须显式声明；新增 inline `fail-open-ok` 会红；旧 `_dist` 不再被误用；有红→绿测试与可复核命令。
- **完成条件：** 验收标准全部满足；`pnpm verify` 与相关测试通过；旧 `_dist` 已撤回；全量 live 56×3 待本轮重跑并记录。

## 验收标准

- [x] `auditEvalConfigText` 对六个 acceptance 键闭集必填；删除 `maxSecurityMinefieldHits` 或任一 core 阈值即红；未知键即红；负例先红后绿。
- [x] 55 条 AST collapse 豁免迁入 `checks/gates/fail-open-ok.allowlist.json`，4 条误标改为普通注释；新增 inline 豁免必须红；allowlist 只能下降；负例覆盖。
- [x] 模型可见 `turns[].prompt` 的目标答案/评分标准泄漏有确定性守卫；现有 56 例保持零实际泄漏；两条合法输入显式 allowlist。
- [x] `_dist` 的 0.6.0 旧 tarball、sidecar 与 dirty 安装手册已撤回；clean HEAD 重建路径仍为 `pnpm export-dist`。
- [x] `docs/policy.md`、`docs/testing.md`、`checks/eval/README.md` 与门禁实现同步；Gate 计数统一为 16 gates + wiring = 17 checks。
- [ ] `pnpm typecheck`、`pnpm test:checks`、`pnpm verify` 与全量 live 56×3 待本轮收口。
- [x] 不触碰 `vendor/dsh`；研究档案随最终归档提交，不混入代码提交。

## 已知与未决

- 历史 ADR 与否决边界核对：已读 [`docs/policy.md`](../../docs/policy.md)、[`docs/testing.md`](../../docs/testing.md)、[`docs/contracts/security.md`](../../docs/contracts/security.md)、[`notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md`](../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) 与 [`notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md`](../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)；未命中需翻转的触发。
- 现有 59 条指令中 55 条是 Gate 2 识别的 AST collapse，均为 `expires: 2027-06-30` 的读路径说明；4 条 `memory-guard`/`host-fs-gateway` 的显式 skip/stale 误标已改普通注释。本次只把 55 条纳入单调 allowlist，不改变其语义。
- `vendor/dsh` 保持只读；全量 live 待本轮重跑并记录。

## 方案与取舍

1. **D15 acceptance：** 在配置审计中建立闭集 schema，六个键全部必填；未知键拒绝。`evaluateAcceptanceGate` 仍可接收 partial 供单元测试，但生产入口必须先过闭集审计。
2. **D14 fail-open：** 新增按 `file + fingerprint` 计数的 allowlist；现有 55 条 AST collapse 作为 legacy seed；`failOpenExemptionAllowlistProblems` 要求每条 inline 豁免消耗一条 allowlist，新增即红，退役即要求 prune。allowlist 由 Gate 2 的 `ratchetHistory` 强制；seed 提交先不加入 `RATCHET_BASELINE_PATHS`（避免 commit-evidence 把 0→55 的 legacy seed 判为增长），seed 进入 origin/master 后再补入该列表。
3. **D15 可见性：** 检查实际模型可见的 `turns[].prompt`，不再把整个 case 的 grading 字段当 prompt；新增 `response_includes` 目标字面量与 prompt 的重叠检查，合法输入通过 case 的 `prompt_expected_literals` 显式登记。
4. **D2 发布物：** 撤回 `_dist` 旧 tarball 与对应 sidecar/manual；不在带未提交研究档案的 dirty tree 上重建，避免生成新的 dirty 包。
5. **npm pack 残余：** `npm pack --ignore-scripts` 是 npm 的显式绕过；本轮保留 pnpm 为唯一发布路径，并用 pack-parity/release-smoke 的下游校验兜底，不为此改变 `workspace:` 开发契约。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 allowlist seed（55 条，随代码提交 A；两阶段迁移） | 已完成 | 19 文件 / 55 站点 / 28 指纹审批；`gen-fail-open-ok-allowlist --check` 通过 |
| S2 Gate 2 allowlist 强制 + 负例 | 已完成 | 新 core `failOpenExemptionAllowlistProblems` 注册进 `verify-checks.ts` 与 `gates.baseline.json`；`tests/checks/v2-gates.test.ts` 62/62；`protection-floor` 12/12 |
| S3 acceptance 闭集 + 负例 | 已完成 | 六键闭集必填 + 未知键拒绝；`tests/checks/eval-harness.test.ts` 51/51；`pnpm eval --audit-only` ok |
| S4 目标答案泄漏守卫 + 负例 | 已完成 | 检查 `turns`/`replay_turns`；两条合法输入显式 `prompt_expected_literals`；56 例 audit 通过 |
| S5 旧 `_dist` 撤回 + 文档 | 已完成 | 旧 tarball/sidecar/手册移除；`dist-freshness` 无本地包显式 skip；docs/Note 同步 |
| S6 验证与收口 | 进行中 | `typecheck`/`test:checks`/`verify` 待本轮收口；全量 live 待重跑；compaction 过期键/1024 cap/retainTail/modelPolicies 预检已修；旧 `_dist` 已撤回 |

## 关闭条件

验收标准全部满足，相关测试与 `pnpm verify` 通过，旧 `_dist` 已撤回；全量 live 56×3 待本轮重跑并记录；完成后本卡改为 `已结` 并迁入 `_backlog/_archive/settled_issues/`。
