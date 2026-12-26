---
status: 已结
opened: 2026-12-26
closed: 2026-12-26
---

# 收口：Wave 4（M4）研发态两把刚需脚本、审查升级与文档净减法

> 立卡：2026-12-26 ｜ 状态：已结（做现在 · S1+S2 全量落地，文档/技能净减 108 行，Gate 1–5/7–10/12–16 与 29/29 单测全绿） ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（机械门禁 + 29/29 单测；未触及高危运行态/安全面） ｜ 去向：none ｜ 可关闭：是

## 外部结果三要素

- **触发**：[M4 深度研究](../../research/261226-shape-data-and-evals/261226-04-coding-agent-middle-and-review.md) 已完成研发态工作流审计：识别 2 处仍靠手工 shell/手改索引的确定性活（`repo-live-probe` 6 步手敲 shell、`report-bug` 手改 `bugs/README.md`）、`commit-adversarial-review` 缺少 `Dropped`/`Unproven`/反口号约束、以及分散在多处的浏览器冷启动踩坑与重复散文。
- **用户/维护者得到**：① 新增 `pnpm probe:live`（`tools/maintenance/live-probe.ts`，纯 Node `decodeMultiFrameZstd` + `e2ePaths` + `scratchDir('live-probe')`，支持 `--inspect` 离线解包与 `--dry-run`）与 `pnpm backlog:open-bug`（`tools/maintenance/backlog-open-bug.ts`，只读校验归档 `ledger.json` 水位线 + 强制注册 `classes:` + `{ flag: 'wx' }` 独占建卡 + 原子更新 `bugs/README.md`），附 `tests/checks/live-probe-and-open-bug.test.ts`；② 就地升级 `.agents/skills/commit-adversarial-review/SKILL.md`（补 `Attention` / `Dropped` / `Unproven` / `Decision Changed` 反口号与同厂商盲区明标、`bugs included` 迁移保真，保持 `commit-evidence.ts` `REVIEW_TRAILER` 历史兼容）与 `docs/testing.md` §五（子代理反官僚制衡）；③ 将 `probes/cdp/README.md` 整合为 4 节 `feature-map`（`Sub-features / How to get to it / Driving it / Gotchas`，补齐 `app-ready.ts` 与 `#root[inert]`），瘦身 `repo-live-probe` / `report-bug` / `pre-push-evidence`（移除过期高危清单）并同步 `tools/maintenance/README.md` 与 `docs/reference/commands.md`，文档与技能整体净减 **108 行**（`+88 / −196`）。
- **完成条件**：两把新脚本通过 Vitest 单测及 Gate 9/10/13/14/15/16、`pnpm typecheck` 5/5、`pnpm lint`、`pnpm dup` 全绿，本卡同变更归档。

## 已知与未决

- **历史 ADR 与否决边界核对**：严守 [`docs/policy.md`](../../../docs/policy.md) §二.5（冻结 Gate 13–16 词法扩容，不新增门禁）；严守 `commit-evidence.ts` `REVIEW_TRAILER` 历史兼容红线；严守硬规则 8/9/10（零读 `process.env.DSH_HOME`、不新增根级目录、不碰 `vendor/dsh`）。

## 验收标准

1. **`pnpm probe:live`（`tools/maintenance/live-probe.ts`）**：支持 `--help` / `--dry-run` / `--inspect` 离线解包与真 `e2e:dsh` 一键探针；Vitest 单测覆盖多帧 `.zstd` 解包、分段字节统计与会话目录差分。
2. **`pnpm backlog:open-bug`（`tools/maintenance/backlog-open-bug.ts`）**：只读校验 `ledger.json` 水位线、校验已注册 `classes:`、`wx` 独占建卡、原子更新 `bugs/README.md`，支持 `--dry-run`；Vitest 单测覆盖正常开卡与非法 `classes:`/`severity`/水位倒退拒绝。
3. **审查与文档净减法**：升级 `commit-adversarial-review/SKILL.md` 与 `docs/testing.md` §五、移除 `pre-push-evidence/SKILL.md` 过期高危清单、`probes/cdp/README.md` 改 4 节 `feature-map`、瘦身 `repo-live-probe` 与 `report-bug`，文档/技能净减 108 行；Gate 1–5/7–10/12–16 全绿。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | `pnpm probe:live` + `pnpm backlog:open-bug` + `tests/checks/live-probe-and-open-bug.test.ts` | 完成 | `pnpm typecheck` 5/5、`pnpm lint` 0、`pnpm dup` 0、29/29 单测、`--dry-run` & `--help` 实测 |
| S2 | 审查反口号升级 + `probes/cdp/README.md` 4 节 `feature-map` + 技能/文档净减法（`+88 / −196`，净 −108 行） | 完成 | Gate 13/14/15/16 全绿、`commit-evidence.test.ts` 历史兼容全绿 |
