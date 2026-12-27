# Agent Note: 机械剥离源码 BUG-NNN 注释、将注释审查并入高危安全复核、未经非劣效消融删减运行态提示词与以同模型辩论充当改动有效门票

Status: rejected — (BUG-NNN) 是 L2 冷库 O(1) 溯源外键不可剥离；坏注释混入高危 4-Shot 复核制造软目标替代漏洞；运行态双层隔离提示词非冗余；同模型红蓝对抗与统一 6 级官僚表不能替代 EVOI 分轨实证

## Problem

引入 `pstack` 反影子散文哲学与业界 AI Agent 控制方法论时，维护者很容易顺手提出四类“看起来更彻底”的治理动作：
1. 在源码注释中批量或“触碰即剥离” `BUG-NNN` 编号，或抽一个全仓通用的只读容错 helper（如 `readOrEmpty()`）以消灭 `src/` 中 36 处 `// fail-open-ok:` 注释；
2. 把代码坏注释 / 抑制检视塞进现有的高危提交前 4-Shot 对抗复核协议，并考虑为注释卫生新增第 18 道正则门禁；
3. 直接以“重复”为由删减 `packs/*/SOUL.md` 与 Tier Persona、或 `presets/assistant/skills/decision-routing/SKILL.md` 与 `snapshot-defaults.ts` 之间的双层指导文本；
4. 用同模型红蓝对抗作为“证明改动有效”的放行门票，或把所有低风险纯减法与高风险运行态改动统一绑上同一张 6 级重型验证表。

这四项提议表面上都在降熵或提质，但经本仓一手源码核查、统计推导与最近 30 个 `src/` 提交实测后均被证伪，且未来维护者仍极可能反复重提。

## Proposal

（被否决的方案原样保留。）
1. 批量或触碰源码时剥除行内注释里的 `(BUG-NNN)` 编号，并将 36 处只读 `// fail-open-ok:` 豁免收敛到一个全仓可调的通用只读容错封装函数；
2. 在 `.agents/skills/commit-adversarial-review/SKILL.md` 的 4-Shot 阻断协议中新增“坏注释 / 抑制检视”条目，或新建第 18 道词法正则门禁扫荡注释；
3. 在未完成运行态非劣效消融前，将 `SOUL.md` / Tier Persona 或 `decision-routing/SKILL.md` / `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE` 合并为单一来源并删去另一侧；
4. 仅凭同模型红蓝对抗结论直接授权治理/提示词改动，或对一切改动无差别套用 18–30 次会话消融的统一 6 级验证门槛。

## 否决理由与一手实证证据

1. **`(BUG-NNN)` 是 L2 冷库唯一 O(1) 溯源外键，且 `fail-open-ok` 是正当 M4 防腐摩擦**：
   - `fixed_bugs/` 在盘热窗按号留最新 60 张，更早卡片出树至 L2 冷史；`git blame` 在本仓多处已被重构与批量修复提交覆写，`pnpm backlog:history <BUG-NNN>` 是唯一能 O(1) 精确还原原卡攻击载荷、证伪假设与五轴修好定义的主键。真正无索引价值的只是 `Round-N` 前缀（全 `src/` 仅 27 行），且实测 `src/` 存在 0 处注释掉的死代码块、0 处无牙 `IMPORTANT`/`HACK`、0 处抑制胶布；最近 30 个 `src/` 提交新增 0 抑制、0 死代码、仅 1 行 `Round-N`。
   - 全仓 36 处 `// fail-open-ok:` 全部带 `owner | approver | expires` 且语义合法。若抽全仓可调的 `readOrEmpty()` 绕过 `ReadResult` 显式判错，失忆的 Fresh Agent 在写路径（如 RMW 读改写）中顺手调用就会直接穿孔 Gate 2 的 `failOpenCollapseRatchetProblems` 防线（曾对应 M4 69 张缺陷卡）。
2. **注释审查混入高危 4-Shot 复核制造软目标替代漏洞**：
   - 抑制指令已由 L2（`.oxlintrc.json` + Gate 2 + `checks/test/lanes.ts`）封死；Gate 6 `exportJsdocProblems` 仅覆盖 `src/index.ts` 与 `src/roster.ts` 公开导出（远非全仓内部 JSDoc）。将注释措辞混入高危复核后，评审代理随手挑两处注释即可凑出合法的 `Adversarial-Review: Decision Changed`，反而挤占抓 P0/P1 安全与并发回归的预算；新增第 18 道正则门禁亦违背 [`docs/policy.md`](../../../docs/policy.md) §二.5 对 Gate 13–16 词法扩容的冻结与 [2026-11-30 伪门禁否决](2026-11-30-note-existence-number-and-doc-wordcount-gates.md)。
3. **运行态两组“看似重复”的文本实为物理架构隔离与两级渐进披露**：
   - `snapshot.ts` 在 `role === 'matter'` 时不注入冻结头 triage，而 `decision-routing/SKILL.md` 独占异步派单与续接细则（两级渐进披露）；
   - `packs/` 允许用户替换或省略 `SOUL.md`，且 Headless / `ephemeral` 会话全程无 `SOUL.md`，因此 Tier Persona 必须 100% 自闭，不能把关键边界单点移进可缺失的 `SOUL.md`。
4. **同模型红蓝对抗仅是 L0 排雷滤网，统一 6 级表则导致分析瘫痪**：
   - 同家族模型自辩存在相关性盲区，无法为“删减后真实运行分布不退化”提供外部经验信息（只能用真源码和逻辑推导证伪坏方案）；
   - `checks/eval/` 的 `--mode replay` 不调用 LLM，全删提示词仍会全绿；旧 `evaluateMigrationGate` 仅支持严格优效模式，100% vs 100% 会死锁于 `CEILING_SATURATED`；将可 1 commit 回滚的文档去重绑上重型会话消融则明显信息价值（EVOI）倒挂。

## Alternatives considered

- **采用 EVOI 三轨证明制 + 修复 `checks/eval/` 真尺子 + 保留 `(BUG-NNN)` 与 `fail-open-ok`**——**采纳**。
  - **L0 廉价排雷滤网**：独立上下文红蓝对抗 + 事前验尸仅用于撞翻事实错误与隐含耦合，绝不当“正收益已证”门票；
  - **轨道 A（语义守恒纯减法）**：适用可 1 commit 回滚的治理文档去重与账本对账，门槛为逐条语义守恒对账表、机械门禁全绿与净字节下降；
  - **轨道 B（真实历史 Diff 盲标回测）**：任何拟新增的研发审查启发式（必须独立于 `commit-adversarial-review`），先从真实 `git log` 随机抽 20–30 个历史生产 diff 由人盲标，须达 0 误杀高价值不变量且精确率 ≥ 80%（且不稀释对照安全漏洞检出）才准试点；
  - **轨道 C（修尺后的定向高重复非劣效消融）**：适用运行态概率性内容面（Persona / `SOUL.md` / Skill），在 `engine: cabinet-host` 真绑席位与 `EVAL_PROMPT_WATCH_PATHS` 覆盖 `patches/`/`headless.patch.yml` 的前提下，取 4–6 条靶标题 + 2 条不相关负控、`repeat >= 10`、`--gate-mode non-inferiority`（硬守零红线负翻转、零雷区、零地板饱和），主观维度走 `--export-blind-pairs` 人工/离线异家族盲审。详见 [`docs/testing.md`](../../../docs/testing.md) §一.5。

## 重启条件

1. **`(BUG-NNN)` 注释迁移**：仅当本仓不再使用 `pnpm backlog:history` 查 L2 冷史，或引入机器可验证、在重构后不断链的独立溯源元数据机制替代注释主键时重议。
2. **源码坏注释专项治理**：仅当抽样最近 30 个真实 `src/` 提交出现系统性注释掉的死代码、无牙护身符或误导性旁白回潮时，才按轨道 B（真实历史 diff 盲标回测）重新评估独立非阻断审查工具；仍不得塞进 `commit-adversarial-review`。
3. **运行态提示词去重**：仅当在轨道 C（真实 `--mode live`、`repeat >= 10`、真绑席位、`--gate-mode non-inferiority`）下拿到完整非劣效证据且覆盖可缺失 `SOUL.md` 与 Headless/`ephemeral` 场景时，才允许删减具体条款。
4. **36 处 `fail-open-ok` 架构重构**：仅当找到不向写路径暴露通用 `readOrEmpty()` 逃生口的类型级物理隔离方案（如编译期区分只读投影句柄与写锁句柄）时重议。

## Consequences

- **守住了安全与溯源底盘**：源码 L2 冷库外键、M4 `fail-open-ok` 到期摩擦、高危 4-Shot 安全复核预算与可插拔 `SOUL.md` 自闭边界全部完整保留；
- **换回了真尺子与轻治理**：治理重心收敛到可 100% 确定性验证的真缺陷（`checks/eval/` `sdk` 误配专席硬拦、`patches/` 监控、`non-inferiority` 模式与 `mistake-classes` 基线 JSON 对账），避免了为假想敌造新门禁或新官僚层；
- **代价**：运行态 Prompt/Skill 的真实效果消融仍需在具备可用 API Key 时显式跑轨道 C `--mode live`；语义层面的“某段散文是否过时”仍依赖周期性收口体检与作者自律。
