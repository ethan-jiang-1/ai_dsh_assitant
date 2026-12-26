---
topic: 研发态脚本杠杆、反官僚派活与审查升级（含不借项 ADR 核对）
intent: 评估 pstack 中间底座与执行态机制在本仓研发工作流中的净收益，确保做减法而非叠官僚，并钉死明确不借项
---

# M4 · 研发态脚本杠杆、反官僚派活与审查升级

> 对照来源：`pstack/_for_coding_agents/05-shape-data-and-evals/{BRIEF,delegation-and-state-schema,ideas-and-source-map}.md`
> 约束红线：冻结 Gate 13–16 文档词法扩容（[`docs/policy.md`](../../../../docs/policy.md) §二.5）；净减法优先，禁止为引入新概念而增加常驻文档体积或流程仪式。

## 一、已有强资产（不重造）

1. **高密度脚本杠杆**：`pnpm diagnose --live`、`pnpm backlog:close-bug`、`pnpm rule:enforcement`、`pnpm mistake:classes`、`pnpm probe:gates`、`pnpm gen-personas`、`pnpm docs:atlas`、`pnpm e2e:clean` 等已把大部分重复维护动作确定性化。
2. **强制层升维账本**：[`_backlog/ledgers/rule-enforcement.md`](../../../ledgers/rule-enforcement.md) 已显式吸收 pstack `correct` 铁律（无强制再翻车禁止加粗重写文档，必须升维或删除），[`_backlog/ledgers/mistake-classes.md`](../../../ledgers/mistake-classes.md) 已建 12 类错误注册表与 3 次熔断机制。
3. **Fresh-context 4 枪对抗复核**：[`.agents/skills/commit-adversarial-review/SKILL.md`](../../../../.agents/skills/commit-adversarial-review/SKILL.md) 已实现“仅喂 `git diff` + 合同 + 调用方、剥离作者理由”的独立只读复核，并由 `pre-push` + CI 的 `commit-evidence.ts` 查验 `Adversarial-Review:` trailer。

## 二、全仓源码实证缺口

### 1. 两处仍在教 Coding Agent 徒手跑确定性活的技能（违背 `build-the-lever`）

1. **[`repo-live-probe/SKILL.md`](../../../../.agents/skills/repo-live-probe/SKILL.md) `:20-53`**：至今仍要求 Agent 手动串联 6 步 shell + `find > sessions-before.txt` + `comm -13` + `zstd -dc` + 内联 `python3 -c` 解包统计，与已经脚本化的 `dev-tab-diagnose`（`pnpm diagnose --live`）形成鲜明对比。
2. **[`report-bug/SKILL.md`](../../../../.agents/skills/report-bug/SKILL.md)**：关卡已有 [`tools/maintenance/backlog-close-bug.ts`](../../../../tools/maintenance/backlog-close-bug.ts) 一键完成，但开卡仍需 Agent 手改 `_backlog/bugs/README.md` 的 `Next BUG ID`、`已分配到`、活跃表行和模板骨架（易出现编号/索引错漏）。

### 2. 审查与多代理协作的“口号化与仪式膨胀”风险

- **无 `Dropped` / `unproven` 与反口号约束**：`commit-adversarial-review/SKILL.md` 当前只要求写 PASS/FAIL 与抓到的缺陷；未要求公开列出调查后剔除的 **`Dropped` 风险及原因**（把推翻权交回人类），也未要求无法复现时诚实标 **`unproven`**，且 `Adversarial-Review:` trailer 容易沦为“4 枪已过”的口号表演——缺少 pstack 的**“改变了哪一个具体决策 / 否掉了哪条具体风险”**审计要求。
- **同厂商复核局限未显式标出**：本仓默认派同模型家族 `research` 子代理做对抗复核，缺少跨厂商复核指引或降级时在 `Attention` 明标同厂商盲区（`reviewed by <model>`）。
- **缺少子代理反官僚制衡**：本仓拥有 14 条硬规则、16 门禁、12 份 `_backlog/methods/*`、12 个 `.agents/skills/*` 与 3 个 commit trailers，却没有一条等价于 `worker.md` 的“**kickoff 写明的 bar 就是全部 bar，严禁子代理私自加 gate / 问可逆工程选择**”条款。
- **浏览器冷启动与排障知识分散**：`#root[inert]`、macOS `NSOpenPanel` 冻结选择器、`/dsh/` 前缀反代、`runtime/e2e` 边界等操作踩坑分散在 `docs/testing.md`、`dev-startup`、`dev-tab-diagnose`、`probes/cdp/README.md` 4 处，缺一份 4 节紧凑 `feature-map`（`Sub-features / How to get to it / Driving it / Gotchas`）。
- **顺手已修一处过期路径**：[`_backlog/methods/bug-to-fix.md`](../../../methods/bug-to-fix.md) `:29` 曾残留已退役的 `packages/cabinet-core/src/`，本次已当场更正为 `packages/dsh-smart-assistant/src/core/`。

## 三、明确**不借鉴**清单（ADR 三步核对结果）

| `05-shape-data-and-evals` 条款 | 裁决 | 依据与重启条件 |
|---|---|---|
| **外部 Eval 框架 / `fast-check` / Zod 依赖** | **不借** | 硬规则 8 + [`2026-11-29` 否决 Note](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)；保持核心零重包 |
| **TLA+ / `statechart` 形式验证** | **不借** | [`_backlog/triggers.md`](../../../triggers.md) 已设明确触发条件（R8 起连续 3 轮 M7 仍居首位且现有棘轮不收敛才重议） |
| **完全取消纸面规划 / 过夜无人 `hillclimb` 自动提交** | **不借** | 本仓涉及安全隔离、多文件状态机与强人类产品品味，硬规则 6/12/14 要求先立卡、静默无自找授权、人工确认方向；仅吸收其局部“冻结谓词 + 单假设回滚”纪律 |
| **为 `decisions.tsv` 再造新门禁或强制每任务必写** | **不借** | [`docs/policy.md`](../../../../docs/policy.md) §二.5 冻结 Gate 13–16 词法扩容；小切片沿用现有 `## 切片台账`，仅在多轮探索/调优冲刺时按需把只追加 TSV 放进 `runtime/tmp/` 或研究目录，绝不强加给每个小 PR |
| **照搬 24 条命名原则清单进 `AGENTS.md`** | **不借** | 避免稀释常驻 `AGENTS.md` 入口链；仅吸收“引用原则必须写出改变了哪一个具体决策”的反口号审计法 |

## 四、两套互斥设计形状比对（研发态改法）

| 维度 | 方案 A：两把刚需脚本 + 原地升级既有技能并净删废话（推荐） | 方案 B：新增 `worker.md` / `verify-cabinet` / `decisions-tsv` / `arena` 多套新技能 |
|---|---|---|
| **脚本杠杆** | 新增 `tools/maintenance/live-probe.ts`（`pnpm probe:live`，替代 `repo-live-probe` 6 步手敲 shell）与 `tools/maintenance/backlog-open-bug.ts`（`pnpm backlog:open-bug`，与 `backlog-close-bug` 配对） | 只改文档，不补脚本 |
| **技能与流程** | **零新增常驻规则**：就地把 `Dropped`/`unproven`/“改变了哪个决定”/跨厂商局限写进 `commit-adversarial-review/SKILL.md`；把 5 放 3 删 + 反官僚 4 条压成 8 行嵌入派活/子代理指引；把 `probes/cdp/README.md` 重排为 4 节 `feature-map` 并删除其余文档里的重复踩坑段落 | 再新建 3–4 个 `.agents/skills/` 与 `_backlog/methods/` 文件 |
| **取舍评估** | 真正做到“确定性进脚本、文档净减法、审查防表演”，且零触碰 Gate 13–16 冻结红线 | 在已有 12 个 skill + 12 个 method 上继续叠新文件，反而制造 pstack 反对的流程官僚 |

## 五、Promote 判据与止损线

- **Promote 建议**：将方案 A（`pnpm probe:live` + `pnpm backlog:open-bug` + `commit-adversarial-review` 升级 + `probes/cdp/README.md` 4 节 `feature-map` 整合）打包为 1 张轻量研发底座 issue，排在 M3/M1 之后执行。
- **止损判据**：任何研发态改动必须附“同步删减了哪些重复散文/手工步骤”；做不到净减就不合入。

## 五、实现级深研与排雷记录（2026-12-26）

1. **两把新脚本的门禁零冲突规格（Gate 6/9/10/15）**：
   - `tools/maintenance/live-probe.ts`（`pnpm probe:live`，~140 行）：复现 `tools/dev/e2e-world.ts`（零读 `process.env.DSH_HOME`，过 Gate 9）、`scratchDir('live-probe')`（过 Gate 10）与 `probes/diagnose/diagnose-core.ts` 的纯 Node 多帧 zstd 解码（免外部 `zstd`/`python3`，零 `pnpm dup`），可净删 `repo-live-probe/SKILL.md` 33 行手工 shell/python。
   - `tools/maintenance/backlog-open-bug.ts`（`pnpm backlog:open-bug`，~160 行）：复用 `bug-card.ts` + `parseBacklogArchiveLedger`（只读校验不写 `ledger.json`）+ `readRegistry`，强制 `classes:` 非空（满足 `id > 1013` 的 `mistake:classes` 水位线）并 `{ flag: 'wx' }` 独占建卡 + 原子更新 `bugs/README.md`。
2. **`commit-evidence.ts` 历史兼容红线**：
   - `REVIEW_TRAILER = /^Adversarial-Review:\s*\S.*$/mu` 须保持兼容，**绝不可对 `>= 2026-12-24` 既有历史提交倒追收紧正则**；仅升级 `commit-adversarial-review/SKILL.md` 报告格式（`Attention` / `Dropped` / `Unproven` / `Decision Changed`）与 `commit-evidence.ts:100` 提示文案。
   - 顺手查出 `.agents/skills/pre-push-evidence/SKILL.md:85` 持有一份过期的高危面清单，删除后单指 `commit-adversarial-review` 即可同步消漂移。
3. **可量化的净减法账本**：将 `probes/cdp/README.md` 升格为 4 节 `feature-map`（+36 行）并补齐其缺失的 `app-ready.ts` / `#root[inert]` 踩坑，同时从 9 份技能/文档删除重复段落，**全范围净减约 218 行**（+47 / −265）。
