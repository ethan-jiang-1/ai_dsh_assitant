---
status: 已结
opened: 2026-12-25
---

# 收口：Story E2E follow-ups（SC-02–04 + 规则补全）

> 立卡：2026-12-25 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 证据见结果

**问题与期望结果：** 上一轮 pilot 已收口（research 已定性、issue 已结、BUG-1085/1086 已修、BUG-1087/1088 排查中）。本轮把遗留项做完：剩余 Story Charter 探索、把规则写进真正的填写点、补 Story Charter 方法页与流程规则、给 J12 质量缺口开卡。

**当前情况：** `docs/testing.md` §五 已有「端到端探索与下沉」4 条；但 `_backlog/bugs/README.md` 模板与 `report-bug` skill 没有「最早可拦截层」；SC-02/03/04 未跑；J12 的 double-click single-flight 无断言。
**下一步：** 逐项见验收标准；BUG 只报不修。

## 验收标准

- SC-02 / SC-03 / SC-04 各跑一次；真 BUG 已按 report-bug 建卡（`source: e2e`，只报不修）；没找到就写「未发现」证据。
- `_backlog/bugs/README.md` 模板与 `.agents/skills/report-bug/SKILL.md` 有「最早可拦截层」。
- Story Charter 方法页 + 方法索引；`docs/testing.md` 补切片前探索 / E2E 预算只降不升 / 四条零。
- 真下沉样张，或审计里写明「无安全候选」与下一候选。
- J12 质量缺口 BUG 卡。
- `pnpm verify` 17/17。

## 已知与未决

- 历史 ADR 与否决边界核对：`docs/testing.md` 五级台阶、错误类别账本 M12、上一轮已定性 research（`_backlog/_archive/research/261225-story-e2e-exploration/`）。不新增门禁编号、在线浏览器/VLM 不进 PR 阻断门。

## 结果（2026-12-25）

### SC-02 · 两窗并发改 USER.md → PASS_CONFLICT

- 两个 Chrome profile 对同一 host，都进入「编辑原文」。
- A 保存 → USER.md 含 A 标记；B 用旧 sha 保存 → 界面「文件已被外部修改；请先载入最新内容再保存。载入最新…」，文件保留 A、无 B。
- 报告：`runtime/tmp/scratch/story-pilot/out/sc02-report.json`。

### SC-03 · 空收件箱 desk-inbox 立即试跑 → PASS

- 1 session → 1 session；toast「收件箱当前为空，未唤醒私人主理人。」；`lastSummary` / `lastTrigger.reason` = 「手动试跑（收件箱当前为空）」；第二次同样。
- 报告：`runtime/tmp/scratch/story-pilot/out/sc03-report.json`。

### SC-04 · 归档带待拍板项事项 → 归档侧 PASS；重开被 dirty seed 缺 session 挡住

- 归档前：nonArchived 2 / allPending 1 /「等你拍板」在。
- 点「办完归档」：nonArchived 1 / allPending 0 /「等你拍板」消失 / 撤销 toast 在；磁盘 status archived。
- 重开：点了已归档行（archItemClicked true）但 10s 后仍 archived；probeHome 只有 1 个 session（primary），种子事项的 `session-dirty-matter-q4` 不存在 → walk 的 `unarchiveAndOpen` 守卫 `sessionsById[sid] == null` 直接 return（seed artifact，不是产品结论）。要测重开需 seed 一个存在的 matter session。
- 报告：`runtime/tmp/scratch/story-pilot/out/sc04-report.json`。

### 其它

- 「最早可拦截层」→ `_backlog/bugs/README.md` 模板 + `report-bug` skill。
- Story Charter 方法页 → `_backlog/methods/story-charter-exploration.md` + methods README 索引。
- `docs/testing.md` §五 增加：切片前探索 / E2E 预算只降不升 / 四条零 / `source: e2e` kill criterion。
- J12 质量缺口 → BUG-1089（P2，source: e2e，M12，排查中）。
- 真下沉样张：审计结论维持「第一遍无安全候选」，下一候选 J12 cold-boot RPC 预算；首批样张 `waitForAppInteractive()` 已落地（上一轮）。
- `pnpm verify` 17/17。
