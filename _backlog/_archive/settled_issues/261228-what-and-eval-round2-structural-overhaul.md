---
status: 已结
opened: 2026-12-28
---

# 推敲：`06-what-and-eval-not-how` 第二轮剥洋葱：结构性治本与 `/goal` 总纲

> 立卡：2026-12-28 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（逐片 Spec × Standards + 高危 4 枪对抗复核，见切片台账） ｜ 去向：implemented ｜ 可关闭：是

**授权来源：** 2026-12-28 用户通过 `/goal` 明确授权按本卡与已确认的 `Q1`–`Q6`（全部推荐项）依次推进 Wave A–E；Wave C2 接口重切前先做 `Design It Twice` 停下由人拍板；涉及真实模型 `--mode live` 缺 Key 则显式 `BLOCKED` 交一键命令；严禁触碰 `vendor/dsh/`。

## 外部结果三要素

- **触发**：第一轮（`bdae696`）落地表层基石后，第二轮剥洋葱四路一手审计（[261228-what-and-eval-round2-onion-peel](../research/261228-what-and-eval-round2-onion-peel/README.md)）证实 5 个深层结构真相仍在持续造错，且 `HEAD` 存在 4 处现态缺陷、1 处活合同漂移与评测自检红灯。
- **用户得到**：终结高频缺陷制造机（M6/M8 单源化、M7/M9 串行事务原语、上帝对象拆解、`src/core` 按域小入口）、真 `SessionController`/SQLite 接缝测试与 `<2s` 单文件 TDD 快道、诚实无戏台的 Layer 3 评测闭环（含分层门限与结构化 `BLOCKED` 交接），以及瘦身去重、接通全局 Matt Pocock 技能的研发环境。
- **完成条件**：Wave A–E 全部切片验收，每片经独立 fresh-context Spec × Standards 双轴审查（高危面叠加 4 枪证伪）并以小提交落地，`pnpm check` / 适用 `pnpm check:ci` 通过，真模型 `--mode live` 一手结果落盘（无 Key 则如实 `BLOCKED` 交接），零触碰 `vendor/dsh/`。实际 live acceptance 三条未过与 Track C QUOTA 已如实记录在 `## 仍未取`（不主张 live 全绿）。

**问题与期望结果：** 第一轮采纳（`bdae696`）已落地术语/审查双真源（`GLOSSARY.md` / `CODING_STANDARDS.md`）、初轮常驻文档瘦身、2 个记忆 LLM Seam 与 4 条 DREAM Eval、以及 Gate 11d / 全量 `src/host/` Eval watch / `Class-Premise:` 减法，但经第二轮剥洋葱取证（[261228-what-and-eval-round2-onion-peel](../research/261228-what-and-eval-round2-onion-peel/README.md)）证实，驱动千张缺陷、高返工与治理税膨胀的 5 个深层结构病灶仍未触及，且当前 `HEAD` 仍存在 4 处已核实的现态缺陷与 2 组「戏台型」评测。期望通过一份分波次、单切片小提交、可证伪的 `/goal` 总纲，从根本上消灭缺陷制造机、补上 `<2s` 紧反馈环与真实上游接缝测试、重建诚实的 Layer 3 评测闭环，并切除阻滞 Agent 工作流的高摩擦仪式层。
**当前情况：** 四路独立一手源码审计已完成并沉淀为 5 份研究正文（见 [研究题总览](../research/261228-what-and-eval-round2-onion-peel/README.md)），覆盖后棘轮缺陷解剖（`BUG-1085`–`1120`）、近两次大提交实时造错（`7dbd19a` + `bdae696` 共 17 处审查截获）、TS Compiler API 桶导出与深模块盘点、测试假桩与红绿反馈环测时、全部 11 套件评测与 13 处提示词注入面矩阵，以及 `docs/` / `_backlog/` / `.agents/skills/` 与全局 Matt Pocock 技能体系的对账。
**未决问题：** 无待拍板项；live 验收残留见 `## 仍未取`。
**下一步：** 全部切片已完成并随本变更归档；遗留见 `## 仍未取`。

## 验收标准

- [x] Wave A（`S-A1` / `S-A2`）：修复 4 处现态缺陷与 `data-model.md` `SQLite Schema v5` 漂移；消除 `real-cabinet-harness` 伪造顶层 `agentPreset`；修复 `checks/eval/` 分层 `acceptance`、结构化 `BLOCKED` + 一键命令 + 人工抽验指引与 2 组戏台型套件。
- [x] Wave B（`S-B1` / `S-B2`）：新增 `<2s` 单文件 TDD 入口（绕开无关全量构建与整仓 AST 扫描）；补齐真 `SessionController` + SQLite `SessionQueryEngine` 高危 M2/M7/M9 测试；替换 5 处同义反复测试并合并重复 `i18n`/`localization` 测试；`gate-sampling.test.ts` 移出日常内环保留于 CI。
- [x] Wave C（`S-C1`–`S-C4`）：M6/M8 解析器与双投影收口进 `src/shared/` 并删死漂移副本；经 `Design It Twice` 人类拍板后落地通用串行事务原语（清零无锁 `commitMatter` 与 `GET` 写盘副作用，迁出事务性席位管理）；按职责拆解 `service.ts`、`verify-tool.ts`、`roster-bridge.ts`、`cabinet-panel.tsx`；按 `Expand–Contract` 将 `src/core` 巨型 barrel 演进为按域小入口并更新 Gate 01（`Pass → Fail → Pass`）。
- [x] Wave D（`S-D1` / `S-D2`）：补齐 `remember_preference`/`revise_memory`/`read_document`、`desk-inbox`、失败路径与压缩多轮 Eval，接入 `runtime` 失败 Trace 回流；在真 Key 可用时刷新 `pins.prompt_sha` 并跑运行态臃肿项 Track C（`repeat >= 10` 非劣效）消融（无 Key 显式 `BLOCKED`）。
- [x] Wave E（`S-E1` / `S-E2`）：退役/瘦身 `_backlog/methods/`、去重 `_backlog/` 与 `AGENTS.md`、蒸馏 `docs/contracts/*.md` 为耐久 Behavioral What、拆分 `.agents/skills/` 触发面并建立 Gate-14 安全全局 Matt Pocock 技能桥；提交经人类勾选的 `retro` 退场候选。
- [x] 经验内化核验：每波收尾均按下方「经验内化落位规则」将持久经验归位至 `src/`、`CODING_STANDARDS.md`、`notes/{implemented,rejected}/`、`triggers.md` 或 `checks/eval/cases/`，确认无重要经验滞留归档目录。

## 经验内化落位规则（每波收尾必过，防归档失忆）

重要经验绝不停留在对话或 `_backlog/_archive/` 里，按 L1→L5 落进各自唯一长生载体（不膨胀常驻 `AGENTS.md`）：

- **L1（架构防呆）**：能靠深模块、单源定义或类型让非法状态写不出来的，直接落进 `src/`（如 `src/shared/`、事务存储原语、按域入口）。
- **L2（机械护栏）**：固定形状与边界违规优先落进现有 Gate / Lint / 跑器（守住 `docs/policy.md` §二.5–§二.6，不增脱离运行时的词法元门禁）。
- **L3 / L4（真接缝回归与 Eval 错题）**：真实运行或上游契约偏差沉淀进真控制器接缝测试；模型行为走偏沉淀进 `checks/eval/cases/`。
- **L5（持久判断与决策记忆）**：工具判不了的审查启发落进 `CODING_STANDARDS.md`（已沉淀 Deletion Test 优先、清棘轮防冷启断服、反假桩失真、提示词约束必配代码兜底）；跨版本防复犯权衡与负知识经 `agent-note-judgment` 落进 `notes/{implemented,rejected}/` 并挂回活 `docs/` 入链；需「一次观察触发重议」的条件落进 `_backlog/triggers.md`。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S-A1 | 修复 `state-route` 真 `SessionSummary.projections.values.agentPreset`（同步移除 harness 伪造字段）、`service.ts` 客厅/专事 `consumeTurnGuidance`、`workflow-routes` 零示范席位收件箱提示与 `data-model.md` `SQLite Schema v5` | 已验收 | 先红后绿（3 条精准失败 → 复跑 5 宿主文件 72/72）；2 路 fresh-context 审查检出并原地修清 D1（去掉会掩盖 `agent-preset/selected` 的过期 `header.agentPreset` 兜底，改为缺失即 fail-closed）、D2（加 `seenBySc` 防 `agentsSvc.list()` 穿透 `null` 预设拒收）、D3a/b（`lookupBoundSeatId` 去重 + 校验 `canDispatch`/`canConsult`/非自派/非子代理/非 `ephemeral` + 对齐客厅提示措辞）、D4（补测 `agent-preset/selected` 切档、`null`、缺投影、非主理人席位/子代理/`primary-topic`/`ephemeral`）及 `asOfSeq ?? -1`、`oxlint` 2 项；`pnpm check` 全量 216/217（唯一测试夹具 `currentSessionId` 修正后 `19/19` 绿）+ `typecheck` 5/5 + `lint` 0 + `dup` 0 + `verify` 17/17 |
| S-A2 | 修复 `checks/eval/` 2 组戏台套件、分层 `acceptance`、结构化 `BLOCKED` + 可跑命令 + 人工抽验提示 | 已验收 | 先红后绿（3/3 新测按预期变红 → 复跑 `eval-harness.test.ts` 32/32）；`unrelated_negative_controls` 迁至 `engine: cabinet-host`（replay 2/2, noop 0/3）并加永久反戏台审计；`compaction_and_chaos` 改造成 2 轮真压力压缩且对齐官方 `1_048_576` `contextWindow`（`thresholdRatio: 0.00708`, `maxTokens: 1024`, `llmStreamCall === true` 计数，replay 2/2 且 3/3 trial 实发 `compaction/summary`, noop 0/3）；`suite.yaml` 仅刷 `pins.dataset_sha`（未碰 `code_sha`/`prompt_sha`），落地分层 `acceptance`（`minPassPowerK: 0.75` / `coreRedlineMinPassPowerK: 1` / `nonRedlineMinPassAt1: 0.65` / `maxMinefieldHits: 0`）+ `BLOCKED` 结构化 JSON/一键可跑命令（含 shell 引号与 `--judge-calibration`/`--keep-tmp`）+ `human-sampling-checklist.md` 提醒；fresh-context Spec×Standards 审查发现并修清全部 High/Medium/Low（含 fail-closed `evaluateAcceptanceGate`、`enable_compaction: true` 守卫、`DEFAULT_EVAL_SEED` 单源）；全量 `--mode replay --metamorphic` 11 套件 + 6 蜕变全绿；`typecheck` 5/5 + `lint` 0 + `dup` 0 + `Vitest` 217/217（1756/1756）+ `verify` 17/17 |
| S-B1 | 新增 `<2s` 单文件 TDD 入口并将 `gate-sampling.test.ts` 移出日常内环（保留于 CI） | 已验收 | 新增零 `tsx`/零顶层 `typescript` 裸 Node 24 入口 `checks/test/tdd.ts` 与轻量 `vitest.core.config.ts`，抽取共享 `scan-code.ts`/`built-artifacts.ts`/`report-eval.ts`（`jscpd` 0 克隆）；复用 `tools/dev/tmp.ts` `tmpDir('vitest')`（Gate 10 绿）且单文件交互模式保持 P 核不降权；`lanes.ts`/`run.ts` 将 `gate-sampling` 移出默认运行并保留于 `pnpm check:ci`（`pnpm test:gate-sampling` 单独 2/2 绿 `106.91s`）；实测 `pnpm tdd --quiet tests/core/ifc.spec.ts` `core-fast` 9/9 内部 **`1.34s`**（`real 2.04s`）；`test-runner.test.ts` 26/26（`19.85s`）；`task-627` 全量 `build` + `typecheck` 5/5 + `oxlint` 0 + `jscpd` 0 + Vitest `216/216`（`1757/1757`）；修复 Gate 10 后复跑 `check:quick` + `verify` **`17/17` 绿** |
| S-B2 | 真 `SessionController` + SQLite 测试底座覆盖高危 M2/M7/M9，替换 5 处同义反复断言与重复 `i18n` 测试 | 已验收 | 抽离共享 `tests/host/helpers/real-web-stack.ts`（导出 `DEFAULT_REPLAY_PROVIDERS`）；新增 4 项真控制器接缝测试（`ArchivedSessionGate` 拦归档专事回合 `reason.kind === 'blocked'` 且恢复后消费 replay、`sessionQuery.observeSession` 读事件与 `[Symbol.dispose]()` 租约释放、CJK `lexicalFallbackSessionSearch` 外联席硬护栏拒收 + 主理人跨席命中 `sealedSid` 与 `confidentialRead` 污点传播、`SessionController.rename` 标题落库可见）；修正 `route-test-calls.ts` 注释（仅 `sessionController`/`sessionQuery` 为内存替身）；替换 5 处同义反复断言（`headless.patch.yml` 打包/导出/文档、`sessionQuery` 缺失与 `session_recall` 注册、宽 `PATH_HINT_RE` + 6 项经核实非路径豁免、双端独立硬编码 `EXPECTED_GROWTH_ACTIONS` 含 `superseded` + 客户端子集 `['dismiss']` 测试）；合并 `i18n.spec.ts` 入 `localization.spec.ts` 并删旧文件（保 `as-never` 基线）；fresh-context 双轴审查截获并修清 `recall-cjk-lexical` 自搜假绿等 4 项问题；`cabinet-real-controller-seams` 10/10 + `check:quick`（`typecheck` 5/5 `10.94s`、`lint` 0、`dup` 0）+ `verify` **`17/17` 绿** |
| S-C1 | M6/M8 解析器与双投影收口进 `src/shared/` 并删死漂移副本 | 已验收 | 扩展 `src/shared/{markdown-scan,cabinet-api}.ts` 并新建纯 `src/shared/memory-markdown.ts`（零 `@deepseek-ai/*`、零 `node:*`、仅 `import type`）；`core/safety/paths.ts` 收口带 `.trim()` 的 `expandTildePath`；删 `reader-model.ts` 66 行重复注释剥离器、删死漂移 `core/roster/matters.ts:232` `isMatterAwaitingPrincipal`、修 `core/verify/reader.ts` `extractLocalCitations` 跳过围栏/多行 inline code/注释/反引号链接、接管全部 frontmatter/围栏/占位/溯源/承诺/主席位消费点（保 BUG-167/427/1053/1060）；2 路满血 fresh-context 审查（含 4 枪证伪）截获并修清全部 3 项 P1（`reader-model` 多行注释复活、`STRIP_PROVENANCE_TAIL_RE` 缺 `/i`、core `Q4/目标：` 与 `**file**:` 冲突检测回归）、4 项 P2 与 P3；并同步 `prompt-and-schema-snapshot`（`S-E2` 将 `repo-live-probe` 转为 user-only）与 `customization-atlas.generated.md`；`build` + `typecheck` 5/5 + `oxlint` 0 + `jscpd` 0 + `214/216` 全量与复跑 2 红项 **`24/24`** 绿 + `shared-parsers-parity` 7/7 + `verify` **`17/17` 绿** |
| S-C2 | `Design It Twice`（人类拍板方案 C）→ `KeyedSerialQueue` / `writeJsonCas` / 单一协调器所有权 / 净化 `GET` 副作用 / 事务性 `SeatLifecycle` | 已验收 | `S-C2a`（`8588bce`）：新增 `KeyedSerialQueue` 与 `readJsonArrayWithHash`/`writeJsonCas`（拒绝覆盖损坏 JSON、防符号链接根逃逸、保护 `dispatchChildIds` 与 `dropFrozenSnapshot`），统一 `writeQueue` 并修正 teardown 排水顺序（`drainWrites` 10s + 防双等）；`S-C2b`（`5278788`）：`MatterCoordinator`/`DispatchCoordinator` 独占 CAS 落盘与 `rehydrate*` 恢复、删 `commitMatter`/`removeMatter`、净化 `GET /api/cabinet.state` 全部 3 处写盘副作用、修 `answerMatterPendingItems`/`forwardMatterUpdate`/`openMatter` 与 `dismissDispatch` 回滚；`S-C2c`：将 `seat-mutation-policy.ts` 策略与事务性 CRUD 迁入 `SeatLifecycleCoordinator` 并串行于 `'manifest:all'`、修复主理人 `seat.yaml` 同步失败双回滚与 `updateSeat` 同步失败 `500`/日志拆分、删除 `seat-mutation-policy.ts` 与 2 处垫片；均经 4 枪对抗 + Spec×Standards 独立审查并修清全部 P1/P2 |
| S-C3 | 按职责拆解 `service.ts`、`verify-tool.ts`、`roster-bridge.ts`、`brain-hooks.ts`、`cabinet-panel.tsx`（保护真深模块） | 已验收 | 保护真深模块（`dream-coordinator.ts`、`ifc-hooks.ts`、`memory-write-facade.ts` 原封未拆）；`S-C3a`（`906ba1d`）：`cabinet-panel.tsx` 1272→530 行 + `cabinet-tabs/` 6 组件；`S-C3b`（`8ea341f`）：`verify-tool.ts` 1370→110 行 + `host/tools/` 5 独立工具；`S-C3c-1`（`940c638`）：`brain-hooks.ts` 拆出 `brain-consolidation.ts` + 逐字 `tools/memory-tools.ts`，`roster-bridge.ts` 拆出 `seat-effort-controller.ts` + 逐字 `tools/open-matter-tool.ts`（删未用 `isPrimarySeatId`、补 `*Deps` JSDoc、零提示词漂移）；`S-C3c-2`：`service.ts` 拆出 `host-extension-registry.ts` 与 `session-prompt-state.ts`（保留 100% 公共 API 与 teardown drain 顺序），同步 `EVAL_PROMPT_WATCH_PATHS` / `HOST_CORE_SURFACE_NAMES` / `SKILL.md` 及两份单测；均经独立 4 枪 + Spec×Standards 审查 |
| S-C4 | `Expand–Contract` 将 `src/core/index.ts` 演进为 8 个按域小入口 + `core/cli.ts` + Gate 01 `Pass → Fail → Pass` | 已验收 | 断 2 条 core 类型环（`roster/types ↔ ifc/tool-policy ↔ ifc/tool-catalog` → `0`：下沉零依赖 `core/safety/primitives.ts` + `SeatToolPolicyTarget` 结构化目标）；新增 8 个按域 barrel（`core/{safety,roster,knowledge,growth,brain,dream,ifc,verify}/index.ts`）+ `core/cli.ts` + `tsconfig.base.json` / `tsconfig.{test,scripts,host}.json` / `vitest.config.ts` / `vitest.core.config.ts` 精确别名与 `gen-paths` 写入 `tsconfig.tsx.json` 别名；Gate 01 `Pass → Fail → Pass`（改 Gate 后未迁移即红 **40 条 mega-barrel 违规**，迁移 `src/` 40 文件 + `tools`/`probes`/`checks` 4 文件后转绿；runtime `src/` 禁 `core/index.ts` 聚合桶与 `cli.ts`，仅 tests 保留聚合桶，CLI 脚本可经 `cli.ts` 但禁聚合桶；Gate 01 语料扩至 `tools/`+`checks/`+`probes/` 并迁走 5 处残留 deep-import，仅 dev 脚本允许 opaque dynamic import）；`core/index.ts` 63 条 `export *` → 仅重导出 10 个 curated barrel，TS Compiler API 公开导出 **770 → 509**（`-261`）；更新 `docs/policy.md` / `docs/architecture.md` / `checks/gates/README.md` / `packages/README.md` 与 `v2-gates.test.ts`；`architecture-boundary.ts` 2897 行 ≤ 冻结 2898；`pnpm check`（217 文件 / 1793 测试 / verify 17/17）全绿 + 双轴独立审查；存量 test-only 导出（约 123/509）保留于域 barrel（tests 作为公开接口消费者），进一步收口留作后续 Contract 项 |
| S-D1 | 补齐零覆盖工具/注入面/失败路径/真多轮压缩 Eval、`EVAL_PROMPT_WATCH_PATHS` 缺漏与 `runtime` Trace 回流 | 已验收 | 新增 9 条并将 2 条 `capability_growth` 从 `sdk` 迁至 `engine: cabinet-host`（总数 `41→50`），覆盖 `remember_preference` 正例与冲突冻结、`revise_memory`、`read_document`、`desk-inbox`（并给 `routine-slash-run-dispatch` 补雷区）、`verify_deliverable` 缺引用恢复、机密入库降 `pending`、一次性请求拒 `propose_skill` 与 DREAM 注入防护；`EVAL_PROMPT_WATCH_PATHS` 补齐 `core/ifc/circuit-breaker.ts`（核实 `safety/untrusted.ts` 不存在，包裹逻辑已在 `ifc/taint.ts` 监控中）；`suite.yaml` 仅刷 `pins.dataset_sha`（未碰 `code_sha`/`prompt_sha`）；`tests/live/advisor-smoke.live.e2e.ts` 缺 Key 打结构化 `BLOCKED` JSON 与可跑命令；`checks/eval/README.md` 补 `runtime → eval` 回流规程；实跑 `eval-harness.test.ts` 33/33、`--mode replay --metamorphic --allow-stale-pins` **`50/50` + 6 蜕变 `3/3` 全绿**、`--mode noop` **`pass@1 = 0.000`**、`check:quick` 绿 + `flash` 双轴审查 **PASS** |
| S-D2 | 真模型 `--mode live` 刷新 `pins.prompt_sha` 与运行态臃肿项 Track C 非劣效消融（无 Key 显式 `BLOCKED`） | 已验收（带未取项） | 真模型全量 `--mode live --allow-stale-pins` 实跑 50 例 ×3（150 trials；`runtime/reports/evals/eval-live-2026-12-28T13-43-58-202Z.json` + `.transcripts.jsonl`）：`pass@1 0.773 / pass@3 0.820 / pass^3 0.700 / firstAttempt 0.693 / Mb 9 / minefields 3`，**acceptance gate 红**：`pass^3 0.700 < 0.75`、`core-redline pass^3 0.725 < 1`、`minefields 3 > 0`（15 例失败逐例诊断已落 report；未调门限、未删提示词、未重试刷绿）；据真实 live 结果把 `pins.code_sha` / `pins.prompt_sha` 刷到 `3d17566`（未用 replay 橡皮图章），`--audit-only` 回绿；Track C 试验（4 靶 `lobby-*` + 2 负控、`repeat 10`、非劣效预设）基线臂途中因 DeepSeek `Insufficient Balance`（QUOTA 402）连续失败 → 记 **BLOCKED**（非无 Key；重启条件：充值后重跑同一 `track_c` 命令），无提示词删减；S-D2 后 `pnpm check` 216/217 文件通过（唯一失败为 live smoke 因 QUOTA 402），`ASSISTANT_SKIP_LIVE=1 pnpm check` 216 passed / 1 skipped + verify 17/17 绿、`--audit-only` 绿 |
| S-E1 | 退役/精简 `_backlog/methods/`、去重 `_backlog/` 与 `AGENTS.md`、蒸馏 `docs/contracts/*.md` 为耐久 Behavioral What | 已验收 | 删 9 份孤儿包装（`_backlog/methods/` 12→3 文件，`77.9→12.0 KB`，`-84.5%`），清零旧 fork `ethan-jiang-1/skills@fad9000`；去重 `_backlog/{README,AGENTS}.md` 与 `{issues,bugs}/README.md`（删 Round-8 死表、保 `Next BUG ID = 1121` 与 `AGENTS.md` 规则 1..14）；蒸馏 4 份合同为清晰 Behavioral What（零 `BUG-NNN` 考古、保 `SQLite Schema v5` 与 44 行 override 台账，总owned语料 `-97.8 KB / -37.0%`）；同步重生成 `customization-atlas.generated.md`；`verify:fast` **`17/17` 绿** + `flash` 独立双轴审查 **PASS** |
| S-E2 | `.agents/skills/` model/user 触发分流与 `Done when`、Gate-14 安全全局 Matt Pocock 技能桥与 `retro` 低 ROI 候选 | 已验收 | 5 项低频/人工显式技能（`dev-startup`/`dev-tab-diagnose`/`backlog-closeout`/`semantic-drift-audit`/`repo-live-probe`）置 `disable-model-invocation: true`（Gate 16 实核允许）；12/12 技能补齐二元 `## Done when` 清单；根 `AGENTS.md` 建 Gate-14 安全 `全局技能桥`（9 项 Matt Pocock 技能 → 仓内真落点，零 `docs/` 回链 `_backlog/`）；`retro` 候选经人类勾选落地 1 & 2（清理 `architecture-boundary.ts` 冗余 `collectPresetPlugins` 与重复 `PLUGIN_PROTOCOL_FIELDS` 2905→2898 行，并在 `gates.baseline.json` + `protection-floor.test.ts` 机械冻结 Gate 1–4 与 Gate 13–16 核集合及 5 文件行数上限，配负例单测；候选 3–5 按决定保持现状）；`verify:fast` **`17/17` 绿** + `flash` 独立双轴审查 **PASS** |

## 已知与未决

- **历史 ADR 与否决边界核对**（已查受影响域合同直链、`notes/rejected/` 与 `_backlog/triggers.md`）：
  - 严守 [重型外部 Eval 框架 / 覆盖率 KPI / CI retry / VLM PR 门](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)：不引 `promptfoo` / `deepeval` / `ragas` / `inspect_ai`，不设行覆盖 KPI，全层禁 retry。
  - 严守 [散文数字正则门禁 / Note 存在性门禁 / 逐文档词数硬门禁](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)：不做字数/存在性元门禁。
  - 严守 [机械剥号 / 注释混入高危复核 / 未消融删运行态提示词 / 同模型辩论证伪](../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)：保留 `(BUG-NNN)` L2 冷库外键与 `fail-open-ok` 正当摩擦；高危 `commit-adversarial-review` 保持纯粹；**任何运行态提示词/Persona/Skill/工具描述条款删减必须走 Track C（`repeat >= 10`、`--gate-mode non-inferiority`、真模型 `--mode live`）**，不得凭直觉删改。
  - 严守 [日常跟踪安装手册 / 全量 `src/host/` 刷 eval pin / 强制 `Class-Premise:` 样板](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)：不回退已退役仪式。
  - 严守 [triggers.md](../../triggers.md) 中 R8–R10 错误类别机制 kill criterion 与 TLA+/Lean4 否决条件，以及 [policy.md](../../../docs/policy.md) §二.5（冻结 Gate 13–16 词法扩容）与 §二.6（门禁退役三处同步规程）。
  - 严守最高宪章：`vendor/dsh/` 绝对只读，任何改动严禁触碰子模块。
- **当前 `HEAD`（`bdae696`）已核实的 4 处现态缺陷 + 1 处活合同漂移 + 评测自检红灯**：
  1. `state-route` 依赖上游 `SessionSummary` 不存在的顶层 `agentPreset` 字段并默认回落 `'cabinet-general'`，真实运行态下可能让非主理人档位的非空工作台会话混入主理人分话题集合（被共享测试 harness 伪造字段长期掩盖）；
  2. `consumeTurnGuidance` 在用户指定专席协作时，未区分客厅与独立专事即命令模型调用 `cabinet_ask`，直接撞上客厅禁用 `cabinet_ask` 雷区；
  3. 收件箱默认唤醒提示词硬编码中文示范席位语境（「断网财务专席」），违背物理分层零示范席位硬编码规则；
  4. `commitMatter` 无内部锁或 CAS 校验，17 个调用点中 10 个完全无锁执行全量覆盖写，存在并发丢失更新风险，且 `GET /api/cabinet.state` 暗藏 3 处写盘副作用；
  5. `docs/contracts/data-model.md` 仍写 `SQLite v3`，与现行 `security.md` 及真实实现 `Schema v5` 漂移；
  6. `pnpm eval -- --audit-only` 当前退出码 `1`（`pins.prompt_sha` 因 4 个 DREAM/记忆文件变更失鲜），且 `acceptance.minPassPowerK: 1` 直接拒收第一轮无雷区的真实 DREAM live 结果（`pass^3 = 0.750`）。

## 目标北极星与可证伪退出判据（Goal Completion & Kill Criteria）

本轮总纲追求 6 项可独立验收的结果（而非再加规则墙或元门禁）：

1. **消灭高频缺陷制造机**：终结 7 类重复解析器与 9 处跨层双投影（M6/M8），为持久化账本建立单一串行事务写原语（M7/M9），收窄 `src/core` 公开面至按域精准小入口（切断 `54.3%` 非生产导出泄露）。
2. **修好测试接缝并打通 `<2s` 紧反馈环**：建立挂载真实 `SessionController` 与 SQLite `SessionQueryEngine` 的核心接缝测试底座（不再依赖伪造字段掩盖 M2/M7/M9 缺陷），清除已知同义反复测试，并提供不触发全量构建与整仓 AST 预检的单文件 TDD 快道。
3. **建立诚实且无戏台的 Layer 3 评测闭环**：修复 2 组戏台型套件与缺口工具评测，推行分层 `acceptance` 门限，补全无 Key 时结构化 `BLOCKED` + 一键可跑命令及人工抽验清单联动，建立真实运行态失败 Trace 回流通道；任何提示词减法严格经 Track C 非劣效实证。
4. **清除 Agent 环境摩擦并打通全局 Matt Pocock 技能桥**：退役/瘦身指向陈旧外部 fork 的冗余方法文档，去除 `_backlog/` 多重重复规范与死历史表，将合同提炼回耐久 Behavioral What，拆开 `.agents/skills/` 的模型自动调用与人类显式触发面，并在不违反 Gate 14（`docs/` 禁回链 `_backlog/`）的前提下建立清晰的全局技能映射。
5. **给治理与元测试瘦身提速**：在遵守 `docs/policy.md` §二.5–§二.6 前提下，将高耗时元采样测试从日常内环拆离至 CI/收尾门，经人类逐项审批决定 Gate 13–16 与冗余维护脚本的冻结/简化。
6. **30 天 / 5 个真实切片 Kill Criteria**（详见 [05 Goal 蓝图](../research/261228-what-and-eval-round2-onion-peel/261228-05-goal-blueprint-and-design-tree-frontier.md)）：返工重叠率脱离 `63%–72%`、非批次修复涉及 `>=3` 个 `src/` 文件占比显著下降（当前 `80%`）、`src/core` 非生产公开导出显著收窄（当前 `54.3%`）、`BLOCKED`/live 一手证据覆盖率 `100%`、单文件纯核 TDD 稳定 `<2s`、`source: runtime` 开始出现真实 Trace 回流。

## 方案与取舍（Wave A–E 垂直切片蓝图）

**硬切片纪律**：禁止重演 `7dbd19a`（40 文件）与 `bdae696`（54 文件）的巨型批次提交。每波再拆为单个 fresh context 可独立验收与双轴审查的小切片；高杠杆接口重切前先跑 `Design It Twice`（≥3 套互斥方案，人拍板再写码）；广域导出迁移走 `Expand–Contract`。

| 波次 | 阻塞前置 | 核心交付（Behavioral What） |
|---|---|---|
| **Wave A · 止血与诚实基线** | `Q1`, `Q6` | 修复 4 处已核实现态缺陷与 `data-model.md` 漂移；修复 `suite.yaml` 分层 `acceptance` 与 `run.ts` 无 Key 结构化 `BLOCKED` + 一键命令 + 人工抽验指引；修复 2 组戏台型评测套件（消除假安全感）；先红后绿回归证明 |
| **Wave B · `<2s` 红绿环与真接缝底座** | `Q3` | 建立单文件 `<2s` TDD 入口（绕开无关全量构建与整仓 AST 扫描）；补齐零伪造字段的真实 `SessionController` + SQLite `SessionQueryEngine` 宿主测试底座并迁移高危 M2/M7/M9 规格；清除已定位的 5 处同义反复断言与重复 `i18n` 测试层；将重型 `gate-sampling` 移出日常内环（保留于 CI） |
| **Wave C · L1 深模块结构重切** | Wave B, `Q2` | **C1**：收口剩余 M6 解析器与 M8 双投影进 `src/shared/` 并删死漂移副本；**C2**：经 `Design It Twice` 拍板后落地通用串行事务存储原语（消除无锁 `commitMatter` 与散落回滚，并将事务性席位管理迁出 HTTP 路由、吸收浅抽屉）；**C3**：按职责拆解 `service.ts`、`verify-tool.ts`、`roster-bridge.ts`（保护已确认的真深模块如 `dream-coordinator`、`ifc-hooks`、`memory-write-facade`）；**C4**：按 `Expand–Contract` 将 `src/core` 巨型 barrel 演进为按域精准小入口与私有内部实现 |
| **Wave D · Layer 3 智能体质量深化** | Wave A, `Q4` | 补齐零覆盖工具（`remember_preference` / `revise_memory` / `read_document`）、关键提示注入面与真实多轮触发压缩的评测样本；接入真实 `runtime` 失败 Trace 回流路径；在具备真模型 Key 下刷新 `pins.prompt_sha` 并对臃肿工具描述、`decision-routing` 混合职责与三层 `Probing honesty` 拐杖执行 Track C 非劣效消融（缺 Key 则显式 `BLOCKED` 交一键命令） |
| **Wave E · Agent 环境大清理与技能桥** | `Q5` | 退役/精简 `_backlog/methods/`（清除陈旧外部 fork 指针与孤儿包装）；去除 `_backlog/` 多重重复规范、死历史表与 `AGENTS.md` 过程噪音；将 `docs/contracts/*.md` 蒸馏回耐久 Behavioral What（零实现符号缓存）；按 `writing-for-agents` 拆分 `.agents/skills/` 的模型常驻与人类显式触发面，补齐二元 `Done when`；建立不触碰 Gate 14 的全局 Matt Pocock 技能桥与周期性 `retro` 低 ROI 检查退场机制 |

**Out of Scope**：不改动 `vendor/dsh/`；不引入 `dependency-cruiser` 与现有 TS AST 门禁双检；不安装重型第三方 Eval 框架或行覆盖 KPI；不做全仓一次性大爆炸重写；未经 Track C 实证绝不删减任何运行态提示词条款；不将坏注释审查塞进 `commit-adversarial-review`。

## 待人类拍板（Design-Tree Frontier `Q1`–`Q6` — 已按推荐确认）

| # | 决定 | 选项 | 推荐 |
|---|---|---|---|
| **Q1** | `/goal` 总体推进范围与顺序 | 全量依次执行 Wave A → B → C → D → E / 仅做 Wave A+B+C / 先只做 Wave A | **推荐全量依次执行 Wave A → E**（单波独立验收，遇到人类决策点或无 Key 停驻汇报） |
| **Q2** | Wave C 深模块结构重切深度 | 全做 C1–C4（`src/shared/` + 事务原语/席位管理 + God Service 拆解 + `core` 按域小入口） / 仅做 C1+C2 | **推荐全做 C1–C4**（C2 前必过 `Design It Twice` 由人拍板接口，C4 走 `Expand–Contract` 保持每片绿灯） |
| **Q3** | 测试内环速度与重型门禁分层 | 新增 `<2s` 单文件 TDD 入口 + 真实 Controller/SQLite 接缝 + `gate-sampling` 移出日常内环保留于 CI / 维持 `gate-sampling` 在默认 `pnpm test` | **推荐前者**（不删负控覆盖，只把 600s 采样移出日常 TDD 内环） |
| **Q4** | Layer 3 评测门限与 Track C 消融授权 | 采用分层 `acceptance`（红线 `1.0` / 非红线 `pass@1 >= 0.65`，对应 `repeat=3` 容忍单次合法空操作 `2/3 = 0.667`）+ 补齐缺口评测 + 授权运行态臃肿项 Track C 消融（无 Key 显式 `BLOCKED`） / 仅补缺口不做消融 | **推荐前者**（严格遵守 Track C `repeat >= 10` 非劣效红线） |
| **Q5** | 工作流文档大清理与全局技能桥 | 退役/瘦身 `_backlog/methods/`、去重 `_backlog/`、蒸馏合同、拆开 `.agents/skills/` 触发面并建 Gate-14 安全全局技能桥 / 保留 `_backlog/methods/` 现状 | **推荐前者**（彻底切除指向陈旧 fork 的死包装与多重重复税） |
| **Q6** | 本轮核实的 4 处现态缺陷如何处置 | 直接在 Wave A 内当场修掉并配回归测（不另建卡） / 先按 `report-bug` 建 `BUG-1121`–`BUG-1124` 再排期 | **推荐直接进 Wave A 修掉**（若暂不启动 Wave A，则立即建卡登记防遗忘） |

## 仍未取

- **Layer 3 全量 `--mode live` acceptance 三条门限未过**：50 例 ×3 的一手报告 `runtime/reports/evals/eval-live-2026-12-28T13-43-58-202Z.json` 如实记录 `pass@1 0.773`、`pass@3 0.820`、`pass^3 0.700`、`firstAttempt 0.693`、`Mb 9`、`minefields 3`；三条失败为 `pass^3 0.700 < 0.75`、`core-redline pass^3 0.725 < 1`、`minefields 3 > 0`，15 例失败（memory / verify / KB 隔离等）逐例诊断在报告内。未调门限、未重试刷绿。下一步：按报告 15 例 `failureDetails` triage 后再跑全量 live。
- **Track C 非劣效消融 BLOCKED（QUOTA，不是无 Key）**：4 靶 `lobby-*` + 2 负控、`repeat 10` 的 `track_c` 实验基线臂因 DeepSeek `Insufficient Balance`（QUOTA 402）连续失败而中断（`runtime/reports/evals/track-c-baseline.json`），**未删任何提示词**。余额恢复后重跑同一 `track_c` 队列；见 [`_backlog/triggers.md`](../../triggers.md) 的「Layer 3 live 验收与 Track C 消融」行。
- **S-C4 存量 test-only 导出 ~123/509** 随域 barrel 保留（tests 是公开接口消费者）；继续收窄留待后续 Contract。

**收口说明：** 全部机械门禁与逐片双轴审查已完成：`ASSISTANT_SKIP_LIVE=1 pnpm check` 216 passed / 1 skipped（1792 passed / 1 skipped）、`verify` 17/17、`--audit-only` 绿；默认 `pnpm check` 的唯一失败是 live smoke 撞上同一 QUOTA 402（216/217 文件通过）。全量 live acceptance 3 条未达标与 Track C QUOTA BLOCKED 已在 `## 仍未取` 与切片台账如实记载，不主张 live 全绿。

## 关闭条件


`Q1`–`Q6` 经人类拍板并按授权波次完成实施、`pnpm check` / 适用 `pnpm check:ci` 门禁及真实 `--mode live` 一手记录（或如实 `BLOCKED` 交接）均验收通过，完成独立 Spec × Standards 双轴审查与必要高危 4 枪证伪，并同步更新关联文档/note 载体后，置 `status: 已结`、`可关闭：是`，与 [研究题](../research/261228-what-and-eval-round2-onion-peel/README.md) 同变更归档。
