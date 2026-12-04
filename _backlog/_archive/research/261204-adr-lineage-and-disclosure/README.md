---
status: 已定性
opened: 2026-12-04
---

# ADR 脉络、否决记忆与 DSH 原生 SSOT 吸纳调研

> 状态：已定性 ｜ 立题：2026-12-04 ｜ 定性：2026-12-04
> 问题：借鉴跨仓成熟实践与钉住的 `vendor/dsh` 原生机制，本仓当前「`docs/` 现态合同 + `notes/` Agent Note + `_backlog/` 推敲与方法 + Gate 13–16」在 ADR 脉络（「选什么 + 为何不选别的 + 重启条件」）、全仓一致找法与防漂移闭环上存在哪些实测缺口？如何在**不倒退重建 `docs/decisions.md`、尊重既有本地 ADR（默认 `none`、三层树阈值、16 条精兵门禁）**的前提下，完整吸纳这套体系并从本仓历史痕迹中提炼出示范级 `notes/rejected/` 标本？
> 历史消费者：[261204-adr-lineage-dsh-native-ssot.md](../../settled_issues/261204-adr-lineage-dsh-native-ssot.md) · [2026-12-04-adr-lineage-dsh-native-ssot.md](../../../../notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md)
> 产出的卡：[261204-adr-lineage-dsh-native-ssot.md](../../settled_issues/261204-adr-lineage-dsh-native-ssot.md)（已结，2026-12-04）
> 归档：2026-12-04
> 结论：**以纯二层 `vendor/dsh` 原生 SSOT 完整吸纳跨仓精髓并落成全覆盖防漂移闭环**：① 坚持**零 `docs/decisions.md`**，以 `docs/` 现态合同与过程规章页原地挂链本域核心 `implemented/` 与 **100% 活跃 `rejected/`**，以 `notes/` 为唯一 ADR 正本；② 拍定本仓工程防线——仓根 `.rgignore` **双排 `/notes/archived/` 与 `/_backlog/_archive/`**；Gate 16 折入**按 `class` 分层的 `noteOwnerProblems`**（`rejected/` 强制活 `docs/` 入链，`architecture`/`feature`/`testing`/`bug-fix`/`simplification` 强制活 `docs/` 或 `packages/*/AGENTS.md` 入链以杜绝 `notes/README.md` 沦为变相 `INDEX.md`，`process` 允许活过程规章入链，排除自我出链/互链/技能样例表/随包 README/临时卡）、**`adrDiscoveryGuardProblems`**、**`liveNotePointerProblems`**（非 Markdown 源码/YAML 里的 `notes/` 死指针）与**零误报计划体行内词检查**；Gate 14 同步禁止随包分发的 `packages/dsh-smart-assistant/README.md` 外泄仓内 `notes/` 链接；Gate 13 扩面覆盖 `_backlog/`、`packages/*/AGENTS.md` 与 `.agents/skills/`；CI 接入 `pnpm probe:gates` 构成 `v2-gates.test.mjs` + `probe-gates.mjs` 双层永久负控；③ 解开 `notes/AGENTS.md:13` ↔ `_backlog/AGENTS.md:38` 规则死锁，全仓 **12 处入口**统一「ADR 三步标准找法协议」与 `rejected/` 复活三态核销闭环，将「去向默认 `none`」与 `issue-to-note` / `bug-to-fix` 负知识吐出精准融合；④ 从本仓历史档案挖掘 **4 篇跨 `architecture` / `feature` / `testing` / `process` 的示范级 `notes/rejected/` 标本**（连同既有 `v1-pivot.md` 共 5 篇，零 `_backlog/` 易搬家指针，全部挂入活 `docs/` 合同页），在不碰任何生产运行时 `src/` 的前提下以三切片完成治本落地。

## 本方向范围与约束

- 全量只读审计覆盖当前 HEAD 全部 17 篇 Note、`docs/`、`_backlog/`（含用户授权的历史痕迹考古 `_backlog/_archive/` 索引与关键研究/收口卡）、`.agents/skills/`、`checks/` 与钉住的只读上游 `vendor/dsh`（`dsh-v0.2.1-rc.5` @ `b830ec950f`）；严守 `vendor/dsh/` 零修改铁律。
- 全部量化统计、失效实证、规则冲突与 4 篇历史 `rejected/` 示范标本均源自本仓一手源码与真实归档证据（零杜撰）。
- 正式落地已由产出的问题卡 [261204-adr-lineage-dsh-native-ssot.md](../../settled_issues/261204-adr-lineage-dsh-native-ssot.md) 完成三切片收口与归档。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261204-adr-lineage-and-repo-audit.md](261204-adr-lineage-and-repo-audit.md) | **本仓一手盘点、制度考古与历史 `rejected/` 标本挖掘**：17 篇 Note 逐篇定量审计、6 类真实病灶与漂移实证、`vendor/dsh`（1,271 篇 Note / 115 份直链文档 / 8 篇 `rejected/` 标杆）对照、Gate 13–16 盲区解剖，以及从历史档案挖掘 4 篇示范级 `notes/rejected/` 的筛选论证 | 2026-12-04 |
| [261204-dsh-native-ssot-absorption-blueprint.md](261204-dsh-native-ssot-absorption-blueprint.md) | **完整吸纳与本仓适配定案蓝图**：纯二层 DSH-Native SSOT、三项本仓工程决策定案、全仓 9 处「ADR 三步标准找法协议」、20 篇活跃 Note（15 `implemented` + 5 `rejected`）挂链地图、与默认 `none` 协同的 `issue-to-note` 四出口负知识吐出规则、Gate 13/16 机械防线与三切片落地路线 | 2026-12-04 |
