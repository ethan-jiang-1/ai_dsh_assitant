# Agent Note: 对 Agent Note 施加散文数字正则门禁、PR 存在性门禁、配额归档与全仓逐文档词数门禁

Status: rejected — 正则禁散文数字经实测同时高误报与高漏报且可被同句塞路径静默绕过；Note 存在性门禁与配额归档制造凑数噪音；逐文档词数门禁暂不做，直到 `docs/` 同类腐化重现

## Problem

在把 `notes/` 建成高信噪比决策记忆的过程中，每次治理复盘或借鉴其他仓库制度时，最容易被重新提议的四项「看起来更硬」的机械门禁是：
1. 用正则门禁禁止 `notes/implemented/` 正文出现裸数字（或要求数字必须同句带 owner 路径），以防「客户端 `<1,000` 行」这类旧预算腐烂；
2. 加一道存在性门禁，要求每次非平凡 PR 或每张 issue 卡关闭都必须新增一篇 Agent Note；
3. 按时间（如 30/90 天）或篇数配额（如每批必须归档 N 篇）自动触发 Note 归档，或另开独立的 `.agents/skills/notes-audit` 技能与独立体检报告文件；
4. 照搬全仓逐文档词数/字节硬预算清单（`doc-budgets.json`），把所有 `docs/` 文件锁在固定上限内。

四项提议的动机都真实（防漂移、防遗漏、防膨胀），但机械落点均已被本仓实证证伪或与上游哲学冲突。

## Proposal

（被否决的方案原样保留。）
1. 在 Gate 16 中新增正则检查：凡 `notes/implemented/` 正文出现数字（行数、套件数、预算值等）且同句未附路径链接即判红；
2. 在 PR/结卡门禁中要求每次多文件改动或每张已结卡必带 `notes/implemented/` 产出；
3. 规定超过固定天数或超过篇数配额即强制归档 Note，并单建 `notes-audit` 技能与每次体检的独立 Markdown 报告文件；
4. 为全仓 `docs/` 引入固定逐文档词数/字节硬天花板门禁。

## 否决理由与一手实证证据

1. **正则禁散文数字门禁在实施前即被实测证伪**：在 `notes/implemented/` 中文散文上实跑候选正则后确认三重致命缺陷——① **误报**：`Day-0 行为` 会被读成「0 行」；② **漏报**：`1,000 行以内` 这种真正会腐烂的旧预算因千分位逗号或中文语序反而漏检；③ **可 trivial 绕过**：同句里随便塞进任意一个真实路径就能静默通过。一个既误报又漏报还能被一行无关链接闭嘴的门禁，只会训练作者凑格式而非说真话。
2. **Note 存在性门禁把语义判断错配成机械红灯**：上游 `vendor/dsh` 明确论证「这次改动是否留下代码、测试与现行文档解释不了的持久权衡」只能他证语义判断，机械做不到；硬上存在性门禁只会催生大量凑数 Note，反手把清理成本推给归档纪律，形成昂贵循环。本仓入口又是 issue/bug 驱动，反而需要确立「去向默认 `none`，写 Note 先答谁拥有这个决定」（见 [卡的去向默认 none](../../implemented/process/2026-11-30-note-intake-owner-first.md)），再用负知识吐出检视兜底高价值 `rejected/`。
3. **按时间或篇数配额归档违背上游冻结铁律**：上游 `2026-07-26-frozen-agent-note-archive.md` 明确规定，基础边界、持久化/线缆语义、安全规则、高诱惑反模式与未决重启条件**不论年龄与字数一律保持活跃**；机械配额会把仍在约束开发的架构 ADR 提前封印进 `notes/archived/`。同时另建 `notes-audit` 技能会与 [`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md) 职责重影，独立体检报告文件本身就是必然漂移的第二份台账。
4. **全仓逐文档词数门禁当前弊大于利**：上游 `2026-07-04-doc-tiers-and-budgets.md` 明确否决对生长型参考文档一刀切设顶（会惩罚合理事实增长并诱发机械提顶）；本仓 `docs/` 当前极薄精简（`docs/README.md` 仅 ~2.2 KB），在未重现系统性文档堆砌前引入全仓词数清单只会增加无谓配置维护税。

## Alternatives considered

- **把「真能机械判的一半」变成硬门禁，把「语义判断的一半」交给校准规则与阶段体检**——**采纳**。
  - **可机械的硬门禁（折进 Gate 13 / 14 / 16，不新开第 17 条）**：封闭三层树与禁 `INDEX.md`、4 行头与强制备选、计划体标题与行内词、`implemented/` 正文路径/链接解析与禁指会搬家层、按 `class` 分层的活拥有者入链（`noteOwnerProblems`）、非 Markdown `notes/` 死指针（`liveNotePointerProblems`）、`.rgignore` 与入口 ADR 找法守卫（`adrDiscoveryGuardProblems`）、以及 sha256 只追加归档封条；
  - **语义判断的执行者**：保留 [`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md) 唯一判断技能，触发点挂在根 [`AGENTS.md`](../../../AGENTS.md) 规则 11（新 Note 触发取代巡检、阶段收口触发全量体检，结果直接写入收口卡台账，绝不单开报告文件）；数字禁令与精简纪律留在 [`docs/AGENTS.md`](../../../docs/AGENTS.md) slop 清单与 [`notes/implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md)。详见 [Agent Note 体系采纳](../../implemented/process/2026-11-30-agent-note-system-adoption.md) 与 [`docs/policy.md`](../../../docs/policy.md)。

## 重启条件

1. **常驻入口文档词数/字节预算门禁**：仅当 `docs/` 常驻入口（如根 `AGENTS.md`、`docs/README.md`、`docs/architecture.md`）再次出现系统性规则堆砌与篇幅失控时重议（与 `_backlog/triggers.md` 登记项保持一致），且即使重启也只锁易堆砌的常驻入口，绝不锁生长型参考面或 Note；
2. **Note 准入抽查或更高频治理**：仅当活跃 `implemented/` 语料增长到数百篇、阶段收口全量体检无法在一次评审中通读完毕时，才重新评估更结构化的分域巡检机制；
3. **散文数字正则门禁**：除非文档改为机器可读的结构化 schema 而非自由中文散文，否则永不重启。

## Consequences

治理体系避免了高误报伪门禁与形式主义凑数 Note，所有 16 条精兵门禁都保持「一红必真错、每门皆有真实负控」的高信噪比；代价是「散文里有没有写过期数字」「某条改动该不该写 Note」这两类语义判断依然依赖作者自律、阶段收口体检与跨面语义自审。
