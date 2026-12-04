---
status: 已结
opened: 2026-12-04
---

# 推敲：二轮对抗审计发现的门禁解析器/负控漏洞与跨文档规则自洽收口

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none（治理与既有门禁/文档一致性修复，事实层同步就地更新既有 owner Note） ｜ 审查：agent — 经 Round-3 / Round-4 / Round-5 三轮独立零上下文只读对抗复审收敛至 PASS（0 HIGH, 0 MED），`pnpm check`（5 份 tsconfig + 372 passed/0 failed + 17/17 门禁）、`pnpm probe:gates`（15/15 覆盖 727 文件）与 `pnpm verify-notes-archive` 全绿 ｜ 可关闭：是 ｜ 归档：2026-12-04

**问题与期望结果：** 在 ADR 体系主线收口并完成首轮修复（`0da4814`）后，双路独立零上下文只读对抗审计（**门禁代码与边界用例审计员** + **跨文档规则自洽审计员**）暴露出两批长期隐患：
1. **门禁引擎、解析器与负控自身漏洞（7 高危 H1–H7 + 8 中危 M1–M8 + 测试/探针缺口）**：Gate 15 切片列错读 `cells.at(-1)`（真实 4 列表的 `证据` 列而非 `状态` 列）；`wiring` 元门禁对 `run.mjs` 多行 `import { ... }` 完全失明；Gate 13–16 的链接与围栏正则被 CommonMark title/`<...>`/引用式链接/嵌套括号/嵌套围栏绕过或误报；`probe-gates.mjs` 存在跨门 marker 串扰、`gate-16-格式违规` 被 `noteOwnerProblems` 兜底、`overlayWorktree` 漏删已删除/改名跟踪文件；`bugCardProblems` 的 `severity` 尾空格绕过；Gate 16 遇 CRLF 失效；Gate 13 漏扫 10 个 `processOwners` README；Gate 14/16h 正则误杀外网 HTTPS URL；`noteBodyProblems` 路径未 `posix.normalize` 绕过禁层。
2. **跨文档规则矛盾与存量 Note/技能/README 漂移（12 高危 + 11 中危 + 7 低危）**：结卡同变更 vs 不等待 note 自相矛盾、Note 类目平局判定树与类目定义冲突、归档入链指引与 Gate 16 禁链冲突、`postmortem` 口径冲突、`_backlog/research/README.md` 虚构 V1 门禁名、`checks/gates/README.md` 严重错配、`live` 车道与 `docs/policy.md` Gate 06 口径失真、`vendor/UPSTREAM.md` 护栏数与 `src/roster.ts` `Config` 导出失实、`client-ui-contribution/SKILL.md` 违反硬规则 9、`docs/testing.md` `ASSISTANT_DSH_FROM_SOURCE=0` 无效、`_backlog/bugs/README.md` 缺模板与 `frontmatter` 节、6 篇存量活跃 `notes/implemented/` 事实滞后以及技能/子目录 README 遗漏。

期望在不改动 `vendor/dsh/` 与任何生产运行时 `packages/*/src/` 的前提下，按 **Slice A（门禁引擎与负控治本）→ Slice B（全仓规则自洽与存量漂移清零）→ Round-3 独立只读复审** 一次彻底修净。

**当前情况：** Slice A–D 全部垂直切片已落地并分别落全绿提交锚点（`dc05f12`、`d6c5b45`、`a1276d9`、`dd8463b`），经 Round-3 / Round-4 / Round-5 三轮零上下文独立只读对抗审计持续收敛至 **`PASS (0 HIGH, 0 MED)`**，零碰 `vendor/dsh/` 与 `packages/*/src/`。

**未决问题：** 无。

**下一步：** 已归档结案。

---

## 外部结果三要素

- **触发**：二轮双路独立只读对抗审计在 `HEAD 0da4814` 上复现 7 项高危 + 8 项中危门禁/负控缺陷与 12 项高危 + 18 项中低危跨文档矛盾与事实漂移。
- **用户与维护者得到**：
  1. 共享 CommonMark 围栏/行内码/链接/表格解析核，消除全部已知绕过、误报与 CRLF 失效；真正能抓多行 `import` 漏接的 `wiring` 元门禁；按表头定位 `状态` 列的 Gate 15；按目标门块校验且同步删改文件的 `probe-gates.mjs`；
  2. 全仓入口链、`docs/`、`notes/`（含全部 21 篇活跃 Note）、`_backlog/`、`.agents/skills/` 与 `{checks,tests,probes,tools}/README.md` 规则完全自洽、与代码真相 100% 对齐。
- **完成条件**：Slice A + Slice B 全部验收通过，Round-3 独立只读复审确认 0 残余高/中危问题，`pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 全绿，`vendor/dsh/` 与 `packages/*/src/` 零改动，本卡归档至 `_backlog/_archive/settled_issues/`。

---

## 验收标准

### Slice A（门禁引擎、CommonMark 解析核、`wiring` 与负控治本）
1. 抽出共用 CommonMark 辅助核 [`checks/gates/markdown.mjs`](../../../checks/gates/markdown.mjs)（`guardDirectExecution` + `tsconfig.scripts.strict.json` 严格类型），统一支持 CRLF 归一、状态机围栏剥离（`` ` ``/`~` 与长度配对）、多反引号行内码剥离、HTML 注释剥离、CommonMark 链接提取（含 title、`<...>`、嵌套方括号、引用式 `[x][ref]`）与表头列定位。
2. 修复全部高危与中危缺陷：H1（Gate 15 真实 4 列表 `状态` 列）、H2（`wiring` 多行 `import`）、H3–H4（链接与围栏）、H5（`probe-gates.mjs` 按门块校验 + 专用报错正则 + `overlayWorktree` 同步删除/改名文件）、H6（`severity` 尾空格/注释）、H7（CRLF）、M1–M8（路径归一、`:line`/`#anchor`、外网 URL 不误杀、Gate 13 补扫 10 个 `processOwners` README、`.rgignore` 反排除、非 Markdown `.yaml`/`seeds` 覆盖）与 L1–L6。
3. [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) 与 [`tools/maintenance/probe-gates.mjs`](../../../tools/maintenance/probe-gates.mjs) 补齐全部先红后绿负例与新探针，`pnpm check && pnpm probe:gates` 全绿。

### Slice B（全仓规则自洽与活跃 Note / 技能 / README 漂移清零）
4. 修净全部 12 项高危跨文档规则矛盾（`_backlog/README.md` 与 `issue-to-note.md` 同变更口径、`notes/README.md` 与 `agent-note-judgment` 类目平局判定树、`notes/archived/AGENTS.md` 入链边界、`postmortem` 口径、`_backlog/research/README.md` 与 `checks/gates/README.md` 真实门禁口径、`live` 车道与 `docs/policy.md` Gate 06、`vendor/UPSTREAM.md` 5 条护栏与 `src/roster.ts` 导出、`client-ui-contribution` 硬规则 9、`docs/testing.md` 启动模式、`_backlog/bugs/README.md` 模板与 `frontmatter` 节）。
5. 就地同步 6 篇存量活跃 `notes/implemented/` 事实漂移、2 份技能与 `docs/contracts/product.md` 及 `{checks,tests,probes,tools,_backlog/methods}/README.md` 清单遗漏；通过 Round-3 独立只读复审与 `pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 全绿，零碰 `vendor/dsh/` 与 `packages/*/src/`。

---

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice A · 门禁解析核、`wiring` 与 `probe-gates` 治本 | `checks/gates/{markdown,docs-collab,notes,resolution}.mjs`、`checks/verify/run.mjs`、`tsconfig.scripts.strict.json`、`tests/checks/v2-gates.test.mjs`、`tools/maintenance/probe-gates.mjs`、`.github/workflows/ci.yml` | 已完成 | 新增严格类型 `checks/gates/markdown.mjs` 共用 CommonMark 解析核并修净 H1–H7 / M1–M8 / L1–L6（含顺手捕获修复 `siblingIndexEntries` 二级目录 `research/` 幽灵行盲区）；`pnpm check`（5 份 tsconfig + 370 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（14/14 按目标门块与正则严格命中）与 `pnpm verify-notes-archive` 全绿；`vendor/dsh` 与 `packages/*/src` 零改动 |
| Slice B · 全仓跨文档规则自洽与存量漂移清零 | `AGENTS.md`、`README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/{policy,testing,contracts/product}.md`、`notes/{README,AGENTS,archived/AGENTS}.md`、7 篇 `notes/implemented/`、`_backlog/{README,bugs/README,research/README,methods/{README,issue-to-note}}.md`、`.agents/skills/{agent-note-judgment,client-ui-contribution,dev-startup,pre-push-evidence,test-asset-ladder}/SKILL.md`、`{checks/gates,checks/verify,checks/test,tests,probes,tools,tools/maintenance}/README.md`、`checks/test/lanes.mjs`、`vendor/UPSTREAM.md`、`tools/dev/{dsh.mjs,start.sh}` | 已完成 | 修净全部 12 项高危跨文档规则矛盾与 18+ 项中低危存量活跃 Note / 技能 / 契约 / README 事实漂移（含 Gate 13 捕获并修正的 `docs/policy.md` 幽灵路径）；`pnpm check`（5 份 tsconfig + 370 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（14/14）与 `pnpm verify-notes-archive` 全绿，`vendor/dsh` 与 `packages/*/src` 零改动 |
| Slice C · Round-3 复审发现收口（非 ASCII `-z`、解析器/接线边界与文档尾项） | `checks/verify/run.mjs`、`checks/gates/{markdown,resolution,notes}.mjs`、`tools/maintenance/{probe-gates.mjs,README.md}`、`tests/checks/v2-gates.test.mjs`、`docs/{testing,README,guides/run-ops}.md`、`checks/{README.md,release/publish-shape.mjs}`、`tools/dev/README.md`、`notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md` | 已完成 | 修复 Round-3 独立审计全部发现：H1（`git ls-files -z` 修复中文文件名如 `_dist/安装手册.md` 被 Gate 11 与 `probe-gates` 跳过）、M1–M4（转义反引号 `\` `、1–2 短横 GFM 表格、CommonMark §4.7 双行引用定义与散文行锚定、`wiring` 副作用/别名 `import`）、M5–M6（`docs/testing.md` §七与 §八自洽、`docs/guides/run-ops.md` 13 类反模式同步）、L1–L4（跨行行内码、HTML 注释含围栏与 `\\|` 表格转义、`probe-gates` 同行断言 + 第 15 条中文文件名探针、子目录 README 尾项）；`pnpm check`（371 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（15/15，覆盖 727 文件）与 `pnpm verify-notes-archive` 全绿，`vendor/dsh` 与 `packages/*/src` 零改动 |
| Slice D · Round-4 复审发现收口（统一非正文剥离顺序与 CommonMark/台账边界） | `checks/gates/{markdown,docs-collab,notes}.mjs`、`checks/release/publish-shape.mjs`、`tests/checks/v2-gates.test.mjs`、`notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md`、`notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md` | 已完成 | Round-4 审计确认全仓 449 份活跃文档零跨文档规则矛盾与零断链/锚点错误；修复其发现的 4 项门禁边界 + 5 项尾项：抽出统一 `stripMarkdownNonProse`（先 HTML 注释含未闭合 EOF、再围栏）覆盖全部 Gate 13–16（H1/M1）、`matchCodeSpan` 遇围栏止步（L1）、Gate 15 剥离粗体/代码包裹的切片状态与 `可关闭：是` 及缺失 `BUG` 号序告警（M2/L5）、`extractMarkdownLinks` 支持行中快捷引用 `:` 与嵌套图片链接 `[![alt](img)](url)`（M3）、`publish-shape.mjs` 8 节文案与 2 篇 Note 措辞同步（L2–L4）；`pnpm check`（372 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（15/15）与 `pnpm verify-notes-archive` 全绿，`vendor/dsh` 与 `packages/*/src` 零改动 |

---

## 关闭条件

- Slice A 与 Slice B 全部完成且各自落全绿提交锚点；
- Round-3 独立只读复审确认无残余高/中危矛盾或门禁回归；
- `pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 全绿，`vendor/dsh/` 与 `packages/*/src/` 零改动；
- 同变更将本卡翻 `status: 已结`、`可关闭：是` 并归档至 `_backlog/_archive/settled_issues/`。
