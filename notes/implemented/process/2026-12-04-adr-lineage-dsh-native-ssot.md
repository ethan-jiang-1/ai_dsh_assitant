# Agent Note: 纯二层 DSH-Native SSOT ADR 脉络、全仓统一找法与负知识复活闭环

Status: implemented

## Problem

在完成 [Agent Note 体系采纳](2026-11-30-agent-note-system-adoption.md) 与 [去向默认 none 与 owner 优先](2026-11-30-note-intake-owner-first.md) 之后，本仓具备了「怎么写与怎么封存」的格式规矩，但实战暴露出更深的链路断层——**「找得到、挂得住、吐得出、不漂移、不外泄」五处机制仍缺位**：

1. **活合同与理由层脱钩成孤岛**——绝大多数活跃 `implemented/` 与 `rejected/` Note 在 `docs/` 零入链；`docs/` 的「需要理由时链过去」没有机械抓手，未挂链的 Note 很快与最新槽位/合同事实漂移；
2. **规则死锁堵死负知识通道**——`_backlog/AGENTS.md` 规定 `不做 / 以后做 / 已在别处` 直接 `推敲中 → 已结` 不经过 `待落地`，而 `notes/AGENTS.md` 此前字面限制没有 `待落地` 不得写 Note，导致高价值否决论证只能沉死在归档里；
3. **无统一发现协议与默认搜索降噪**——仓根缺 `.rgignore` 排除归档树，全仓各入口各自为政、缺少一致的 ADR 查找顺序，也缺 `rejected/` 满足重启条件后的复活/退役操作闭环；
4. **门禁与 CI 留有五类可机械化盲区**——Gate 13 漏扫 `_backlog/` 与 `.agents/skills/` 入口、Gate 14 未拦截随 npm tarball 分发的 `packages/dsh-smart-assistant/README.md` 外泄仓内 `notes/`、Gate 16 缺入链防孤岛 / 找法基线 / 非 Markdown `notes/` 死指针 / 计划体行内词检查，CI 未运行 `pnpm probe:gates` 反向对照；
5. **本地判据出处自违**——全仓多处引用「默认 `none`」与三层扁平树却未链回决定 Note，且 `notes/rejected/` 仅有单篇孤例，缺乏跨类目示范标本。

## Decision

**坚持纯二层 `vendor/dsh` 原生 SSOT（零 `decisions.md`、零中心索引）。** 现行事实与域级 ADR 入口住 `docs/`（合同、主干、指南与过程规章页原地挂短指针）；唯一 ADR 正本住 `notes/{proposed,implemented,rejected}/{class}/*.md`；发包随行的 `packages/dsh-smart-assistant/README.md` 严禁指向 `_backlog/`、仓内 `notes/` 或跳出包根（`../`）的相对链接（包级维护入口归 `packages/dsh-smart-assistant/AGENTS.md`）。

**全仓入口统一「ADR 三步标准找法协议」与 `.rgignore` 双排。** 仓根 [`.rgignore`](../../../.rgignore) 排除 `/notes/archived/` 与 `/_backlog/_archive/`（历史考古显式传路径仍可检索）。根 [`AGENTS.md`](../../../AGENTS.md)、[`docs/README.md`](../../../docs/README.md)、[`packages/dsh-smart-assistant/AGENTS.md`](../../../packages/dsh-smart-assistant/AGENTS.md)、[`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md)、[`notes/AGENTS.md`](../../../notes/AGENTS.md) 与 [`_backlog/AGENTS.md`](../../../_backlog/AGENTS.md) 统一规定三步顺序：① 顺读受影响域 `docs/` 合同直链的 `notes/implemented/` 与 `notes/rejected/`；② 扫 [`notes/rejected/`](../../rejected/AGENTS.md) 目录与 `_backlog/triggers.md` 重启条件；③ 在活跃 `notes/` 默认范围检索。

**补齐四层生命周期宪章、解锁负知识吐出与 `rejected/` 复活三态闭环。** 新增 [`notes/rejected/AGENTS.md`](../../rejected/AGENTS.md) 与 [`notes/proposed/AGENTS.md`](../../proposed/AGENTS.md)；解开 `notes/AGENTS.md` 收件死锁，明确 `推敲中 → 已结` 的 `不做 / 以后做 / 已在别处` 卡可直接落 `notes/rejected/{class}/` 或就地补充所属 owner Note；在 [`_backlog/methods/issue-to-note.md`](../../../_backlog/methods/issue-to-note.md) 与 [`_backlog/methods/bug-to-fix.md`](../../../_backlog/methods/bug-to-fix.md) 确立四出口与缺陷排查负知识吐出检视——`默认 none` 拦平庸重复正面总结，绝不拦防复犯负知识。同时在 `notes/AGENTS.md`、[`notes/rejected/AGENTS.md`](../../rejected/AGENTS.md) 与 [`.agents/skills/agent-note-judgment/SKILL.md`](../../../.agents/skills/agent-note-judgment/SKILL.md) 固化 `rejected/` 复活/退役三态核销（全盘复活吸收后删并改合同链、部分轨复活收窄互链、过时失效删并摘合同链），与 Gate 13 断链检查形成闭环。从本仓历史实证提炼四类示范 `notes/rejected/` 标本并全部挂回所属活 `docs/` 合同。

**全部新机械守卫折入既有 Gate 13 / 14 / 16 与 CI（零新增第 17 条门禁）。**

- **Gate 13**（[`checks/verify/run.ts`](../../../checks/verify/run.ts)）：入口链接扫描扩至 `packages/dsh-smart-assistant/AGENTS.md`、`notes/{rejected,proposed}/AGENTS.md`、`_backlog/{AGENTS,README,methods}` 与 `.agents/skills/*/SKILL.md`；
- **Gate 14**（[`checks/gates/docs-collab.ts`](../../../checks/gates/docs-collab.ts)）：禁止随包分发的 `packages/dsh-smart-assistant/README.md` 引用仓内 `notes/` 或使用任何跳出包根（`../`）的相对链接；
- **Gate 16**（[`checks/gates/notes.ts`](../../../checks/gates/notes.ts)）：新增按 `class` 分层的 `noteOwnerProblems`（`rejected/` 须由活 `docs/` 域文档入链；非 `process` `implemented/` 须由活 `docs/` 或 `packages/` `AGENTS.md` 入链，禁止 `notes/README.md`、技能表、随包 README 或 `_backlog/` 卡片冒充；`process` `implemented/` 须由活 `docs/` 或过程规章入链）、`adrDiscoveryGuardProblems`（守 `.rgignore` 双排、四层宪章与 6 处核心入口找法指针）、`liveNotePointerProblems`（守非 Markdown 源码/YAML 中的活跃 `notes/` 死指针），以及 `noteFormatProblems` 对 `implemented/` 围栏与反引号外计划体行内词的检查；
- **CI**（[`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)）：在 `pnpm check` 的 `tests/checks/gate-sampling.test.ts` 中固定执行 `pnpm probe:gates` 真实克隆反向对照。

## Alternatives considered

**引入简化版中心决定索引（`decisions.md` 按域短锚表）**——否决。本仓已于 [Agent Note 体系采纳](2026-11-30-agent-note-system-adoption.md) 删除中心决定索引且无任何 `#dN` 历史引用；重建中央表会再造第二事实源并让无关 ADR 变更争抢同一文件。原地挂链到所属域 `docs/` 合同已能实现 ≤ 2 跳零猜词直达。

**允许 Note 自身出链自证，或允许 `notes/README.md` 兜底所有活跃 `implemented/`**——否决。单向出链会让活合同与理由层脱钩，无法倒逼改合同时看见旧决定与禁区；让 `notes/README.md` 兜底 `architecture` / `feature` / `testing` 会把它变成被禁止的中心 `INDEX.md`。按 `class` 分层强制活拥有者入链同时堵死了两种退化。

**把随包 `packages/dsh-smart-assistant/README.md` 纳入 owner 面**——否决。该文件随 npm tarball 发布给外部安装者，指向仓内 `notes/` 只会产生死链；包级维护入口与随包说明必须物理拆离。

**在 `notes/rejected/` 强加 `## 重启条件` 机械标题门禁**——否决。上游 `vendor/dsh` 允许 `proposed/` → `rejected/` 仅改 `Status:` 原样冻结，机械强加新标题会破坏这套生命周期兼容性；重启条件归属 `notes/rejected/AGENTS.md`、示范标本与评审把关。

**新开 Gate 17 或引入逐文档词数硬预算**——否决。遵循 [防漂移机械门禁固化](2026-12-03-anti-drift-guardrails.md) 保持 16 条精兵门禁总表稳定，并继续遵守 [散文数字/存在性/词数伪门禁否决](../../rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)。

## Consequences

所有活跃 `implemented/` 与 `rejected/` Note 都绑定到了真实消费它们的活拥有者文档：从代码与文档三主入口（`AGENTS.md`、`docs/README.md`、`packages/dsh-smart-assistant/AGENTS.md`）出发，最多 2 跳即可直达任一子系统的「现行合同 + 选型理由 + 已否决禁区 + 重启条件」；从过程入口（`_backlog/AGENTS.md`、`notes/AGENTS.md`）出发，1 跳即达 `docs/README.md`（域路由总图）与 `notes/rejected/AGENTS.md`（全局禁区入口）。删除或复活一条 `rejected/` 时，Gate 13 与 Gate 16 双向联锁逼迫同步更新合同链接。

代价是新增或退役任意活跃 Note 时必须在同一次变更里同步维护活拥有者文档的短指针，且删除/移动四层宪章或 `.rgignore` 会立刻触发红灯。规则面由 `notes/AGENTS.md`、`_backlog/methods/issue-to-note.md` 与 `agent-note-judgment` 共同维护，仍需在每次阶段收口通过只读 `semantic-drift-audit` 检查机械门禁看不见的语义漂移。

## Testing

[`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts) 覆盖 `noteOwnerProblems`（含拒 `notes/README.md` 兜底非 `process` Note、拒围栏/反引号伪装、拒空语料）、`adrDiscoveryGuardProblems`（缺失 `.rgignore`/单边缺失/缺宪章/缺入口指针）、`liveNotePointerProblems`（非 Markdown `notes/` 死指针）、`noteFormatProblems`（计划体行内词与反引号放行）及 Gate 14 随包 README `notes/` 禁令的负例单测；[`tools/maintenance/probe-gates.ts`](../../../tools/maintenance/probe-gates.ts) 在真实隔离克隆中执行含 `gate-16-孤立rejected无docs入链` 与 `gate-16-缺失rgignore` 在内的反向对照探针，并接入 `pnpm test:checks` 与 CI；`pnpm check && pnpm probe:gates && pnpm verify-notes-archive` 为全量验证地板。
