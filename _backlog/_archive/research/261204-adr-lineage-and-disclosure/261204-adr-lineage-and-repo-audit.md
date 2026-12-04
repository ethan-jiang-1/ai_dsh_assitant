---
topic: 本仓 ADR 脉络、否决记忆、入口找法与门禁机制一手盘点诊断
intent: 量化盘清当前仓库 17 篇 Agent Note、docs/ 合同层、_backlog/ 方法层与 Gate 13–16 的真实缺口、规则冲突与漂移实证，对照 vendor/dsh 与跨仓成熟设计，为完整吸纳蓝图提供一手依据
---

# 本仓 ADR 脉络、否决记忆与渐进式披露一手盘点诊断

> **调研定位（2026-12-04）**：本报告基于当前 HEAD 对本仓 `notes/`、`docs/`、`_backlog/`（仅活跃面与 `methods/`）、`checks/`、`.agents/skills/` 以及钉住的只读上游 `vendor/dsh`（`dsh-v0.2.1-rc.5` @ `b830ec950f`）进行一手盘点与源码核验，并对照姊妹 DSH 插件仓已收敛的 DSH-Native SSOT 思路，识别**哪些应当完整吸纳、哪些是本仓更干净的原生优势、哪些是本仓已经发生的真实病灶**。最终架构蓝图见姊妹材料 [完整吸纳与本仓适配蓝图](261204-dsh-native-ssot-absorption-blueprint.md) 与问题卡 [261204-adr-lineage-dsh-native-ssot.md](../../settled_issues/261204-adr-lineage-dsh-native-ssot.md)。

---

## 1. 核心诊断（Executive Summary）

本仓在 2026-11-30 已做过一次高水准的 Agent Note 体系迁移（[`2026-11-30-agent-note-system-adoption.md`](../../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)），建立了三层封闭目录、强制 `## Alternatives considered`、正文引用门禁（Gate 16d/e）、sha256 冻结归档封条，并撤掉了中心化决定索引。这让本仓在**「写下来之后长什么样」**上基础扎实。

然而，一手盘点揭示了一个尖锐的结构性失衡：**我们把「写 Note 的格式规矩」建得很严，却把「读/找 ADR 的通路、合同挂链、`rejected/` 负知识防孤岛与吐出闭环」几乎全部留空。** 在当前仅 17 篇 Note 的早期规模下，6 类真实问题已经全部显形：

1. **`docs/` 挂链几乎真空，「需要理由时链过去」目前是空头支票**
   - [`docs/README.md`](../../../../docs/README.md) 与 [`docs/AGENTS.md`](../../../../docs/AGENTS.md) 都宣称「`docs/` 只写现在是什么，需要理由时链到 `notes/`」。
   - **实测结果**：15 篇活跃 `notes/implemented/` 中仅 **1 篇（6.7%）** 被 `docs/` 链接（[`docs/guides/run-ops.md`](../../../../docs/guides/run-ops.md) 链了 `runtime-layout-and-sweep-governance.md`），**14/15 篇（93.3%）在 `docs/` 零入链**；[`docs/architecture.md`](../../../../docs/architecture.md)、[`docs/policy.md`](../../../../docs/policy.md)、[`docs/testing.md`](../../../../docs/testing.md) 与 4 份 `docs/contracts/*.md` 对具体 Note 的链接数全为 **0**；唯一活跃否决件 [`notes/rejected/architecture/2026-11-27-v1-pivot.md`](../../../../notes/rejected/architecture/2026-11-27-v1-pivot.md) 在 `docs/` 也是 **0 入链**。
   - **5/15 篇（33.3%）在全仓所有活面**（`docs/`、`AGENTS.md`、`README.md`、`notes/`、`_backlog/`、`.agents/skills/`）**完全零入链**。
2. **因 `docs/` 无挂链，4 篇 `implemented/` Note 与 1 处 `docs/architecture.md` 已经发生真实事实漂移**
   - 2026-12-04 落地 [`261204-executive-ux-lobby-and-matter-brief.md`](../../../issues/261204-executive-ux-lobby-and-matter-brief.md) 时，作者只更新了卡片里记得的 [`2026-11-29-ordinary-user-ux-shell-redesign.md`](../../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)，但因 `docs/contracts/product.md` 与 `docs/architecture.md` 没有挂出本域其他 4 篇 UX/槽位 Note，导致 4 篇未挂链 `implemented/` Note 保留已废弃的 `conversation.composer.dock`（源码 0 命中）、`sidebar.panellist`（运行时 0 挂载，仅剩 3 处过时头注释）与旧左栏 `首/事/话/专席` 语法，连 [`docs/architecture.md`](../../../../docs/architecture.md) 第 27 行也滞后于 `product.md`。
3. **`notes/AGENTS.md` 与 `_backlog/AGENTS.md` 存在字面规则死锁，直接堵死 `不做` 卡产出 `notes/rejected/`**
   - [`_backlog/AGENTS.md`](../../../AGENTS.md) 第 38 行规定：`以后做 / 不做 / 已在别处` 直接 `推敲中 → 已结`，**不经过 `待落地`**。
   - [`notes/AGENTS.md`](../../../../notes/AGENTS.md) 第 13 行却写着：`只从 _backlog 的 待落地 issue 卡或 修复落地 bug 卡进来；... issue 卡没有 待落地 不在这里写 note`。
   - 两条制度迎面相撞：按字面规则，任何 `不做` 的推敲卡都无法合法写入 `notes/rejected/`。全仓自 2026-11-27 的 `v1-pivot.md` 之后，确实再未诞生过第二篇 `rejected/` Note。
4. **本地规则出处自违：「去向默认 `none`」与「三层树阈值」未按自定章程带出处链接**
   - [`notes/README.md`](../../../../notes/README.md) §本地判据必须带出处明确规定：本仓每一条本地判据都必须指明在哪篇决定 Note，指不到按 slop 处理。
   - 实测 [`_backlog/AGENTS.md`](../../../AGENTS.md)、[`notes/AGENTS.md`](../../../../notes/AGENTS.md) 与 [`_backlog/methods/issue-to-note.md`](../../../methods/issue-to-note.md) 都在强推「去向默认 `none` / `bug` 卡默认 `none`」，却**无一处链接拥有该决定的 [`2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)**（该 Note 全活面入链 = 0）。同时 [`notes/README.md`](../../../../notes/README.md) 声明「三层树与禁 `INDEX.md`」处也未链接 [`2026-11-30-flat-note-tree-and-subdirectory-threshold.md`](../../../../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md)。
5. **仓根缺 `.rgignore` + Gate 16 缺入链防孤岛守卫 + Gate 13 漏扫 `_backlog/` 与 `.agents/skills/`**
   - [`vendor/dsh/.rgignore`](../../../../vendor/dsh/.rgignore) 屏蔽 `/.agents/notes/archived/`，本仓仓根无 `.rgignore`，默认搜索直接混入 `notes/archived/` 与 `_backlog/_archive/`。
   - [`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs) 只查 `implemented/` 出链（Gate 16d/e），**完全不查 `rejected/` 与 `implemented/` 的活面入链**；[`checks/verify/run.mjs`](../../../../checks/verify/run.mjs) 的 Gate 13 也未覆盖 `_backlog/{AGENTS,README,methods}`、`packages/dsh-smart-assistant/AGENTS.md` 与 `.agents/skills/*/SKILL.md`——实测在未扫文件中当场抓出 1 处真断链（[`.agents/skills/report-bug/SKILL.md`](../../../../.agents/skills/report-bug/SKILL.md) 指向已归档的 `BUG-120` 原路径）与 2 处失效节号 `§〇`（[`_backlog/README.md`](../../README.md) 第 37 行、[`.agents/skills/pre-push-evidence/SKILL.md`](../../../../.agents/skills/pre-push-evidence/SKILL.md) 第 64 行）。
6. **`_backlog/` 推敲与 `issue-to-note` 缺少「ADR 标准找法」「负知识吐出」与「`rejected/` 复活核销」闭环**
   - 全仓没有一套统一的「如何找 ADR 与已否决路线」找法协议；[`_backlog/methods/issue-to-note.md`](../../../methods/issue-to-note.md) §0 的决策树甚至完全没写 `rejected` 分支；本仓尚无 `notes/rejected/AGENTS.md`（自动加载的否决层宪章）；[`notes/AGENTS.md`](../../../../notes/AGENTS.md) 与 [`.agents/skills/agent-note-judgment/SKILL.md`](../../../../.agents/skills/agent-note-judgment/SKILL.md) 也未写清「新实现触发旧 `rejected/` 重启条件时的复活核销 + 合同摘链/收窄动作」。

---

## 2. 上游 `vendor/dsh` 原生机制与三方结构对照

直接核验本仓钉住的 `vendor/dsh`（`dsh-v0.2.1-rc.5` @ `b830ec950f`，只读权威）的实测规模与 5 篇核心过程文档：
- `vendor/dsh/AGENTS.md`、`vendor/dsh/docs/AGENTS.md`、`vendor/dsh/.rgignore`
- `vendor/dsh/.agents/notes/{README,AGENTS}.md`
- `vendor/dsh/.agents/notes/archived/process/2026-07-19-remove-generated-agent-note-index.md`
- `vendor/dsh/.agents/notes/archived/process/2026-06-20-agent-note-classification.md`
- `vendor/dsh/.agents/notes/archived/process/2026-07-04-doc-tiers-and-budgets.md`
- `vendor/dsh/.agents/notes/implemented/process/2026-07-26-frozen-agent-note-archive.md`

### 2.1 三方关键机制对比（上游 vs 姊妹仓定案 vs 本仓现状）

| 维度 | 上游 `vendor/dsh`（1,271 篇英文正本 Note） | 姊妹 DSH 插件仓最终定案 | 本仓当前现状（17 篇 Note） | 本仓吸纳判定 |
|---|---|---|---|---|
| **ADR 层数与 SSOT** | **二层 SSOT**：`docs/` 现态 + `.agents/notes/` 唯一 ADR 正本，**无 `decisions.md`** | 三层兼容过渡：因历史有 `D1–D65`（247 处 `#dN` 引用），保留 `docs/decisions.md` 降维为 6 域宪法短锚 + `docs/contracts/` 挂链 + `notes/` 正本 | **已于 2026-11-30 删除中心化决定索引**，天然处于纯二层 SSOT（零 `D#` 历史包袱） | **坚持零 `docs/decisions.md` 纯二层 SSOT**（绝不倒退重建中央台账） |
| **现行文档原地直链 Note** | `AGENTS.md`（11 处）+ `docs/` **共 115 个文件**原地直链 `.agents/notes/`；加 `verify-doc-refs.ts` 查源码注释引用 | 强制全部活跃 `rejected/` + 核心 `implemented/` 挂回 `docs/contracts/*` 与顶层合同 | `docs/` **仅 1 个文件**链了 1 篇 Note；14/15 `implemented/` 与 1/1 `rejected/` 在 `docs/` 零入链 | **全盘吸纳并更进一步**：将全部 16 篇活跃 Note 挂回所属活合同/规则页 |
| **禁止生成式索引与文件内域标签** | 亲手删除生成索引（`2026-07-19`），否决文件内 `Classification:` 头（`2026-06-20`） | 否决 `adr-atlas.generated.md`、`notes/INDEX.md` 与自定义 `Domain:` 头 | Gate 16a 已机械拒绝 `notes/INDEX.md` 与深度 4（[`2026-11-30-flat-note-tree-and-subdirectory-threshold.md`](../../../../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md)） | **天然一致，继续硬守** |
| **`.rgignore` 隔离冻结归档** | 仓根 `.rgignore` 屏蔽 `/.agents/notes/archived/`（`2026-07-26` 明确论证） | 仓根新增 `.rgignore` 屏蔽 `/notes/archived/` | **缺失**（仓根无 `.rgignore`） | **全盘吸纳**（屏蔽 `/notes/archived/`，并评估同步屏蔽 `/_backlog/_archive/`） |
| **`rejected/` 机械防孤岛** | 上游仅 8 篇 `rejected/`（无专门入链门，靠 PR review） | 扩展 `note-owner` 强制每篇活跃 `rejected/` 有 ≥1 条活 `docs/` 入链，与 `md-links` 形成双向闭环 | **缺失**（Gate 16 只查 `implemented/` 出链，完全不查入链） | **全盘吸纳，并同步覆盖 `implemented/` 活拥有者入链**（堵死自我出链绕过） |
| **生命周期目录自动加载宪章** | 3 份：`AGENTS.md`、`implemented/AGENTS.md`、`archived/AGENTS.md` | 4 份全齐：外加 `proposed/AGENTS.md`、`rejected/AGENTS.md` | 3 份，**缺 `rejected/AGENTS.md` 与 `proposed/AGENTS.md`**（Gate 16a `ROOT_ALLOWLIST` 已天然允许） | **全盘吸纳**：补齐 `notes/rejected/AGENTS.md`（与 `notes/proposed/AGENTS.md`），写入进门两条、重启条件与复活核销闭环 |
| **全仓统一 ADR 标准找法协议** | 靠 `AGENTS.md` + `docs/AGENTS.md` + `.rgignore` + `subsystems/` 直链 | 全仓 8 处入口统一写入「三步标准找法」+ `docs-consistency` 守卫防回归 | **缺失**：根 `AGENTS.md` 规则 11 只管「怎么写」，不管「怎么找」 | **全盘吸纳（裁剪为纯二层三步找法）** + 折入 Gate 16 防回归守卫与 `probe-gates.mjs` |
| **`_backlog/` 负知识吐出闭环** | 上游无 `_backlog/`（走 GitHub Issues/PR） | 升级 `issue-to-note.md` 四出口负知识吐出检视 + 开卡骨架「历史 ADR 与否决边界核对」+ `elicitation`/`synthesis` 接入找法 | **存在规则死锁**（`notes/AGENTS.md:13` 堵死 `不做` 卡）；`issue-to-note.md` §0 缺 `rejected`；且有本仓特立规则「去向默认 `none`」 | **完整吸纳并做本仓融合**：解开死锁，将「默认 `none` 拦重复实现 Note」与「四出口负知识必吐出 `rejected/` 或回写 owner」精确协同 |
| **常驻文档词数/字节预算** | `doc-budgets.manifest.json` 仅锁常驻入口，不锁参考面（`2026-07-04`） | 沿用既有 `doc-budgets.json`，移除 `decisions.md` 20 KB 死顶 | [`_backlog/triggers.md`](../../../triggers.md) 第 17 行已明文拍板：**全仓逐文档词数门禁不做**（仅当 `docs/` 同类腐化再出现时重议） | **尊重本仓既有裁决**：不盲目引入 `doc-budgets.json`，继续以精简主干与 slop 清单自律 |

---

## 3. 本仓全量 17 篇 Agent Note 定量盘点与实测漂移

对当前 HEAD 全部 17 篇 Note（共 `111,114 B` / `108.5 KB`）逐篇核查文件体积、结构合规、`## Alternatives considered` 覆盖、活面入链与当前代码事实一致性：

- **`notes/implemented/`**：15 篇（`99,904 B`）——`architecture` 2、`feature` 5、`process` 5、`testing` 3；15/15 均含 `## Alternatives considered`，0 处计划体行内词（`TODO`/`TBD`/`待办`/`待实施`/`下一步将`/`接下来将`/`将迁移`/`将新增`）残留。
- **`notes/rejected/`**：1 篇（`4,994 B`）——`architecture` 1（`2026-11-27-v1-pivot.md`），含 `## Alternatives considered` 与明确否决理由。
- **`notes/proposed/`**：0 篇。
- **`notes/archived/`**：1 篇（`6,216 B`，已 sha256 封印在 `notes/archived/manifest.json`）——`feature` 1（`2026-11-29-v3-quick-chat-and-first-mile-ux.md`）。

### 3.1 全量 16 篇活跃 Note 入链与实测状态总表

> 说明：「`docs/` 入链」仅统计 `docs/**/*.md`；「活拥有者入链」统计 `docs/`（不含 `docs/README.md`）、根/子树 `AGENTS.md`、`notes/README.md`、`_backlog/methods/*.md` 等稳定合同/规则面（排除 `agent-note-judgment/SKILL.md` 校准样例表、Note↔Note 互链与临时 issue 卡）。

| # | 活跃 Note（相对 `notes/`） | 体积 | `docs/` 入链 | 活拥有者入链 | 全活面入链（含技能/Note/卡） | 实测问题与漂移证据 |
|---:|---|---:|---:|---:|---|---|
| 1 | [`implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md`](../../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) | 7.2 KB | **0** | **0** | `agent-note-judgment`、`notes/README`（格式示例）、`v1-pivot` | **缺 `docs/` 挂链**；第 24 行仍写 `sidebar.panellist`（运行时已迁 `sidebar.footer.action`） |
| 2 | [`implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md`](../../../../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md) | 4.1 KB | **0** | **0** | `_backlog/triggers.md` | **缺 `notes/README.md` 挂链**（三层树规则正本未链回该决定） |
| 3 | [`implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md`](../../../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md) | 6.8 KB | **0** | **0** | **NONE（全活面孤岛）** | **全活面 0 入链**；第 25 行仍写 `conversation.composer.dock`（实测 `src/client/` 0 命中，已迁 `conversation.input.dock`） |
| 4 | [`implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md`](../../../../notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md) | 6.5 KB | **0** | **0** | **NONE（全活面孤岛）** | **全活面 0 入链**；第 20 行仍写 `routines-panel.ts` 挂 `sidebar.panellist order 4`（已迁 `sidebar.footer.action`） |
| 5 | [`implemented/feature/2026-11-29-matter-threads-and-native-subagents.md`](../../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) | 6.6 KB | **0** | **0** | `agent-note-judgment`（样例表） | **缺 `docs/` 挂链**；第 22 行仍写左栏 `首/事/话/专席` 与旧 `sidebar-slots.ts` 语法（已由 `action-board.ts` 取代，未互链） |
| 6 | [`implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md`](../../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) | 6.4 KB | **0** | **0** | `agent-note-judgment`、`ordinary-user-ux` | **缺 `docs/guides/run-ops.md` 与 `docs/contracts/security.md` 挂链** |
| 7 | [`implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md`](../../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) | 8.3 KB | **0** | **0** | 仅活跃卡 `261204-executive-ux` | **缺 `docs/contracts/product.md` 挂链**（卡片归档后即成 0 入链孤岛） |
| 8 | [`implemented/process/2026-11-30-agent-note-system-adoption.md`](../../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md) | 11.4 KB | **0** | **1** | `notes/README.md` | `notes/README.md` 已挂，可顺带从 `docs/AGENTS.md` / `docs/policy.md` 可达 |
| 9 | [`implemented/process/2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) | 4.3 KB | **0** | **0** | **NONE（全活面孤岛）** | **出处自违**：`_backlog/AGENTS.md`、`notes/AGENTS.md`、`issue-to-note.md` 均执行其本地判据却全未链回它 |
| 10 | [`implemented/process/2026-12-01-cross-repo-audit-workspace-root.md`](../../../../notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md) | 4.6 KB | **0** | **0** | **NONE（全活面孤岛）** | **全活面 0 入链**；属跨库操作边界，应挂回 `docs/guides/dev-loop.md` 或 `docs/guides/run-ops.md` |
| 11 | [`implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) | 7.1 KB | **0** | **0** | `2026-11-30-dsh-test-ladder-adoption.md` | **缺 `docs/policy.md` 挂链**（仅与另一篇 Note 互链） |
| 12 | [`implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md`](../../../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md) | 5.9 KB | **1** | **1** | `docs/guides/run-ops.md` | **目前唯一从 `docs/` 正确挂链的样板** |
| 13 | [`implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md`](../../../../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md) | 6.7 KB | **0** | **0** | **NONE（全活面孤岛）** | **缺 `docs/testing.md` 挂链** |
| 14 | [`implemented/testing/2026-11-30-committed-scenario-transcripts.md`](../../../../notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md) | 5.2 KB | **0** | **0** | `agent-note-judgment`（样例表） | **缺 `docs/testing.md` 挂链** |
| 15 | [`implemented/testing/2026-11-30-dsh-test-ladder-adoption.md`](../../../../notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md) | 6.5 KB | **0** | **0** | `2026-12-03-anti-drift-guardrails.md` | **缺 `docs/testing.md` 挂链**（仅与另一篇 Note 互链） |
| 16 | [`rejected/architecture/2026-11-27-v1-pivot.md`](../../../../notes/rejected/architecture/2026-11-27-v1-pivot.md) | 4.9 KB | **0** | **0** | `README.md`、`agent-note-judgment` | **唯一活跃否决件在 `docs/` 零入链**（`docs/architecture.md`、`docs/contracts/product.md`、`docs/contracts/security.md` 均未挂它） |

> **关键教训**：表内 #1、#3、#4、#5 全部在同一轮 UX 迭代中发生事实滞后，根因正是 `docs/contracts/product.md` 与 `docs/architecture.md` 没有原地挂出它们——当作者按合同改代码和更新 `ordinary-user-ux-shell-redesign.md` 时，根本看不到同一产品域下还有 4 篇活跃 Note 记录着旧槽位名称。这在本仓**以真实案例复现了「合同不挂链 → 理由层与现态层必然脱钩」的因果律**。

---

## 4. 渐进式披露、工作流与机械门禁断点详剖

### 4.1 冷启动找法断点（零上下文维护者视角）

1. **根 [`AGENTS.md`](../../../AGENTS.md)**（10,218 B）：
   - 规则 3（探索路由）只说「平台事实读 `vendor/dsh`、查组合用 `--dump-config`、搜代码用 `git grep`」，完全未提**查历史 ADR 与已否决路线怎么找**；
   - 规则 11（决策记忆的家）只管「何时写 Note、何时做体检」，没有写「动手改代码或开卡推敲前如何查 ADR 与 `notes/rejected/`」。
2. **[`docs/README.md`](../../../../docs/README.md)**（2,206 B）与 **[`docs/AGENTS.md`](../../../../docs/AGENTS.md)**：
   - `docs/README.md` 仅有一行引文指向 `notes/README.md`，未列「查决策理由 / 查已否决禁区」的明确动作路径；
   - `docs/AGENTS.md` 的 slop 清单第 5 条写「被否掉的局部方案……删掉推导过程」，缺少**「禁复述长篇推导，但允许且要求合同页用一行短指针挂靠本域 `notes/implemented/` 与 `notes/rejected/`」**的精确分界。
3. **默认搜索缺少 `.rgignore` 隔离**：
   - `runtime/` 与 `lib/` 靠 `.gitignore` 屏蔽，但 `notes/archived/` 与 `_backlog/_archive/` 受 git 跟踪，`.gitignore` 不屏蔽它们；缺少 `.rgignore` 导致默认 `rg` 搜 `notes/` 或全仓时，归档历史快照直接和活跃 ADR 混排竞争词频。
4. **`_backlog/` 推敲与 `notes/` 衔接的四处制度断点**：
   - **规则死锁**：`_backlog/AGENTS.md:38`（`以后做 / 不做 / 已在别处` 直接 `推敲中 → 已结`，不经 `待落地`）与 `notes/AGENTS.md:13`（`issue 卡没有 待落地 不在这里写 note`）直接冲突；
   - **开卡骨架缺核对项**：[`_backlog/issues/README.md`](../../../issues/README.md) 的新卡模板无「历史 ADR 与否决边界核对」栏位；[`requirements-elicitation.md`](../../../methods/requirements-elicitation.md) 与 [`requirements-synthesis.md`](../../../methods/requirements-synthesis.md) 未将三步找法与 `notes/rejected/` 重启条件核对写入动作；
   - **负知识吐出盲区**：[`_backlog/methods/issue-to-note.md`](../../../methods/issue-to-note.md) §0 的三选一决策树（`owned → none` / `partly owned → update + none` / `not owned → implemented | proposed`）**彻底漏掉 `rejected` 分支**；在 `去向默认 none` 惯性下，推敲里通过调研/实验排掉的诱人错路很容易在 `不做` / `以后做` / `已在别处` 时沉死在 `_backlog/_archive/settled_issues/`；
   - **复活核销缺闭环**：本仓无 `notes/rejected/AGENTS.md`，[`notes/AGENTS.md`](../../../../notes/AGENTS.md) §取代巡检和 [`.agents/skills/agent-note-judgment/SKILL.md`](../../../../.agents/skills/agent-note-judgment/SKILL.md) §3 均未明确「新实现满足旧 `rejected/` 重启条件时，必须吸收独有负知识并删除旧件（或收窄互链），并同步更新活 `docs/` 入链」。

### 4.2 现有机械门禁（Gate 13–16）的实测盲区

核对 [`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs)、[`checks/gates/docs-collab.mjs`](../../../../checks/gates/docs-collab.mjs)、[`checks/verify/run.mjs`](../../../../checks/verify/run.mjs)、[`tests/checks/v2-gates.test.mjs`](../../../../tests/checks/v2-gates.test.mjs) 与 [`tools/maintenance/probe-gates.mjs`](../../../../tools/maintenance/probe-gates.mjs)：

| 门禁 | 当前已把守 | 实测盲区（可直接复现） |
|---|---|---|
| **Gate 13**（`docsLinksAndPathsProblems`） | `docs/*.md` + 7 份根/`notes/` 入口文件的相对链接与 `docs/` 反引号路径 | **未扫描** `_backlog/AGENTS.md`、`_backlog/README.md`、`_backlog/methods/*.md`、`packages/dsh-smart-assistant/AGENTS.md`、`.agents/skills/*/SKILL.md`（也尚无 `notes/rejected/AGENTS.md`）——实测在未扫文件中已存在 1 处真断链（`.agents/skills/report-bug/SKILL.md` 指向 `BUG-120` 原路径） |
| **Gate 14**（`docsBacklogLinkProblems`） | `docs/` 与随包 `packages/dsh-smart-assistant/README.md` 禁回链 `_backlog/`（解析落点判定，覆盖无尾斜杠） | **发包边界缺口**：`packages/dsh-smart-assistant/README.md` 随 npm tarball 分发（`package.json#files` 包含 `README.md`），当前仅禁 `_backlog/`、未禁仓内 `notes/` 链接（tarball 外部消费者点 `../../notes/` 必 404）；且绝不可将其计入 `noteOwnerProblems` 拥有者面 |
| **Gate 15**（`backlogConsistencyProblems`） | `issues/`、`research/`、`bugs/` 双向索引、frontmatter、未完切片禁标可关闭 | 无结构缺口（继续保持） |
| **Gate 16**（`notes.mjs`） | 16a 封闭三层树与禁 `INDEX.md`；16b 4 行头/状态/骨架/强制 `Alternatives considered`/禁提案标题；16c 归档元数据与 sha256 只追加封条；16d/e `implemented/` 正文出链与禁指会搬家层 | **① 零入链/防孤岛守卫**：任意 `notes/rejected/` 或 `notes/implemented/` 在 `docs/` 零入链全部静默通过；**② 零 `.rgignore` 与入口找法防回归守卫**：删掉 `.rgignore` 或在入口文档删光 ADR 找法全部静默通过；**③ 缺 `notes/{rejected,proposed}/AGENTS.md` 检查**；**④ 零非 Markdown 死指针守卫**：`.ts`/`.mjs`/`.yml`/`.sh` 里指向 `notes/{proposed,implemented,rejected}/*.md` 的路径（如 `semantic-drift-audit` 记过的 `cordis.patch.yml` 残留 `notes/proposed/`）无任何门禁扫描 |
| **反证与 CI**（`probe-gates.mjs` + `.github/workflows/ci.yml`） | 7 条真实克隆负控探针（含 `gate-16-格式违规`、`gate-13-断链` 等），但仅本地手动跑 | **CI 未接入 `pnpm probe:gates`**（`.github/workflows/ci.yml` 跑了 `pnpm check`、`cdp:journeys`、`pack-parity`、`release-smoke`，却未跑只需 ~3 秒的 `pnpm probe:gates`）；且尚无「孤立 `notes/rejected/`」「缺失 `.rgignore`」的真实克隆负控探针 |

### 4.3 顺手暴露的局部文本漂移与边界细节（实施时一并清偿）

- [`_backlog/README.md`](../../README.md) 第 37 行与 [`.agents/skills/pre-push-evidence/SKILL.md`](../../../../.agents/skills/pre-push-evidence/SKILL.md) 第 64 行引用了不存在的 `notes/README.md §〇`（实为 `## 何时写一条 note`）；
- [`_backlog/methods/issue-to-note.md`](../../../methods/issue-to-note.md) 第 41 行把中文小节写成 `§ When to write one`（同文件第 25 行写的是 `§ 何时写一条 note`）；
- [`.agents/skills/report-bug/SKILL.md`](../../../../.agents/skills/report-bug/SKILL.md) 第 44 行不仅含指向已归档 `BUG-120` 原活跃路径的断链，而且其正文判断（「闸门可能压根没看过未跟踪新卡」）本身已因 `BUG-120` 修复而过期；
- [`docs/architecture.md`](../../../../docs/architecture.md) 第 27 行仍写 `左栏 首/事/话/专席 语法`（滞后于 `docs/contracts/product.md` 第 6 行现行行动看板）；
- [`notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md`](../../../../notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md) 第 19 行示例残留真实本机用户名（`--Users-bowhead-ai_dsh_assitant--`），应脱敏为占位符 `--Users-<user>-<repo>--`；
- 另核实非 Markdown 文件中的 2 处路径注释（`probes/cdp/cdp-driver.mjs:9` 明确标注为来源仓路径、`tools/dev/setup.sh:135` 指向 `vendor/dsh/docs/cli-help.md`）均非缺陷——这也验证了非 Markdown 死指针门禁应精准锁定本仓 `notes/{proposed,implemented,rejected}/*.md`（零误报）；
- 另核实 `src/client/{cabinet-panel,memory-hub-panel,routines-panel}.ts` 第 1 行仍有 3 处过时的 `sidebar.panellist` JSDoc 注释；为保持本治理任务**零生产 `src/` 改动、零产物回归面**，留给当前活跃 UX 卡 [`261204-executive-ux-lobby-and-matter-brief.md`](../../../issues/261204-executive-ux-lobby-and-matter-brief.md) 归档收口时或下次客户端切片顺带清理。

---

## 5. 历史否决痕迹考古与 `notes/rejected/` 示范标本挖掘

经用户授权，我们对本仓 `_backlog/_archive/`（23 份已结 issue、8 个归档研究专题）与活跃研究 [`261203-main-vs-sub-conversation-ux/`](../../../research/261203-main-vs-sub-conversation-ux/README.md)、`git log` 以及上游 `vendor/dsh/.agents/notes/rejected/`（8 篇，含 `2026-06-16-typed-event-schemas.md`、`2026-07-26-builtin-timer-promises-for-hand-rolled-sleeps.md` 与 `2026-07-26-dependency-swaps-rejected-by-nih-audit.md`）做了标杆对照与历史考古。

### 5.1 严格筛选门槛（宁缺毋滥，绝不制造噪声）

参照上游 8 篇标杆与 `notes/rejected/AGENTS.md` 进门两条，只有**同时满足四条硬标准**的历史否决才够格升格为独立 `notes/rejected/{class}/` 示范标本：
1. **本仓一手实证**：在本仓真实研究或收口卡中经过源码核验、实机试跑或实验证伪后被明确否决（绝不事后编造备选）；
2. **极高复发诱惑**：不了解这段历史的新维护者或 Coding Agent 极可能按行业「常规最佳实践」或星标榜单再次提议同一路线；
3. **当前已沉入归档黑洞或缺乏独立防线**：其核心证伪数据与重启条件目前埋在 `_backlog/_archive/`（且引入 `.rgignore` 后默认检索不可见），或仅有零散一句话而无系统禁区说明；
4. **可干净挂靠活 `docs/` 合同页**：对对应域合同具有直接防踩坑价值。

> **刻意剔除的伪候选（为什么不收进 `rejected/`）**：
> - `261128-repo-snr-cleanup` / `261203-clear-remaining-yellows` / `BUG-209..364` 等单次修复中的局部修法取舍——属具体实现微调，代码与测试即记录；
> - `fork` 客厅历史建专事、静态 Lite-IFC、默认启用定时 Routine、拆出 `notes-audit` 技能——均已清楚写在各自 owning `implemented/` Note 的 `## Alternatives considered` 中，属单决定内部输掉的备选，不另拆独立 `rejected/` 制造重复；
> - V4 原型 A（Meta Muse）/ B（OpenAI Dots）的视觉风格选择——属产品品味偏好，并非有硬伤的技术错路。

### 5.2 挖掘出的 4 篇示范级历史 `notes/rejected/` 标本（连同既有 `v1-pivot.md` 覆盖 4 类 × 5 种典型形态）

| # | 目标路径（文件名取首次提出日） | 否决原型 | 本仓一手历史出处 | 为什么极易被重提 + 必须沉淀的硬证据 | 活 `docs/` 挂靠合同 |
|---:|---|---|---|---|---|
| 0 | `rejected/architecture/2026-11-27-v1-pivot.md` *(既有)* | 整代路线证伪 | V1→V2 切代实证 | 反复诱惑「加外置语义服务 / 工单引擎 / 自绘侧栏」；既有文件保留并补挂活合同 | `docs/architecture.md` · `docs/contracts/product.md` · `docs/contracts/security.md` |
| 1 | **`rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`** | 生态普查避坑（对标上游 `dependency-swaps-rejected-by-nih-audit`） | `_backlog/_archive/research/261127-personal-agent-ecosystem-diagnosis/261127-lightweight-plugins-borrow-catalog.md` | 维护者搜 `awesome-dsh-plugin` 极易按高星提议装包；实测 34 个样本中 70% 所谓「轻插件」实为 3 万–28.5 万行巨石、GPL-3.0 传染（`dsh-ego-browser` 587★）、Puppeteer/Pro 资产（`dsh-univer-office` 766★）、DOM 魔改（`dsh-annotation` 169★，152 次提交 33 次 `fix:`）、静默公网外传隐私（`zhaoolee/notes` 334★）或已失效 API（`dsh-at-file` 570★）；即便 3 个干净外挂也只允许独立可选 overlay，绝不进核心 `cordis.patch.yml` | `docs/architecture.md` · `docs/contracts/presets.md` |
| 2 | **`rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`** | 伴生 UX 与自造 UI 壳否决（示范 `做现在` 伴生吐出） | [`261204-final-ux-spec.md`](../../../research/261203-main-vs-sub-conversation-ux/261204-final-ux-spec.md) §二/§四 · `_backlog/_archive/settled_issues/261203-hani-hero-headline-customization.md` | 活卡 `261204-executive-ux` 去向为 `none`，归档后研究目录将沉入 `_archive/`；后续改 UI 极易重提「同屏双聊天框右抽屉（13 寸屏挤压 + 抢占 `SourceLinkedReader`/`subagentchat`）」、树状/零列表布局，或在原生 `ui-user-questions` / `ui-layout` / `ui-subagent` / `ui-deliverables` / `ui-workspace` 之外重造 5 套平行 UI 壳，以及篡改 `ctx.locale` 私有字段或用 CSS 伪元素造假 DOM | `docs/contracts/product.md` |
| 3 | **`rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`** | 测试/评测伪最佳实践禁区（含与上游有意分歧证据） | `_backlog/_archive/research/261129-testing-harness-and-agent-eval-architecture/261129-re01-re04-gap-audit-and-eval-methodology.md` §四 · [`docs/testing.md`](../../../../docs/testing.md) §一/§八 | 几乎每轮工程评审都会重提「引 `promptfoo`/`deepeval`/`ragas`/`inspect_ai`」「上行覆盖率 KPI 或 CI `retry: 2`」「把在线 Browser Agent / VLM 截屏自判 / 单跑均分接进 PR 阻断门」；一手实证数据（`60.9%` 行覆盖仅对应 `25.2%` 变异分；在线 Browser Agent `$15–30`/次、同路径 `~20%`、F1 `<30%`；VLM IRS `<5%`、副作用精确率 `6.6%–14.1%`；`n=1` 均分遮蔽 `10.1%–55.2%` 条件负翻转；外部 Eval 14 天默认缓存与 10× 吞错重试）目前全沉在归档研究里 | `docs/testing.md` |
| 4 | **`rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`** | 实测证伪的伪机械门禁（对标上游 `builtin-timer-promises` 实证证伪） | `_backlog/_archive/settled_issues/261130-notes-live-reference-gate.md` · `261130-notes-drift-and-intake-diagnosis.md` · `261130-notes-forgetting-cadence.md` · [`_backlog/triggers.md`](../../../triggers.md) 第 17 行 | 每次治理体检或跨仓借鉴都极易重提「正则禁止 Note 里的数字」「每次 PR 必带 Note 的存在性门禁」「按时间/篇数配额触发归档」「全仓逐文档词数/字节硬门禁」；本仓已实测证伪数字正则（`Day-0 行为` 误报「0 行」、`1,000 行以内` 漏报、同句任意路径静默绕过），并在 `triggers.md` 明确逐文档词数门禁仅在 `docs/` 同类腐化重现时重议 | `docs/policy.md` · `docs/AGENTS.md` |

> **示范价值**：这 5 篇 `notes/rejected/` 恰好横跨 **`architecture`、`feature`、`testing`、`process` 四个核心 class**，涵盖**整代架构证伪、外部依赖普查避坑、伴生产品 UX 否决、测试工程反模式、以及实测证伪的治理伪门禁**五种典型形态；今后任何维护者在写新的 `rejected/` Note 时，打开 `notes/rejected/` 就能直接看到清晰标杆（含完整 `## Problem`、`## Proposal`、`## Alternatives considered`、实证依据与明确可观察的 `## 重启条件`），且全部挂靠在活 `docs/` 合同页上接受 Gate 16 与 Gate 13 双向机械守护。

---

## 6. 下一步收敛结论

上述诊断与历史挖掘证明：**本仓不需要另造第三套 ADR 账本，而需要把「`docs/` 合同原地挂链 ↔ `notes/` 唯一 ADR 正本（含 5 篇示范 `rejected/`） ↔ `_backlog/` 负知识吐出 ↔ Gate 13/16 双向机械兜底」四段彻底咬合。** 完整定案蓝图、三项工程决策裁决、全仓 9 处触达面改造清单、20 篇活跃 Note 挂链映射表、新门禁精确判据与三切片计划见 [完整吸纳与本仓适配蓝图](261204-dsh-native-ssot-absorption-blueprint.md)。
