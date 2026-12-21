---
status: 待落地
opened: 2026-12-21
---

# 收口：提交时质量硬化 —— 构造性防错、域内不变量套件与分级对抗复核

> 立卡：2026-12-21 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否
> 授权：用户 2026-12-21 明示推进落地，按 goal 标准静默自主打磨并用实跑证据证明质量。

## 外部结果三要素

- **触发**：四轮对抗审计抓出 177 张缺陷卡（`BUG-671`–`BUG-847`），其中 `174/177` 来自 contract + audit、gate 仅 2 张；Round-4 74 张中有 27 张引用 R1–R3 近期邻格，且存在反向枚举拼串、手抄字段比较、多表面状态分裂、以及 429 负载 flake。
- **用户得到**：在提交时刻真咬人的三道轻量防线（构造性 SSOT/穷尽签名/解析归一化、直进 `pnpm test:spec` 的域内不变量与差分套件、分级触发的提交前 fresh-context 4 枪对抗复核 skill）+ 4 个热点样板收束 + 零 429 负载 flake；并明确挡掉 `probe:mutation`、`contract-clauses.yaml` 等低 ROI 过度设计。
- **完成条件**：S1–S6 全片完成，每组新守卫/不变量套件均留有先红后绿实证，S2+S3 通过独立 fresh-context subagent 对抗复核（发现即修），`pnpm check` + `pnpm cdp:journeys` + `pnpm walk:dirty` 全绿，`_dist/安装手册.md` 干净重导，Testing ADR note 落盘并归档研究与本卡。

**问题与期望结果：** 把质量防线从「事后大猎杀」前移到「写代码与提交那一刻」，用更少的机制堵住整类缺陷，并以真实红→绿证据与独立反方复核证明本身的质量。

**当前情况：** 研究 [261221-quality-at-commit.md](../research/261221-quality-at-commit/261221-quality-at-commit.md) 已修正统计口径并定性；准备按 S1–S6 逐片落地并独立提交。

**未决问题：** 无阻件。

**下一步：** 按 ## 切片台账 依次推进 S1–S6。

## 已知与未决

- 红线：`vendor/dsh` 绝对只读（Gate 5）；`ui-sidebar` 永不禁用（Gate 3）；安全合同不放松；不扩 Gate 13–16 词法门禁；不新增 npm 依赖；不增 `as unknown`；不留 `.skip`/`.only`/`.todo`；Gate 11d 要求先提交 `packages/dsh-smart-assistant/` 再在干净树跑 `pnpm export-dist`。
- 明确不做（防重提）：自研 `probe:mutation`、手工 `contract-clauses.yaml`、自动翻转门禁源码的门禁变异引擎、`pnpm backlog:stats` 脚本、「再抓 20+ 个 bug」KPI 审计。
- 复用既有资产：`probes/diagnose/nightly-invariants.ts`（零依赖 `createMulberry32` + 离线 LTL）与 `tools/maintenance/probe-gates.ts`（`pnpm probe:gates`）。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 研究定性与收口台账 | 进行中 | 修正 research 口径与采纳/否决结论，立 S1–S6 收口卡 | 待跑 `pnpm verify:fast` 并提交 |
| S2 构造性防错重构与 429 flake 修复 | 待推进 | `verification-trust.ts` parse-and-compare；`capabilities.ts` / `state-and-seat.ts` 编译期穷尽能力签名；`routines.ts` / `routine-coordinator.ts` 编译期穷尽日程比对；`client/contract/api.ts` + `sidebar-slots.tsx` + `action-board.tsx` + `ambient-dock.tsx` 事项派单关注度 SSOT；`real-loop-replay-and-chaos.spec.ts` 429 超时余量 | 待执行 |
| S3 永久域内不变量测试套件 | 待推进 | `tests/core/verify-invariants.spec.ts`（200 次 Mulberry32 + `checkCitations` vs `readCitedSource` 差分）；`tests/core/knowledge-and-policy-invariants.spec.ts`（100 棵随机知识树 + ingest/discovery 差分 + `evaluateToolPolicy` vs `TOOL_CATALOG` + 持久化往返/损坏/上限 + 穷尽签名）；`tests/client/matter-attention-parity.spec.ts`（单源派单状态矩阵）；含红→绿负控 | 待执行 |
| S4 对抗复核 skill 与文档宪章 | 待推进 | `.agents/skills/commit-adversarial-review/SKILL.md`、`docs/testing.md` §五、`.agents/skills/pre-push-evidence/SKILL.md` | 待执行 |
| S5 独立对抗复核 + 重导 `_dist` + 全量验证 | 待推进 | 针对 S2+S3 跑真 fresh-context subagent 4 枪复核（发现即修 + 补测试）；干净树 `pnpm export-dist`；`pnpm check` + `pnpm cdp:journeys` + `pnpm walk:dirty` | 待执行 |
| S6 Testing ADR Note 与归档收口 | 待推进 | 新增 `notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md` 并挂回 `docs/testing.md` §九；归档本卡与研究目录；终跑 `pnpm check` | 待执行 |

## 验收标准

1. S2 四个样板热点均改为构造性实现（parse-and-compare、编译期穷尽类型约束、客户端三表面 SSOT），`real-loop-replay-and-chaos.spec.ts` 放宽 429 负载超时余量，且无行为退化。
2. S3 新增 3 个永久域内不变量套件（不叫 `roundN-*`），每套均有实测红→绿负控记录，且不新增第三方依赖。
3. S4 新增 `.agents/skills/commit-adversarial-review/SKILL.md` 并同步 `docs/testing.md` 与 `pre-push-evidence`（Gate 13/14/16 绿，零 `_backlog/` 回链进 `docs/`）。
4. S5 对 S2+S3 的 diff 完成真实 fresh-context subagent 4 枪对抗复核并处置全部有效发现；干净树重导 `_dist/安装手册.md`；`pnpm check`（含 5 tsconfigs / lint / dup / 全量 Vitest / verify 17/17）与 `pnpm cdp:journeys`、`pnpm walk:dirty` 全绿。
5. S6 决策正本 Note 落盘并挂入 `docs/testing.md` §九，本卡与 `261221-quality-at-commit` 研究目录完成归档，终跑 `pnpm check` 全绿且 `git status` 洁净、`vendor/dsh` 零改动。
