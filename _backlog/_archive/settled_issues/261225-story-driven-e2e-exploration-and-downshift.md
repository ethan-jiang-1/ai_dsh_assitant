---
status: 已结
opened: 2026-12-25
---

# 推敲：Story Charter 端到端探索与 E2E 下沉

> 立卡：2026-12-25 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 证据见正文

**问题与期望结果：** 八轮审计里 `source: e2e` 只供血过 1 张卡（还是 Agent 自建探针）；现有 J1–J12 是已知 BUG 的冻结回归，不是发现器。希望按 brief 的「探索与回归分轨」：用 Story Charter 在隔离 e2e 世界做低频探索，把新缺陷登记为 `BUG-NNN`，再把发现下沉到最便宜的确定性层，让 E2E 只留浏览器专属。

**当前情况：** 2026-12-25 跑 `pnpm e2e` 已发现 BUG-1085（J6 onboarding inert 竞态，P1，`source: e2e`）。17 道门七轮产品缺陷发现率 0；错误类别 M1–M12 九类七轮全勤。
**未决问题：** Story Charter 探索能不能找到审计漏掉的产品缺陷？哪种 charter 形式最高产？下沉后 E2E 能缩到多小？
**下一步：** 读研究题；跑 pilot 后决定是否固化。

## 已知与未决

- 历史 ADR 与否决边界核对：已读 `docs/testing.md`、`notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md`、`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`；不新增第 18 道门、在线浏览器/VLM 不进 PR 阻断门仍有效。
- 研究题：[Story Charter 端到端探索与 E2E 下沉](../research/261225-story-e2e-exploration/README.md)

## 方案与取舍

待 pilot 结果（见研究题）后填。

## 验收标准

- 至少 1 张新的可复现产品 BUG 卡（`source: e2e`，非测试自身缺陷）。
- J1–J12 的「断言 → 最低可测层」审计账本；≥1 个下沉样张（红→绿证据）。
- 探索/下沉规则落进现有 docs 或 method；不新增门禁编号。
- `pnpm verify` 绿。

## 结论（2026-12-25）

- **做现在 · pilot 完成。** SC-01 找到产品缺陷 **BUG-1088**（matters.json 损坏重启后状态 API 200 返回空账，M4，排查中）；另 3 张 E2E 门禁缺陷：**BUG-1085 / BUG-1086** 已修归档，**BUG-1087** 排查中。
- **J1–J12 下沉审计**：业务规则几乎都有更低层资产，剩余的是真浏览器接线；第一遍没找到可安全删除的 E2E 断言（宁缺毋滥）。首批样张 = `probes/cdp/app-ready.ts` 的共享 `waitForAppInteractive()`（红→绿见 BUG-1085/1086）。
- **规则落点**：`docs/testing.md` §五 新增「端到端探索与下沉」；不新增门禁编号。
- **证据**：research `261225-story-e2e-exploration`（已定性，随本卡归档）；`pnpm verify` 17/17。
- **后续（未做，另开卡）**：SC-02/03/04；J12 cold-boot RPC 预算的 host 级下沉候选；J12 double-click single-flight 只记绿无断言。
- **去向**：none（无新 note；规则进 `docs/testing.md`）。
