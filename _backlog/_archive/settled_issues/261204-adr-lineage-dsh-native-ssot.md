---
status: 已结
opened: 2026-12-04
---

# 推敲：ADR 脉络、全仓统一找法与防漂移闭环（纯二层 `vendor/dsh` 原生 SSOT）

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 结案：2026-12-04 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented — [2026-12-04-adr-lineage-dsh-native-ssot.md](../../../notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md) ｜ 审查：agent — 独立只读 `semantic-drift-audit` 跨面语义自审清零域内发现（域外 2 项转记 `BUG-365`/`BUG-366`）+ 五入口冷启动复核 + 全量 21 篇活跃语料体检 + `pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 全绿 ｜ 可关闭：是

**问题与期望结果：** 完整借鉴跨仓成熟的 DSH-Native SSOT ADR 体系并对本仓 HEAD 做两轮深挖考古后，确认本仓在「写 Note 的格式规矩」之外，**「找得到、挂得住、吐得出、不漂移、不外泄」**存在七重结构性缺口：① **14/15 篇活跃 `notes/implemented/`（93.3%）与 1/1 篇 `notes/rejected/` 在 `docs/` 零入链**（5/15 全活面零入链），`docs/`「需要理由时链过去」沦为空头支票；② 正因无合同挂链，4 篇 UX/槽位 `implemented/` Note、1 处 `docs/architecture.md:27` 已出现真实槽位事实漂移，另 1 篇 `process` Note 残留本机用户名；③ [`notes/AGENTS.md`](../../../notes/AGENTS.md) 第 13 行与 [`_backlog/AGENTS.md`](../../AGENTS.md) 第 38 行字面死锁，直接堵死了 `不做` 卡合法产出 `notes/rejected/` 的通道；④ 本地判据「去向默认 `none`」全仓引用处均未链回 [`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)（违反 [`notes/README.md`](../../../notes/README.md) §本地判据必须带出处），`notes/README.md` 也未链回三层树裁决；⑤ 仓根缺 `.rgignore`、Gate 16 缺按 `class` 分层的入链防孤岛守卫 / 入口找法防回归守卫 / 非 Markdown `notes/` 死指针守卫 / 计划体行内词检查、Gate 14 未防随包 `README.md` 外泄仓内 `notes/`、Gate 13 漏扫 `_backlog/` 与 `.agents/skills/`（实测抓出 `report-bug/SKILL.md` 断链与过期正文、2 处死节号 `§〇` 与 1 处中英混引）、CI 未接入 `pnpm probe:gates`；⑥ 全仓 12 处入口无统一「ADR 三步标准找法协议」，缺 `notes/{rejected,proposed}/AGENTS.md` 与 `rejected/` 复活三态核销闭环，[`_backlog/methods/issue-to-note.md`](../../methods/issue-to-note.md) 与 [`bug-to-fix.md`](../../methods/bug-to-fix.md) 缺负知识吐出闭环；⑦ 历史高价值否决论证（34 插件生态审计、双聊天框与 5 处自造 UI 壳、测试评测伪最佳实践、正则禁数字伪门禁）沉死在归档材料里，缺少示范级 `notes/rejected/` 标本。期望在**坚持零 `docs/decisions.md` 纯二层 `vendor/dsh` 原生 SSOT 且零改动生产运行时 `src/`** 的前提下，通过本卡三切片一次治本。

**当前情况：** 两轮深挖考古、全量 17 篇 Note 一手审计、非 Markdown/CI/发包边界排查、上游 `vendor/dsh`（1,271 篇 Note / 115 份直链文档 / 8 篇 `rejected/` 标杆）对照、全部本仓工程决策定案，以及 **4 篇跨 4 类历史 `notes/rejected/` 示范标本挖掘**均已完成，研究已定性——完整证据见调研目录 [261204-adr-lineage-and-disclosure](../research/261204-adr-lineage-and-disclosure/README.md) 及两份材料：[本仓一手盘点、制度考古与历史 `rejected/` 挖掘](../research/261204-adr-lineage-and-disclosure/261204-adr-lineage-and-repo-audit.md) 与 [完整吸纳与本仓适配定案蓝图](../research/261204-adr-lineage-and-disclosure/261204-dsh-native-ssot-absorption-blueprint.md)。

**未决问题：** 无。全部架构、门禁、发包隔离、CI 与示范标本边界均已定案。

**下一步：** 已结案归档（Slice 1 `d5ba8f1`、Slice 2 `63a2177` 与 Slice 3 + 毕业 Note + 双归档全量收口）；独立只读审计暴露的 2 项域外缺陷建卡 [`BUG-365`](../fixed_bugs/BUG-365-gate-15-closable-regex-misses-inline-blockquote-status.md) 与 [`BUG-366`](../fixed_bugs/BUG-366-shipped-package-readme-links-outside-tarball-docs.md)（已于后续提交 `52e1e96` 修复归档）。

---

## 外部结果三要素

- **触发**：本仓已建好 Agent Note 格式与归档封条，但实测 93.3% 活跃 `implemented/` 与 100% 活跃 `rejected/` 在 `docs/` 零入链、4 篇未挂链 Note 已出现事实漂移、规则死锁堵死 `rejected/` 通道、门禁与 CI 留有 5 类防漂移盲区，且 `notes/rejected/` 仅有 1 篇孤例缺少多类目示范标杆。
- **用户与维护者得到**：一套与 `vendor/dsh` 高度同构、零双源、零孤岛、发包无泄漏的 **纯二层 DSH-Native SSOT ADR 体系**——
  1. 任意冷启动 Agent 或人类维护者从根 `AGENTS.md`、`docs/README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md` 任意入口出发，均可在 **≤ 2 跳**内定位受影响子系统的「现行合同 + 选型理由 + 全部已否决禁区 + 重启条件」；
  2. `notes/rejected/` 拥有 **5 篇覆盖 `architecture` / `feature` / `testing` / `process` 四类的真实历史示范标本**，今后每次推敲与缺陷排查有清晰标杆可循，高价值否决论证不再沉死在归档里；
  3. 每次新增/删除/复活 Note、改 `.rgignore`、在非 Markdown 代码/YAML 留 `notes/` 指针、或在随包 `README.md` 外泄仓内 `notes/`，均有 **Gate 13/14/16 + `v2-gates.test.mjs` + `probe-gates.mjs` + CI** 四重机械兜底。
- **完成条件**：3 个垂直切片全部落地，落成 4 篇历史挖掘示范 `notes/rejected/`（共 5 篇覆盖 4 类）、全仓 20 篇活跃 Note 100% 挂回活拥有者文档、5 篇实测事实/脱敏问题与 4 处断链/死节号清零、Gate 13/14/16 扩充与 CI `pnpm probe:gates` 配齐双层先红后绿负控、`pnpm check && pnpm probe:gates` 全绿、零触碰 `vendor/dsh/` 与生产 `src/`、完成五入口冷启动找法验收 + 全量语料体检 + `semantic-drift-audit` 跨面语义自审与用户验收，落成毕业 Note 并同变更归档本卡与调研目录。

---

## 已知与未决

### 已核验的一手实测与上游对齐基线

1. **本仓既有 ADR 正本（尊重并协同演进，零规则打架）**：
   - [`2026-11-30-agent-note-system-adoption.md`](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)：采纳上游三层树/4 行头/归档封条，**已彻底删除中心化决定索引**；
   - [`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)：卡去向默认 `none`、写 Note 先答「谁拥有这个决定」（`bug-fix` 为例外中的例外）；
   - [`2026-11-30-flat-note-tree-and-subdirectory-threshold.md`](../../../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md)：树固定三层、禁 `INDEX.md`，重开条件写在「浏览失效」而非篇数配额；
   - [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)：防漂移新检查全部折进既有 16 条精兵门禁，不新开第 17 条；
   - [`_backlog/triggers.md`](../../triggers.md) 第 17 行：全仓逐文档词数门禁不做（仅当 `docs/` 同类腐化再出现时重议）。
2. **上游 `vendor/dsh` 原生权威（`dsh-v0.2.1-rc.5` @ `b830ec950f`，只读）**：
   - 1,271 篇英文正本 Note（`proposed` 42、`implemented` 297、`rejected` 8、`archived` 924），**无 `docs/decisions.md`**；
   - `AGENTS.md`（11 处）+ `docs/` **共 115 个文件**原地直链 `.agents/notes/`；
   - `2026-07-19-remove-generated-agent-note-index.md` 亲手删除生成式 Note 索引；`2026-06-20-agent-note-classification.md` 否决文件内分类头并建立源码注释文档引用守卫（`verify-doc-refs.ts`）；`2026-07-26-frozen-agent-note-archive.md` + `vendor/dsh/.rgignore`（屏蔽 `/.agents/notes/archived/`）保住默认搜索信噪比，核心负知识永不按年龄归档。
3. **本仓两轮一手实测基线（2026-12-04）**：
   - 全部 17 篇 Note（`108.5 KB`）：15 `implemented/` + 1 `rejected/` + 0 `proposed/` + 1 `archived/`；16/16 活跃件均含 `## Alternatives considered`，0 处计划体行内词残留；
   - 入链现状：14/15 `implemented/` 与 1/1 `rejected/` 在 `docs/` 零入链；5/15 `implemented/` 全活面零入链；
   - 实测事实与边界漂移：`src/client/` 中 `conversation.composer.dock` 0 命中、`sidebar.panellist` 运行时 0 挂载，4 篇未挂链 `implemented/` Note 与 `docs/architecture.md:27` 保留旧槽位描述；`2026-12-01-cross-repo-audit-workspace-root.md:19` 残留开发者用户名；
   - 实测规则与门禁盲区：`notes/AGENTS.md:13` vs `_backlog/AGENTS.md:38` 规则死锁；`packages/dsh-smart-assistant/package.json#files` 含 `README.md`（需防 `notes/` 外泄且禁作 `noteOwnerProblems` 拥有者）；`.agents/skills/report-bug/SKILL.md:44` 断链且正文判断过期；`_backlog/README.md:37` 与 `.agents/skills/pre-push-evidence/SKILL.md:64` 死节号 `§〇`；`issue-to-note.md:41` 混用英文节名 `§ When to write one`；`.github/workflows/ci.yml` 未跑 `pnpm probe:gates`。

### 排除项与边界纪律（本卡不做）

- 绝不修改 `vendor/dsh/` 任何文件（Gate 5 铁律）；
- 绝不修改已封印的 `notes/archived/` 文件（`manifest.json` 封条铁律）；
- 绝不修改或回填 `_backlog/_archive/` 中的历史归档文件；
- **绝不修改生产运行时 `packages/*/src/` 代码**（零运行时与浏览器打包回归面；`src/client/` 3 处过时头注释留给活跃 UX 卡或下次客户端切片顺带清理）；
- **绝不重建** `docs/decisions.md`、**绝不新增** `notes/INDEX.md` 或生成式 ADR 索引、**绝不增加**文件内 `Domain:` 头或第四层子目录、**绝不新开**第 17 条门禁、**绝不引入**逐文档词数预算门禁；
- `seal-notes-archive.mjs` 跨 commit `--base` 校验暂不强行接入 CI（避免拖慢浅克隆，留待多外部贡献者 PR 阶段按需启用）。

---

## 方案与取舍

### 核心架构：纯二层 DSH-Native SSOT + 三步统一找法 + 负知识与复活闭环

1. **纯二层唯一家（零双源、零后门索引、发包零泄漏）**：
   - **`docs/` 现行合同、主干、指南与过程规章页**：现行事实权威 + **域级 ADR 入口**，原地用极短链接指针挂靠本域核心 `notes/implemented/` 与 **100% 活跃 `notes/rejected/`**（绝不复述长篇推理正文）；随包分发的 `packages/dsh-smart-assistant/README.md` 严禁链接仓内 `notes/`；
   - **`notes/{proposed,implemented,rejected}/{class}/*.md`**：**唯一 ADR 正本**（`## Problem`、`## Decision`/`## Proposal`、`## Alternatives considered`、负知识、重启条件、现在时 `## Testing`）。
2. **全仓 12 处入口统一「ADR 三步标准找法协议」**：
   - **① 查受影响域活合同/主干页**（免猜关键词，顺读该页直链的本域 `implemented/` 与全部 `rejected/` 禁区）；
   - **② 扫 `notes/rejected/` 目录树与 `_backlog/triggers.md`**（3 秒全览全局禁区与重启条件，彻底免疫词汇漂移）；
   - **③ 默认范围检索活跃 `notes/`**（仓根 `.rgignore` 双排 `/notes/archived/` 与 `/_backlog/_archive/`，历史考古才显式传路径）。
3. **与「去向默认 `none`」无缝融合的负知识吐出与 `rejected/` 复活三态闭环**：
   - 解开 `notes/AGENTS.md:13` 死锁，全部本地判据处补链 `2026-11-30-note-intake-owner-first.md`；
   - 明确「默认 `none` 拦平庸重复正面 Note；负知识吐出保易复犯错路」——覆盖 `issue-to-note.md` 四出口（`不做` / `以后做` & `已在别处` / `做现在` 常规备选 vs 伴生独立否决）与 `bug-to-fix.md` §6.2（缺陷排查实证证伪诱人绕行）；
   - 补建 `notes/rejected/AGENTS.md` 与 `notes/proposed/AGENTS.md`，写明 **`rejected/` 复活/退役三态操作闭环**（全盘复活吸收后删 + Gate 13 逼迫合同改链；部分轨复活收窄互链 + 更新合同边界；过时失效删除 + Gate 13 逼迫合同摘链）。

### 三切片推进计划（每片独立先红后绿、独立可绿提交，零碰生产 `src/`）

- **Slice 1（地基、四层宪章、4 篇历史 `rejected/` 示范标本、`docs/` 100% 挂链与按 `class` 分层 `noteOwnerProblems` 闭环）**：
  1. 新增仓根 `.rgignore`（双排 `/notes/archived/` 与 `/_backlog/_archive/`）、`notes/rejected/AGENTS.md`（含复活/退役三态闭环）、`notes/proposed/AGENTS.md`；
  2. 基于本仓一手历史证据落成 4 篇示范级 `notes/rejected/` 标本（**正文严禁链接可搬家的 `_backlog/` 文件**，仅链稳定 `docs/` 合同与 `notes/implemented/`）：
     - `notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`（34 插件生态普查避坑 → 挂 `docs/architecture.md` & `docs/contracts/presets.md`）
     - `notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`（同屏双聊天框右抽屉 + 树状/零列表布局 + 5 处脱离原生 UI 壳 + `ctx.locale` 私有篡改/伪元素假 DOM → 挂 `docs/contracts/product.md`）
     - `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`（重型 Eval 框架 + 行覆盖 KPI/CI retry + 在线 Browser Agent/VLM 进 PR 阻断门 → 挂 `docs/testing.md`）
     - `notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`（正则禁数字门禁实证证伪 + 存在性/时间配额/逐文档词数门禁 → 挂 `docs/policy.md` & `docs/AGENTS.md`）
  3. 在 [`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs) 新增按 `class` 分层的 `noteOwnerProblems`（接 `verify-checks.mjs` 与 `run.mjs` Gate 16），先在未补链态实证咬红现存全部无拥有者入链 Note（13 `implemented` + 5 `rejected`）+ 补齐 [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) 单测负例与 [`tools/maintenance/probe-gates.mjs`](../../../tools/maintenance/probe-gates.mjs) 孤立 `rejected/` 克隆探针；
  4. 按蓝图 §4 挂链地图把 20 篇活跃 Note 全部挂回所属活 `docs/` 与过程规章页，同时就地修准 5 篇 `implemented/` 事实层（4 篇槽位漂移 + `2026-12-01` 用户名脱敏）及 `docs/architecture.md:27`，验证 `pnpm check && pnpm probe:gates` 转全绿。
- **Slice 2（全仓 12 处入口统一 ADR 找法、Gate 13/14/16 全防线与 CI `probe:gates` 永久化）**：
  1. 同步更新根 `AGENTS.md`、根 `README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/README.md`、`docs/AGENTS.md`、`docs/policy.md`、`docs/guides/dev-loop.md`、`notes/README.md`、`notes/AGENTS.md`（解锁死锁 + 补出处 + 升级取代巡检含 `rejected/` 复活三态核销）；
  2. 扩展 Gate 13 扫描范围覆盖 `_backlog/{AGENTS,README,methods}`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/{rejected,proposed}/AGENTS.md` 与 `.agents/skills/*/SKILL.md`，并修复 `.agents/skills/report-bug/SKILL.md:44` 断链与过期判断；扩展 Gate 14 禁止随包 `packages/dsh-smart-assistant/README.md` 链接仓内 `notes/`；
  3. 在 `checks/gates/notes.mjs` 新增 `adrDiscoveryGuardProblems`、`liveNotePointerProblems`（非 Markdown 源码/YAML `notes/` 死指针）与 `noteFormatProblems` 计划体行内词收紧，补全单测负例与 `probe-gates.mjs` 缺失 `.rgignore` 探针，并在 [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml) 接入 `pnpm probe:gates`；经注入先红后绿后跑满 `pnpm check && pnpm probe:gates`。
- **Slice 3（`_backlog/` 负知识吐出闭环 + 技能校准 + 五入口冷启动验收 + 全量语料体检 + 毕业收口）**：
  1. 更新 `_backlog/AGENTS.md`、`_backlog/README.md`（修 `§〇`）、`_backlog/issues/README.md`（开卡骨架增「历史 ADR 与否决边界核对」）、`_backlog/bugs/README.md`、`_backlog/methods/{requirements-elicitation,requirements-synthesis,issue-to-note,bug-to-fix}.md`（落地四出口与缺陷排查负知识吐出闭环 + 修 `§ When to write one`）；
  2. 校准 `.agents/skills/{agent-note-judgment,semantic-drift-audit,pre-push-evidence}/SKILL.md`（修 `§〇`、补 `rejected/` 复活三态核销与收口清单）；
  3. 执行**五入口零上下文冷启动找法验收**、**全量活跃语料体检**（记录进本卡台账，不另建报告文件）与独立只读子代理 **`semantic-drift-audit`** 跨面语义自审；
  4. 落成毕业 Note `notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md`（互链既有 `agent-note-system-adoption` 与 `note-intake-owner-first`，并挂入 `docs/policy.md` 与 `notes/README.md`），经用户业务验收后同变更归档本卡与调研目录。

### 取舍记录

- **舍弃「引入简化版 `docs/decisions.md`（按域短锚表）」**：本仓已删除决定索引且无任何 `#dN` 历史引用，重新引入中央表会违背 [`2026-11-30-agent-note-system-adoption.md`](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md) 已拍定的单一事实源决定并制造多余同步面。
- **舍弃「允许 Note 单向出链或让 `notes/README.md` 统一兜底全部 `implemented/`」**：允许出链自证会让活合同与理由层脱钩；允许 `notes/README.md` 兜底 `feature`/`architecture`/`testing` Note 会把它变相做成被上游明令禁止的 `notes/INDEX.md`。按 `class` 分层强制入链才彻底堵死两种退化。
- **舍弃「把随包 `packages/dsh-smart-assistant/README.md` 纳入 owner 面」**：该文件随 npm tarball 发布，指向仓内 `notes/` 对外部安装者是死链；改由 repo 内 `packages/dsh-smart-assistant/AGENTS.md` 承担包级入口，并由 Gate 14 机械禁止随包 README 外泄 `notes/`。
- **舍弃「在 `notes/rejected/` 强加 `## 重启条件` 机械标题门禁」**：保持 Gate 16b 骨架与上游 `vendor/dsh`（`proposed/` → `rejected/` 原样冻结仅改 `Status:`）100% 兼容；「原方案 / 否决理由 / 重启条件」通过 `notes/rejected/AGENTS.md`、`issue-to-note.md`、5 篇示范标本与评审把守。
- **舍弃「在本卡内顺手修改 `src/client/*.ts` 过时头注释」**：严守治理任务零生产代码变更边界，避免引入不必要的构建/浏览器验证面耦合。

---

## 判据形状

本卡调整/新增五处机械判据（全部折入既有 Gate 13 / 14 / 16 与 `verify-checks.mjs`，零新增第 17 条编号）：

1. **按 `class` 分层的 `noteOwnerProblems`（折入 Gate 16，[`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs)）**
   - **权威事实**：`walkLifecycle(notesRoot, 'rejected' | 'implemented')` 返回的活跃 Note 集合 + 三档活拥有者入链集合（均剥围栏与行内反引号、去 `#anchor` 并按仓根相对路径归一）：
     - `liveDocsFiles` = `docs/architecture.md`、`docs/policy.md`、`docs/testing.md`、`docs/AGENTS.md`、`docs/contracts/*.md`、`docs/guides/*.md`（不含 `docs/README.md`）；
     - `packageAgentsFiles` = `packages/*/AGENTS.md`（不含随包 `packages/*/README.md`）；
     - `processOwnerFiles` = 上述 + 根 `AGENTS.md` + `notes/README.md` + `notes/AGENTS.md` + `_backlog/AGENTS.md` + `_backlog/methods/*.md` + `{checks,tests,probes,tools}/README.md`。
   - **读取方**：`pnpm verify` / `pnpm verify:fast` Gate 16（经 `verify-checks.mjs` 导出，受 `gateWiringProblems` 元门禁监督）。
   - **坏输入**：
     - 任一活跃 `notes/rejected/{class}/*.md` 在 `liveDocsFiles` 中入链数为 `0` → **红**；
     - 任一活跃 `notes/implemented/{architecture,feature,testing,bug-fix,simplification}/*.md` 在 `liveDocsFiles ∪ packageAgentsFiles` 中入链数为 `0`（仅被 `notes/README.md`、`_backlog/`、`.agents/skills/`、根/随包 `README.md`、Note↔Note 或自身出链引用均不算）→ **红**；
     - 任一活跃 `notes/implemented/process/*.md` 在 `processOwnerFiles` 中入链数为 `0` → **红**；
     - 链接仅出现在围栏代码块或反引号内、或 `notes/implemented/` 为空 → **红**；
     - 活 `docs/` 链接了已删除的 `notes/rejected/` 或 `notes/implemented/` → Gate 13 判 **红**（反向双向闭环）。
   - **旧形态**：Gate 16 此前无任何入链守卫；本次新增按 `class` 分层入链守卫，不留豁免开关。
   - **反证**：`tests/checks/v2-gates.test.mjs` 覆盖上述全部正反状态（含拒 `notes/README.md` 兜底 `feature` Note、拒围栏/反引号伪装、拒 `SKILL.md` 样例表、拒随包 `README.md`）+ `tools/maintenance/probe-gates.mjs` 真实克隆注入孤立 `notes/rejected/` 探针先红后绿。

2. **`adrDiscoveryGuardProblems` 与计划体行内词守卫（折入 Gate 16，[`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs)）**
   - **权威事实**：仓根 `.rgignore`、`notes/rejected/AGENTS.md`、`notes/proposed/AGENTS.md`、6 处核心入口（`AGENTS.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/README.md`、`docs/AGENTS.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md`），以及 `notes/implemented/` 围栏与反引号外的正文。
   - **读取方**：`pnpm verify` / `pnpm verify:fast` Gate 16。
   - **坏输入**：`.rgignore` 缺失或未同时排除 `/notes/archived/` 与 `/_backlog/_archive/`；`notes/rejected/AGENTS.md` 或 `notes/proposed/AGENTS.md` 缺失；6 处核心入口中任一处丢失 ADR / `notes/rejected/` 找法指针；活跃 `implemented/` 正文裸文本出现 `TODO`/`TBD`/`待办`/`待实施`/`下一步将`/`接下来将`/`将迁移`/`将新增` → **红**。
   - **旧形态**：找法与 `.rgignore` 纯靠人工记忆；`noteFormatProblems` 仅禁提案期 `##` 标题未查行内计划体词。
   - **反证**：`tests/checks/v2-gates.test.mjs` 覆盖全部缺失/删除/计划体词（及反引号引文放行）用例 + `tools/maintenance/probe-gates.mjs` 真实克隆删除 `.rgignore` 探针先红后绿。

3. **`liveNotePointerProblems`（折入 Gate 16，[`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs)）**
   - **权威事实**：非 Markdown 的源码与配置面（`packages/` 排除 `lib/`、`checks/`、`tools/`、`probes/`）中出现的 `notes/(?:proposed|implemented|rejected)/[a-z0-9/_-]+\.md` 路径字面量。
   - **读取方**：`pnpm verify` / `pnpm verify:fast` Gate 16。
   - **坏输入**：上述任一非 Markdown 文件（如 `cordis.patch.yml` 或 `.ts`/`.mjs` 注释）指向不存在的 `notes/{proposed,implemented,rejected}/*.md` 文件 → **红**；指向存在的真实 Note 或外部仓库 `docs/` 注释（如 `cdp-driver.mjs`）→ **绿**。
   - **旧形态**：无门禁覆盖非 Markdown 文件中的 `notes/` 指针。
   - **反证**：`tests/checks/v2-gates.test.mjs` 注入含 `notes/proposed/2026-12-01-gone.md` 的伪 `cordis.patch.yml` / `.ts` 文件先红后绿。

4. **Gate 14 随包 `README.md` 禁链仓内 `notes/`（[`checks/gates/docs-collab.mjs`](../../../checks/gates/docs-collab.mjs)）**
   - **权威事实**：`packages/dsh-smart-assistant/README.md` 围栏代码块外的正文。
   - **读取方**：`pnpm verify` / `pnpm verify:fast` Gate 14（`docsBacklogLinkProblems`）。
   - **坏输入**：随包 `README.md` 出现指向仓内 `notes/` 的 Markdown 链接或 `notes/{proposed,implemented,rejected,archived}/` 路径引用 → **红**。
   - **旧形态**：Gate 14 仅检查随包 `README.md` 是否提 `_backlog`。
   - **反证**：`tests/checks/v2-gates.test.mjs` 注入含指向 `notes/implemented/` 相对 Markdown 链接的伪 `packageReadme` 先红后绿。

5. **Gate 13 入口链扫描扩面（[`checks/verify/run.mjs`](../../../checks/verify/run.mjs)）**
   - **权威事实**：将 `_backlog/AGENTS.md`、`_backlog/README.md`、`_backlog/methods/*.md`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/rejected/AGENTS.md`、`notes/proposed/AGENTS.md`、`.agents/skills/*/SKILL.md` 纳入 Gate 13 `entryFiles`。
   - **读取方**：`pnpm verify` / `pnpm verify:fast` Gate 13（`docsLinksAndPathsProblems`）。
   - **坏输入**：上述任一入口/方法/技能文件中存在指向不存在文件的相对 Markdown 链接 → **红**。
   - **旧形态**：`entryFiles` 仅含 7 份文件，导致 `.agents/skills/report-bug/SKILL.md` 的 `BUG-120` 断链长期漏检。
   - **反证**：扩面后立即咬红既有 `report-bug/SKILL.md` 断链，修复后转绿。

---

## 验收标准

### Slice 1（地基、四层宪章、4 篇历史 `rejected/` 示范标本、`docs/` 100% 挂链与 `noteOwnerProblems` 闭环）

1. 仓根 `.rgignore` 存在且双排 `/notes/archived/` 与 `/_backlog/_archive/`，实测默认 `rg` 扫得到活跃 `notes/{implemented,rejected}/` 且不混入 `notes/archived/` 与 `_backlog/_archive/`（显式指定路径仍可搜到）；`notes/rejected/AGENTS.md`（含复活/退役三态闭环）与 `notes/proposed/AGENTS.md` 就位。
2. 4 篇源自本仓历史证据的示范 `notes/rejected/`（跨 `architecture`/`feature`/`testing`/`process`）落盘，全部通过 Gate 16a/b 格式检查、均含明确可观察的 `## 重启条件`，且零 `_backlog/` 易搬家路径引用。
3. 按 `class` 分层的 `noteOwnerProblems` 接入 Gate 16：未补链前真实咬红现存全部孤立 Note（13 `implemented` + 5 `rejected`），`v2-gates.test.mjs` 单测负例与 `probe-gates.mjs` 孤立 `rejected/` 探针先红后绿；按映射表将全部 20 篇活跃 Note 挂回活拥有者文档、修准 5 篇 `implemented/` 事实/脱敏问题与 `docs/architecture.md:27` 后，`pnpm check && pnpm probe:gates` 全绿。

### Slice 2（全仓 12 处入口统一 ADR 找法、Gate 13/14/16 全防线与 CI `probe:gates` 永久化）

4. 根 `AGENTS.md`、根 `README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/README.md`、`docs/AGENTS.md`、`docs/policy.md`、`docs/guides/dev-loop.md`、`notes/README.md`、`notes/AGENTS.md` 均清晰一致地陈述「ADR 三步标准找法协议」；`notes/AGENTS.md:13` 规则死锁已解开，`notes/AGENTS.md` §取代巡检明确含 `rejected/` 复活三态核销闭环；本地判据出处已链回 `2026-11-30-note-intake-owner-first.md` 与 `2026-11-30-flat-note-tree-and-subdirectory-threshold.md`。
5. Gate 13 扩展扫描范围后实测先红捕获 `.agents/skills/report-bug/SKILL.md:44` 断链、修复断链并改准过期正文后转绿；Gate 14 随包 `README.md` 禁链 `notes/`、`adrDiscoveryGuardProblems`、`liveNotePointerProblems` 与 `noteFormatProblems` 计划体行内词守卫全部落地，且通过 `v2-gates.test.mjs` 负例与 `probe-gates.mjs` 缺失 `.rgignore` 探针先红后绿验证；`.github/workflows/ci.yml` 已接入 `pnpm probe:gates`。

### Slice 3（`_backlog/` 负知识吐出闭环 + 技能校准 + 全面验收与收口）

6. `_backlog/AGENTS.md`、`_backlog/README.md`、`_backlog/issues/README.md`、`_backlog/bugs/README.md`、`_backlog/methods/{requirements-elicitation,requirements-synthesis,issue-to-note,bug-to-fix}.md`、`.agents/skills/{agent-note-judgment,semantic-drift-audit,pre-push-evidence}/SKILL.md` 全部完成更新：四出口与缺陷排查负知识吐出闭环清晰可执行，`§〇` 与 `§ When to write one` 坏引用全部清零。
7. **五入口零上下文冷启动找法验收**：分别从根 `AGENTS.md`、`docs/README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md` 出发，≤ 2 跳即可定位任意子系统的「现行合同 + 选了什么 + 为何不选别的 + 重启条件」，无需猜关键词。
8. **全量语料体检与语义自审**：按 `agent-note-judgment` §6 完成全部 21 篇活跃 Note（含本卡毕业 Note）与 1 篇冻结归档件的全量体检并记录进本卡台账（不另建报告文件）；经独立只读子代理完成 `semantic-drift-audit` 跨面语义自审并清零发现项。
9. `pnpm check`（`typecheck` + `test` + `verify`）与 `pnpm probe:gates` 全量通过（0 fail、0 skipped），`git -C vendor/dsh status --porcelain` 为空，且 `git diff -- packages/*/src` 为空（零生产代码回归面）。

---

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 · 地基、四层宪章、4 篇历史 `rejected/` 示范、100% 挂链与分层 `noteOwnerProblems` | `.rgignore`、`notes/{rejected,proposed}/AGENTS.md`、4 篇历史挖掘 `notes/rejected/`、`checks/gates/notes.mjs`（分层 `noteOwnerProblems`）、`docs/` 全部合同/主干/指南挂链（20 篇全覆）、5 篇 `implemented/` 事实/脱敏同步、`v2-gates.test.mjs`、`probe-gates.mjs` | 已完成 | 先红实测：`pnpm verify:fast` Gate 16 咬红全部 18 篇孤立 Note（5 `rejected` + 13 `implemented`）；补链与 5 篇事实/脱敏修复后 `pnpm check`（typecheck + 368 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（8/8 命中含 `gate-16-孤立rejected无docs入链`）与 `pnpm verify-notes-archive`（1 封存哈希匹配）全绿；`vendor/dsh` 与 `packages/*/src` 零改动 |
| Slice 2 · 全仓 12 处入口统一找法、Gate 13/14/16 全防线与 CI `probe:gates` | `AGENTS.md`、`README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/{README,AGENTS,policy,guides/dev-loop}.md`、`notes/{README,AGENTS}.md`、Gate 13 扩面 + `report-bug/SKILL.md`、Gate 14 随包 `notes/` 禁令、`adrDiscoveryGuardProblems` + `liveNotePointerProblems` + 计划体词守卫 + 负控、`.github/workflows/ci.yml` | 已完成 | 先红实测：`pnpm verify:fast` Gate 13 捕获 `.agents/skills/report-bug/SKILL.md` 真实断链 `BUG-120`，Gate 16 捕获 5 处未更新入口缺失 ADR 找法指针；补齐入口协议、解开 `notes/AGENTS.md` 死锁、修准 `report-bug/SKILL.md` 与 CI 接入后，`pnpm check`（typecheck + 369 passed/0 failed + 17/17 verify）、`pnpm probe:gates`（9/9 命中含 `gate-16-缺失rgignore`）与 `pnpm verify-notes-archive` 全绿；`vendor/dsh` 与 `packages/*/src` 零改动 |
| Slice 3 · `_backlog/` 负知识闭环、技能校准、五入口冷启动/体检/语义自审与毕业收口 | `_backlog/{AGENTS,README,issues/README,bugs/README}.md`、`_backlog/methods/{requirements-elicitation,requirements-synthesis,issue-to-note,bug-to-fix}.md`、`.agents/skills/{agent-note-judgment,semantic-drift-audit,pre-push-evidence}/SKILL.md`、五入口冷启动验收、全量语料体检、独立只读 `semantic-drift-audit`、毕业 Note 与归档 | 已完成 | 完成 `_backlog/` 四出口负知识闭环与 3 份技能校准（`§〇` / `§ When to write one` 坏引用归零）；落成毕业 Note 并发现修复 Gate 16d `OFF_LIMITS_ALLOWED` 漏放行 `notes/proposed/AGENTS.md` 与 `adrDiscoveryGuardProblems` 补齐全部 4 层宪章检查；通过独立只读 `semantic-drift-audit` 复核并清零域内 10 项漂移（域外 2 项建 `BUG-365`/`BUG-366`），完成五入口冷启动跳数复核与 21 篇活跃语料全量体检，双归档并跑满 `pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 全绿；`vendor/dsh` 与 `packages/*/src` 零改动 |

---

## 收口验收记录（阶段收口体检与三重合验）

### 1. 五入口冷启动找法验收（复核后终态）

| 入口 | 至任一子系统活合同 | 至本域 `notes/implemented/` | 至本域 `notes/rejected/`（含重启条件） | 路径 |
|---|---|---|---|---|
| `docs/README.md` | **1 跳** | **2 跳** | **2 跳**（`rejected/AGENTS.md` **1 跳**） | `docs/README.md` → `docs/<域>.md` → `notes/{implemented,rejected}/...` |
| `AGENTS.md` | **1 跳**（含已补链的 `docs/policy.md`） | **2 跳** | **2 跳**（`rejected/AGENTS.md` **1 跳**） | `AGENTS.md` → `docs/{architecture,policy,testing,contracts/*}.md` → `notes/...` |
| `packages/dsh-smart-assistant/AGENTS.md` | **1 跳**（规则 9 直链全部 6 域合同与 `docs/README.md`） | **2 跳** | **2 跳**（`rejected/AGENTS.md` **1 跳**） | `pkg/AGENTS.md` → `docs/<域>.md` → `notes/...` |
| `_backlog/AGENTS.md` | **2 跳**（1 跳达 `docs/README.md`） | **3 跳** | **1 跳**直达 `notes/rejected/AGENTS.md`（按域 **3 跳**） | `_backlog/AGENTS.md` → `docs/README.md` → `docs/<域>.md` → `notes/...` |
| `notes/AGENTS.md` | **2 跳**（1 跳达 `docs/README.md`） | **1 跳**直达活跃树（按合同 **3 跳**） | **1 跳**直达 `notes/rejected/AGENTS.md`（按合同 **3 跳**） | `notes/AGENTS.md` → `docs/README.md` / `rejected/AGENTS.md` / `_backlog/triggers.md` |

### 2. 全量活跃语料体检（按 `agent-note-judgment` §6，2026-12-04）

- **扫描范围**：全部 **21 篇活跃 Note**（16 篇 `implemented/` + 5 篇 `rejected/` + 0 篇 `proposed/`）+ **1 篇冻结归档**（`notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md`，`pnpm verify-notes-archive` SHA-256 校验通过）。
- **四类处置汇总**：**保留活跃 21 篇**（16 `implemented/` + 5 `rejected/`），**删除 0 篇**，**新归档 0 篇**，**改判 0 篇**。
  - 全部 16 篇 `implemented/` 均拥有独立持久理由与活拥有者入链（Gate 16f 全绿），Slice 1 已完成 4 篇 UX/槽位事实同步与 1 篇路径脱敏，0 处计划体行内词；
  - 唯一边界复核项：`2026-11-28-personal-agent-progressive-cabinet.md` 与 `2026-11-29-ordinary-user-ux-shell-redesign.md` 各自独立持有不同持久契约（前者持有 `SeatSpec.primary`/`.cabinet-desk`/异步非阻塞与动态 Lite-IFC/`memoryRev`/4 条关键负知识；后者持有 `primary-topic`/`ephemeral` 分类与 `action-board.ts` 薄壳），均判**保留活跃**并已互链；
  - 全部 5 篇 `rejected/`（覆盖 `architecture`/`feature`/`testing`/`process` 四类）重启条件均未触发，仍有效阻挡真实复犯路径，均已挂入所属活 `docs/` 合同页。

### 3. 独立只读 `semantic-drift-audit` 跨面语义自审

- 委派零上下文只读 `research` 子代理逐项对照入口链、`docs/`、`notes/`、`_backlog/`、`.agents/skills/` 与源码/门禁实现。
- **当场清零 10 项域内漂移**：`adrDiscoveryGuardProblems` 补全全部 4 层宪章检查；补链使 `AGENTS.md` 与 `packages/dsh-smart-assistant/AGENTS.md` 全域满足 ≤ 2 跳、`notes/AGENTS.md` 与 `_backlog/AGENTS.md` 1 跳达 `docs/README.md`；修准 `.agents/skills/semantic-drift-audit/SKILL.md` `bootstrap.mjs` 路径、`pre-push-evidence/SKILL.md` 4 车道说明、`report-bug/SKILL.md` 与 `_backlog/AGENTS.md` 硬编码标题计数、`packages/dsh-smart-assistant/AGENTS.md` Gate 16 英文校验范围、`docs/testing.md` 台阶 3/4 载体与 §二引文、`docs/policy.md` Gate 15 `bugs/` 摘要、`docs/architecture.md` 与 `docs/contracts/{presets,security,data-model}.md` 退役消息源/工具/六档状态描述，以及 `_backlog/{README,issues/README,bugs/README}.md` Gate 15 真实范围对齐。
- **域外确认缺陷转记建卡（不扩大本卡爆面）**：[`BUG-365`](../fixed_bugs/BUG-365-gate-15-closable-regex-misses-inline-blockquote-status.md)（Gate 15 `^可关闭：\s*是$` 未匹配行内 blockquote 状态行）与 [`BUG-366`](../fixed_bugs/BUG-366-shipped-package-readme-links-outside-tarball-docs.md)（随包 `README.md` 相对链接 `../../docs/testing.md` 越出 tarball；两卡随后于 `52e1e96` 修复归档）。

---

## 关闭条件

- 用户下达实施授权后，Slice 1–3 全部按验收标准完成，`pnpm check && pnpm probe:gates` 全绿，零碰 `vendor/dsh/` 与生产 `src/`；
- 完成五入口冷启动找法验收、全量活跃语料体检（结果记入本卡，不另建报告文件）与独立只读 [`semantic-drift-audit`](../../../.agents/skills/semantic-drift-audit/SKILL.md) 跨面语义自审并请用户业务验收；
- 落成实现 Note `notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md`（与 [`2026-11-30-agent-note-system-adoption.md`](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)、[`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 互链并挂入 `docs/policy.md` 与 `notes/README.md`）；
- 同变更将本卡翻 `status: 已结`、`可关闭：是` 归档至 `_backlog/_archive/settled_issues/`，并将调研目录 [261204-adr-lineage-and-disclosure](../research/261204-adr-lineage-and-disclosure/README.md)（`已定性`）随最后一个活消费者离开原样迁入 `_backlog/_archive/research/`。
