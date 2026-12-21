---
status: 已结
opened: 2026-12-21
---

# 收口：提交时质量硬化 —— 构造性防错、域内不变量套件与分级对抗复核

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[Testing ADR Note](../../../notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md)） ｜ 可关闭：是 ｜ 审查：agent — 独立只读 subagent 完成 4 枪对抗复核（抓出 6 项问题并全部先红后绿修复）；`pnpm check`（5 套 tsconfig / lint / dup / 186 文件 1210/1210 / verify 17/17）、`pnpm cdp:journeys` 12/12 与 `pnpm walk:dirty` 全绿
> 授权：用户 2026-12-21 明示推进落地，按 goal 标准静默自主打磨并用实跑证据证明质量。

## 外部结果三要素

- **触发**：四轮对抗审计抓出 177 张缺陷卡（`BUG-671`–`BUG-847`），其中 `174/177` 来自 contract + audit、gate 仅 2 张；Round-4 74 张中有 27 张引用 R1–R3 近期邻格（另有 5 张在发现段引用同批邻卡），且存在反向枚举拼串、手抄字段比较、多表面状态分裂、以及 429 负载 flake。
- **用户得到**：在提交时刻真咬人的三道轻量防线（构造性 SSOT/穷尽签名/解析归一化、直进 `pnpm test:spec` 的域内不变量与差分套件、分级触发的提交前 fresh-context 4 枪对抗复核 skill）+ 4 个热点样板收束 + 零 429 负载 flake + 修复既有的 `walk:dirty` `DiffBlock` 语法标签误报；并明确挡掉 `probe:mutation`、`contract-clauses.yaml` 等低 ROI 过度设计。
- **完成条件**：S1–S6 全片完成，每组新守卫/不变量套件均留有先红后绿实证，S2+S3 通过独立 fresh-context subagent 对抗复核（发现即修），`pnpm check` + `pnpm cdp:journeys` + `pnpm walk:dirty` 全绿，`_dist/安装手册.md` 干净重导，Testing ADR note 落盘并归档研究与本卡。

**问题与期望结果：** 把质量防线从「事后大猎杀」前移到「写代码与提交那一刻」，用更少的机制堵住整类缺陷，并以真实红→绿证据与独立反方复核证明本身的质量。

**当前情况：** S1–S6 全部完成并归档；相关调研材料见 [261221-quality-at-commit.md](../research/261221-quality-at-commit/261221-quality-at-commit.md)。

**未决问题：** 无阻件。

**下一步：** 已结案归档。

## 已知与未决

- 红线：`vendor/dsh` 绝对只读（Gate 5）；`ui-sidebar` 永不禁用（Gate 3）；安全合同不放松；不扩 Gate 13–16 词法门禁；不新增 npm 依赖；不增 `as unknown`；不留 `.skip`/`.only`/`.todo`；Gate 11d 要求先提交 `packages/dsh-smart-assistant/` 再在干净树跑 `pnpm export-dist`。
- 明确不做（防重提）：自研 `probe:mutation`、手工 `contract-clauses.yaml`、自动翻转门禁源码的门禁变异引擎、`pnpm backlog:stats` 脚本、「再抓 20+ 个 bug」KPI 审计。
- 复用既有资产：`probes/diagnose/nightly-invariants.ts`（零依赖 `createMulberry32` + 离线 LTL）与 `tools/maintenance/probe-gates.ts`（`pnpm probe:gates`）。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 研究定性与收口台账 | 已完成 | 修正 research 口径与采纳/否决结论，立 S1–S6 收口卡 | `701aac2`；`pnpm verify:fast` 16 passed / 1 skipped |
| S2 构造性防错重构与 429 flake 修复 | 已完成 | `verification-trust.ts` parse-and-compare；`capabilities.ts` / `state-and-seat.ts` 编译期穷尽能力签名；`routines.ts` / `routine-coordinator.ts` 编译期穷尽日程比对；`client/contract/api.ts` + `sidebar-slots.tsx` + `action-board.tsx` + `ambient-dock.tsx` 事项派单关注度 SSOT；`real-loop-replay-and-chaos.spec.ts` 429 超时余量；刷新 `customization-atlas.generated.md` | `ba2c395`；`pnpm build`、5/5 `typecheck`、`lint`、`dup` 0 clones、9 套定向测试 146/146、`verify:fast` 16/16 |
| S3 永久域内不变量测试套件 | 已完成 | `tests/core/helpers/seeded-prng.ts`、`tests/core/verify-invariants.spec.ts`（200 次 Mulberry32 + `checkCitations` vs `readCitedSource` 差分）、`tests/core/knowledge-and-policy-invariants.spec.ts`（100 棵随机知识树 + ingest/discovery 差分 + `evaluateToolPolicy` vs `TOOL_CATALOG` + 持久化往返/损坏/上限 + 穷尽签名）、`tests/client/matter-attention-parity.spec.ts`（单源派单状态矩阵）；并收紧 `activeDispatchesForMatter` 过滤终态派单 | `13214c8`；三组先红后绿负控（禁用 `SI_FINANCE_SUFFIX_RE`、`maxTokens` `rotationBound: false`、`done` 终态渲染 `幕僚办理中（1）`）；`test:spec` 143/143 · 940/940 |
| S4 对抗复核 skill 与文档宪章 | 已完成 | `.agents/skills/commit-adversarial-review/SKILL.md`、`docs/testing.md` §五、`.agents/skills/pre-push-evidence/SKILL.md` | `993e1d3`；Gate 13/14/15/16 全绿 |
| S5 独立对抗复核 + 重导 `_dist` + 全量验证（含 S5b `walk:dirty` 修复） | 已完成 | 独立只读 subagent（`94c585c6-18ec-4c75-ab18-ec8129757321`）对 `701aac2..13214c8` 执行 4 枪复核，抓出 6 项问题（P1 `$100-$500` 区间负号回归、P1 `As of 2026-12-03.` 日期泄漏、P2 `(500e3)` 括号科学计数法符号翻转、P2 `verify-invariants.spec.ts` 固化 `[1,0,0]` 时间戳泄漏、P2 `ambient-dock` 非专事分支漏滤终态、P2 码位序排序与 `weekdays` 去重），先跑出 3/3 红测再修；干净树 `pnpm export-dist` 重导 `_dist/安装手册.md`；并修既有的 `probes/cdp/geometry-invariants.ts` `findZhLeakTokens` 误报上游 `DiffBlock` 独占行 `markdown` 标签 | `e6fc98b`（对抗修复，7 套 48/48 绿）、`5067c6e`（`_dist/安装手册.md` @ `e6fc98b1fd8e`）、`8fbe2f6`（S5b，`round3-r6-zh-leak-tokens.test.ts` 先红后绿）；`pnpm check` 186 文件 / 1210/1210 + verify 17/17、`pnpm cdp:journeys` 12/12、`pnpm walk:dirty` green（注：中间一次 `run-YoFPjs` 出现 `lobby · 进展与成果` 标签未及时展开瞬时失败，前跑 `run-KovTSt` 与复跑 `run-pEBijs` 该步骤均绿） |
| S6 Testing ADR Note 与归档收口 | 已完成 | 新增 `notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md` 并挂回 `docs/testing.md` §九；归档本卡与研究目录；终跑 `pnpm check` | 本提交；终跑 `pnpm check` 全绿 |

## 验收标准

1. S2 四个样板热点均改为构造性实现（parse-and-compare、编译期穷尽类型约束、客户端三表面 SSOT），`real-loop-replay-and-chaos.spec.ts` 放宽 429 负载超时余量，且无行为退化。✅
2. S3 新增 3 个永久域内不变量套件（不叫 `roundN-*`），每套均有实测红→绿负控记录，且不新增第三方依赖。✅
3. S4 新增 `.agents/skills/commit-adversarial-review/SKILL.md` 并同步 `docs/testing.md` 与 `pre-push-evidence`（Gate 13/14/16 绿，零 `_backlog/` 回链进 `docs/`）。✅
4. S5 对 S2+S3 的 diff 完成真实 fresh-context subagent 4 枪对抗复核并处置全部有效发现；干净树重导 `_dist/安装手册.md`；`pnpm check`（含 5 tsconfigs / lint / dup / 全量 Vitest / verify 17/17）与 `pnpm cdp:journeys`、`pnpm walk:dirty` 全绿。✅
5. S6 决策正本 Note 落盘并挂入 `docs/testing.md` §九，本卡与 `261221-quality-at-commit` 研究目录完成归档，终跑 `pnpm check` 全绿且 `git status` 洁净、`vendor/dsh` 零改动。✅
