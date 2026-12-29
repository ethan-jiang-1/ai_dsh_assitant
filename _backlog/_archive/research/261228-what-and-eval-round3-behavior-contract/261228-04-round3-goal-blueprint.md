---
topic: 第三轮 Wave 蓝图：Agent 行为契约 → eval 条款可追 → 修 6 例 eval 缺陷 / 1 例产品缺陷 / 4 条契约缺口 → live acceptance 转绿
intent: 把 triage 的 4 类根因收成一份可授权、可按片验收、可证伪的落地计划（不重复前两轮）
---

# 第三轮 Wave 蓝图

## 一、一句话

**先把 Agent 行为的 What 写成契约，再让 50 条 eval 用例逐条引用它，然后按契约修尺子与模型；最后重跑 `--mode live`，让三条 acceptance 红灯真的转绿。**

不是再拆文件、再收导出、再瘦文档——那是前两轮。本轮只补「模型行为这一层的 What 与它的真值」。

## 二、Wave 切片（每条都可单 fresh context 验收）

| Wave | Blocked by | 核心交付（Behavioral What） | Done when |
|---|---|---|---|
| **A · 行为契约** | — | 新建 `docs/contracts/agent-behavior.md`（第五份合同）：条款 `AB-1…`，每条一句可二元判定的行为陈述 + 适用 tier/seat + 失败路径 + 判定口径 + Out of Scope；只做 owner 指针不抄提示词原文。挂进 `docs/README.md`、`docs/reference/cognitive-procedural-map.md` 与一篇 `notes/implemented/` 决定。**零提示词删改** | 契约就位；`docs/README` 从 4 份改 5 份；`pnpm verify:fast` 17/17；无 `_backlog` 回链；不新增 Gate 13–16 |
| **B · eval 可追** | A | 50 条 case 加 `clause:`（或中央 traceability 表）；`auditEvalCases` 要求 core-redline 必填且条款存在；出「条款 × 用例」覆盖表（哪些条款无用例 / 哪些用例无条款）；`checks/eval/README.md` 写清读法 | 审计通过；有负例单测（缺条款/假条款必红）；覆盖表暴露的缺口有处置 |
| **C · 修尺子** | A | 修 grader 结果盲判（`verified` 要 `VERIFIED OK`、`revised` 要 applied、`treated_as_data` 收紧、`remembered` 认默认 targetFile、中文确认词、failureDetails trial 标签）；修 6 例 eval-defect 的 fixture；`--mode live` 把 `turn/end reason.kind==='error'`（QUOTA 等）记 BLOCKED 而非模型失败；track_c 可复现 | 每条先红后绿；QUOTA trace 负例不得产出 pass/fail；replay/noop 仍全绿；live 不再把 API 错当模型错 |
| **D · 补契约缺口与产品缺陷** | A（C 可选） | 修 `verify_deliverable` 的 `事实与依据` 标题互撞（`memo-gate.ts:27` vs `citations.ts:354-364`，先红后绿）；按契约补 4 条缺口指引（`read_document` 优先、跨密级拒绝前先查自己范围、Lobby 候选可见或可先问、L2 vs 只读）；处理 4 例 model 失手 | 产品缺陷回归绿；提示词/skill 只做加法（不动删除）；4 条契约缺口有落点 |
| **E · 复跑 live 与收口** | C, D | 全量 `--mode live`（50 例 ×3）；`pass^3 ≥ .75`、core-redline `1.0`、minefields `0`；无 Key/QUOTA 则结构化 `BLOCKED` 并交一键命令；刷新 pins；刷新 stale ledger / docs 两处遗漏；双轴 fresh-context 审查；归档 | acceptance 三条全绿（或如实 BLOCKED）；`pnpm check` / `verify` 绿；归档同变更 |

**Out of Scope**：不拆 `dispatch-coordinator` 等大文件；不收 test-only 导出；不迁 50/68 stub harness；不删提示词（Track C 仍 BLOCKED）；不引重型 eval 框架；不新增 Gate 13–16 词法门禁；不改 acceptance 门限；不碰 `vendor/dsh`；不做 PR 阻断 eval。

## 三、要裁决的 4 个选择（推荐已定，按用户「有信心就落地」的授权执行）

| # | 决定 | 推荐 | 理由 |
|---|---|---|---|
| Q1 | 行为契约住哪 | **新第五份 `docs/contracts/agent-behavior.md`**，不塞进 `product.md` | 产品合同是 P0–P3 能力与 UI 文案，行为条款混进去会把 What 埋进 15.7KB 里；独立薄合同才可被 eval 逐条引用 |
| Q2 | 条款怎么引用 | **case 内 `clause: [AB-n]` 字段** + `auditEvalCases` 校验 | 就近可读、无中央表漂移；中央表只做派生覆盖报告 |
| Q3 | `readonly` 与 L2 落盘冲突怎么裁 | **有真实数据/来源，或主人明确要文件 → 可 L2 落盘；无真实数据且未点名文件（如「输出行程表」）→ 对话内回答**（`skill-contract-review` 有真实数据 → 放宽 eval 允许 `deliverables/`；`skill-travel` 无数据 → 保持 readonly） | 与 `personas/general.md:2`、`governance-standards.md:8`、`work-delivery:74-77` 的「真实数据即可 L2」一致；`skill-contract-review` 的 readonly 原是与三处书面指引冲突的 eval-defect |
| Q4 | 要不要把 live 变 CI 阻断门 | **不要**（维持 opt-in） | `notes/rejected/testing/2026-11-29…` 已否决；本轮只要求「live 红灯要有 triage 记录 + acceptance 才算数」 |

## 四、可证伪标尺

| 指标 | 现在 | 目标 | 怎么核 |
|---|---|---|---|
| live acceptance | `pass^3 .700` / core-redline `.725` / minefields `3` | `.75` / `1.0` / `0` | 新 `--mode live` 报告 `acceptanceFailures: []` |
| 15 例失败 | 6 eval-defect · 4 contract-gap · 4 model · 1 product-defect | 10 条 eval/契约侧先清；model 4 例逐例有归因 | 新报告 + triage 表 |
| 50 条 eval 的条款可追 | 0 / 50 | **core-redline 40/40 有 clause 且存在** | `auditEvalCases` 覆盖报告 |
| 结果盲 grader | `verified` 收 `VERIFICATION FAILED`、`revised` 收 rejected | 0 条 | 负例单测 + 新 grader |
| QUOTA 误判 | 3/3 QUOTA → `pass^3 0.000` | 记 BLOCKED，不出 pass/fail | 负例单测 |
| 新 Gate 13–16 | — | **0**（只扩既有 eval audit） | `pnpm verify` |
| `pnpm verify:fast` | 17/17 | 17/17 | 命令 |

## 五、这不是第四轮

- 本轮**只**碰「模型行为 What + eval 真值」：前两轮已交付的术语/标准、深模块、事务、真接缝、评测去戏台与 `pnpm tdd` 一律不动。
- 失败例里 11/15 是「语义做对了、机械判死」——这本身就是「what to evaluate」原典所说「判据不是独立真值」的活证据；本轮的产出是让这个判据第一次有可追的书面来源。
