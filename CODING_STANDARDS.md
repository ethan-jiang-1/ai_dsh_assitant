# CODING_STANDARDS · 判断型代码审查标准

> **读者与定位**：本文件写给低上下文压力的 **fresh-context 代码审查者**（全局 `code-review` 的 Standards 轴），不常驻塞进 `AGENTS.md`。
> **范围红线**：`pnpm lint`、`pnpm typecheck`、`pnpm verify` 已覆盖的机械违规（格式、禁用 API、`export default`、barrel 越界、注释标签等）**一律跳过不报**；本页只管工具判不了的结构与判断问题。每条发现须引用具体 diff hunk 与对应准则/坏味道，标为判断启发（judgement call）。

## 一、七条本仓判断型标准

1. **Deep Modules & Public Seam Discipline（公开面即测试面）**
   - 把复杂度藏在极小公开 interface 后；新增代码优先复用既有公开 Seam，避免再堆出 `1,000+` 行混合多责的协调器或宽接口 God Service。
   - **Deletion Test 优先于行数**：不盲拆高内聚窄接口的真深模块（如 `dream-coordinator`、`ifc-hooks`、`memory-write-facade`）；拒绝把单调用方私有函数抽进浅 helper 抽屉、净增总行数却不收窄公开接口的伪拆分。
   - **禁止**为方便单测往 `src/core/index.ts` 新增仅供测试消费的公开导出，也避免新增直插 `src/host/*` / `src/client/*` 私有实现的脆测试。
   - **门禁语料是全消费面契约**：收紧边界门禁时必须同时覆盖全部真实消费者（runtime `src/`、`tests/`、`tools/`、`checks/`、`probes/`）；新增别名同步所有覆盖 `paths` 的 tsconfig、vitest 配置与生成器（含 `tsconfig.tsx.json`）。只改主语料就会留下看不见的深插。
   - 重切深模块并建好公开 Seam 测试后，直接删掉被覆盖的旧浅层单测（*Replace, Don't Layer*）。

2. **SSOT & 禁止跨层双投影（直击 M8）**
   - 同一业务状态、交付归属、资源错误态或合法动作集全仓只保留一份权威定义（如 `src/shared/cabinet-api.ts`、`allowedGrowthActions`）；宿主与客户端必须消费同一投影。
   - 警惕同一规则在路由、协调器、面板与测试里各抄一份略有不同的 `if`/`switch`。

3. **时序、生命周期与撤销闭环（直击 M9 / M7）**
   - 凡涉异步、并发、取消、失败、撤销、重试、重启或 HMR 卸载的路径，核验锁、租约、staging、内存 Map 与磁盘副作用是否全部收口到一致终态（成功提交 / 失败回滚 / 卸载归零）。
   - **冷启机与清棘轮反回归**：将 fail-open 收紧为 fail-closed 或清零棘轮基线时，必查构造期 / 启机 / 冷重启路径会不会因损坏账本直接抛死插件激活（导致全站 404），并顺手横扫同域兄弟调用点。
   - 警惕「先改内存后落盘失败不回滚」「并发双击双发」「中止后旧回调覆盖新状态」。

4. **Fail-Closed & 单遍归一化（直击 M4 / M5 / M6）**
   - 损坏账本、越界软链与不可解析输入必须显式暴露错误或拒绝（`ReadResult` / `409` / `error` 态），绝不静默折叠为空数组/空对象。
   - 不可信输入的表示变体（大小写、编码、别名、全半角、命名空间前缀）走「单遍解析归一化 → 语义比对」，不在调用点叠加局部字符串特判补丁。

5. **Behavioral What & 独立真值测试**
   - 合同与 Spec 只描述可观察行为差量（`Current -> Desired`）、公开 Schema 与硬不变量，不抄易过期内部行号或历史 `BUG-NNN` 补丁流水。
   - 测试预期值必须来自独立事实源（已知字面量、手算样例、契约条款），拒绝用被测实现同源逻辑重算的同义反复测试。
   - **反假桩失真**：测试 harness 与替身严禁伪造上游 `vendor/dsh` 契约中不存在的字段（如顶层 `SessionSummary.agentPreset`）；负控测试/评测必须在真实挂载被禁能力的运行栈上执行，拒绝「没挂工具所以测不出调用」的戏台型用例。
   - 排障改动应能指向最小化的确定性 Seam 回归测试（先建 2 秒必红信号，再定位修复）。

6. **AI 三层边界与 SDK 风格 LLM Seam**
   - 明确改动属于 Layer 1（确定性逻辑）、Layer 2（编排接线/回放）还是 Layer 3（模型概率行为），每层只认自己的验收门。
   - 新增或修改模型能力调用时，封装在 SDK 风格具名 Seam 函数远侧（如 `consolidateSessionMemory`、`planDreamConsolidation`），不要把 `llm.prepareCall` 散落进协调器控制流。
   - **提示词约束必配代码兜底**：凡写进提示词的硬不变量（禁做操作、目标匹配、边界排除），必须在校验器或宿主边界同步实施确定性拦截，绝不只靠散文提醒或单次 `--mode live` 通过背书。
   - 触及提示词、技能、路由、记忆巩固或 DREAM 的行为改动，必须要求真实模型 `--mode live` 一手证据（或无 Key 时显式 `BLOCKED` + 一键命令交人实跑），严禁接受 `--mode replay` 或刷 SHA pin 充当模型验收。

7. **垂直切片与小提交（防 `Shotgun Surgery`）**
   - 优先单个 fresh context 可独立验收的垂直行为切片；跨 20+ 文件、上千行的批次提交须审视是否可拆分，避免将无关修复与结构变更混捆。

## 二、12 条 Fowler 代码坏味道基线（本仓标定）

仓库明文准则与既有架构决策永远压过以下启发式；其余情况按需点名：

- **Mysterious Name** / **Duplicated Code** / **Feature Envy** / **Data Clumps**
- **Primitive Obsession**（裸字符串代替 `SeatId`/路径/枚举等概念）
- **Repeated Switches**（针对同一状态/类型的 `switch`/`if` 多处复写）
- **Shotgun Surgery**（一个逻辑改动散落大量文件）
- **Divergent Change**（单一超大文件因多个无关原因高频修改，如路由校验与磁盘回滚混居）
- **Speculative Generality**（无第二个真实 adapter 却提前造抽象或为假设需求留钩子）
- **Message Chains** / **Middle Man**（**本仓例外**：`host/roster-bridge.ts` 作为四协调器既定 Cordis 门面不算违规 `Middle Man`，但新增无聚合价值的透传层算） / **Refused Bequest**

## 三、审查体系分工

- **常规非琐碎变更**：使用全局 `code-review` 做 **fresh-context Spec 轴 × Standards 轴并行审查**（两轴独立呈报，不跨轴合并重排）。
- **高危面与 P0/P1 修复**（安全/IFC、知识隔离、核验、并发协调器、`host-fs-gateway`、跨表面共享状态）：在 `code-review` 之外叠加仓内 [`.agents/skills/commit-adversarial-review/SKILL.md`](.agents/skills/commit-adversarial-review/SKILL.md) 4 枪证伪。
