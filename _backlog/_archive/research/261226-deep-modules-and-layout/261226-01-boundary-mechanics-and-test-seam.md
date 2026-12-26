---
topic: 机械入口边界与测试接缝：02 五条规则在本仓的实测映射
intent: 把 02-deep-modules-and-layout 的目录/导入边界路线与现有 Gate 01、客户端域图对账，用导入图实验回答哪几条值得借、哪几条会误伤
---

# M1 · 机械入口边界与测试接缝的实测对账

> 对照来源：外部方法包 `02-deep-modules-and-layout/directory-and-boundaries.md`（本机 `/Users/bowhead/mattpocock-skills/_for_coding_agents/02-deep-modules-and-layout/`，不属本仓）。
> 约束：单包目录接缝已定，不拆新包、不改 tsconfig alias、不新增运行时依赖；`core` 是 module，内部 8 个领域子目录只是 Implementation 的内部 seam，不各自升为公开 module。

## 一、本仓已咬合的齿轮（不重造）

- **Gate 01 的 barrel 纪律已经存在**：[`coreBarrelAccessProblems`](../../../../checks/gates/architecture-boundary.ts) 要求 host/client 触达 `src/core` 只能经 [`index.ts`](../../../../packages/dsh-smart-assistant/src/core/index.ts) / [`types.ts`](../../../../packages/dsh-smart-assistant/src/core/types.ts)，相对深插与 `cabinet-core/*` 别名子路径深插都记问题。它由 [Gate 01 的调用点](../../../../checks/verify/run.ts) 以 `nonCoreSources`（package src 去掉 core 自身）为语料执行，属 lint 层而非解析层；这一残余窗口已在 [单包目录接缝 note](../../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) 记录在案。
- **已有 prove-it-red 负例**：[`tests/checks/v2-gates.test.ts`](../../../../tests/checks/v2-gates.test.ts) 对相对深插、别名深插、types 深插各有一条负例，并断言 `../core/index.ts` / `../core/types.ts` 两条正例为绿。
- **客户端域图是另一类 HOW 门禁**：[`clientDomainGraphProblems`](../../../../checks/gates/architecture-boundary.ts) 要求 Layer 0 `contract/` 只能被共享、同域可互引、禁止跨兄弟域，装配只许 `index.ts` / `apply.ts`；这条与 barrel 互相独立，证明本仓已有「按层/域、按路径静检」的骨架。
- **模块自审口径已写明**：[`docs/testing.md`](../../../../docs/testing.md) 要求「验收与契约测试只锁公开行为边界，不绑死私有实现符号」；[`docs/architecture.md`](../../../../docs/architecture.md) 把 `src/core` 的公开面定义为那两个 barrel。

## 二、五条机械规则逐条映射

| 02 的规则 | 在本仓的落点 | 实测判定 |
|---|---|---|
| `entrypoint-boundary-from-app`（模块外只许 import 根入口） | Gate 01 `coreBarrelAccessProblems`，host/client 全部 40 条 `core/...` import 都走 `index.ts` / `types.ts` | 已有、已咬合；不重造 |
| `entrypoint-boundary-across-packages`（跨包只走对方入口） | 本仓只有一个包、一个 module（`core`）；`core/{safety,roster,...}` 是 Implementation 内部缝，按深模块规范允许内部自由互引 | 不适用；把内部子目录升成公开 module 只会平白增加 seam |
| `tests-through-entrypoints`（测试也只走入口） | `tests/` 共 **7 个文件、11 条** deep import 进 `src/core/**`；另 22 个测试文件已经走 core barrel | **唯一真实缺口**（E2） |
| `tests-folder-is-private`（src 不得 import tests） | 全 `src/` 对 `tests/` 的 import 命中 0 | 未违规；可随同一条规则补，但不是当前痛点 |
| `no-circular`（禁止模块间循环） | 没有循环门禁；按 TS AST 区分 type-only 后，**value 导入图 0 环**，纯 type-only 环 2 条 | **不照搬**：朴素门禁会在今天直接红在无害的类型环上（E3） |

## 三、实验记录

实验脚本只写了 `runtime/tmp/scratch/deep-modules-research/`（scratch、未入树），用仓库自带 `typescript` 编译器 API 跑，不改任何源码。

### E1：Gate 01 会不会被动态 import 绕开？

对 `ts.preProcessFile(text, true, true)` 喂入静态 `import`、静态 `export ... from`、字面量 `await import('./c.ts')`、字面量 `require('./d.ts')`、模板字面量 `import('./e.ts')`，五个说明符全部被采集；只有 `import.meta.resolve('./f.ts')` 不在返回里。结论：字面量动态 import / require 不会绕开 `coreBarrelAccessProblems`；Gate 01 的边界是「静态可读的说明符」而非仅 ES `import` 语法。`import.meta.resolve` 的盲区真实存在，但 host/client 现有 40 条 core import 无一用此形式，且这是 lint-only 门的既知残余窗口，不为此新造大炮。

### E2：测试深插的规模与可迁移性

- 7 个文件 / 11 条 import：`tests/checks/gate4-ask-user.test.ts`(1)、`tests/client/growth-action-parity.spec.ts`(1)、`tests/client/reader-and-markdown.spec.ts`(1)、`tests/core/markdown-scan-invariants.spec.ts`(1)、`tests/core/memory-boundaries.spec.ts`(4)、`tests/core/schema-sync.spec.ts`(2)、`tests/host/host-fs-gateway.spec.ts`(1)。被导入的是 `HEADLESS_CODING_ROWS`、`allowedGrowthActions`、`scanMarkdownLines`、`applyMemoryOperation`、`parseAndValidatePackManifest`、`validateSeatEntry` 等 26 个符号。
- 把 26 个符号写进一个临时消费文件、从 `core/index.ts` 导入、用仓库 `tsconfig.test.json` 的编译选项跑 `ts.createProgram`：**没有 `TS2305`（没有该导出）诊断**（只有我把 type-only 符号写进 `void [...]` 造成的合成报错）。今天已经在 barrel re-export 的符号覆盖了全部深插需求 → 若采纳该规则，迁移是纯 import 路径改写，不需要新增公开面。
- 反向事实：`tests/` 里 46 个文件 import `src/host/`、33 个文件 import `src/client/`。所以这条规则只能**只针对 `core` 这个 module** 生效；把它扩到整个 `src` 会与现有白盒单测结构冲突，没有证据支持。

### E3：循环依赖，value 图干净、type 图有 2 条

以 `packages/dsh-smart-assistant/src` 的 137 个 `.ts/.tsx` 为语料，用 TS AST 对每条静态 import/export 判断 `isTypeOnly`（`import type` 或整组 specifier 全 `type`），值边（含字面量动态 import）单独成图：

- **value 图：0 环**。运行时没有循环初始化风险。
- **全图（含 type-only）：2 环**，都在同一处：
  - `core/roster/types.ts:10`（`import type { ToolPolicyRuleInput }`）→ `core/ifc/tool-policy.ts:12`（值导入 `CABINET_PRESET_IDS`）→ 回来；
  - 另一条走 `core/ifc/tool-catalog.ts:17`（`import type { CabinetPresetId }`）→ `roster/types.ts`。
- 含义：若照抄 02 的 `no-circular` 规则，今天必须处理这 2 条纯类型环。它们被 TS 擦除，无运行时后果，既没有产品级缺陷，也不符合 [`docs/policy.md`](../../../../docs/policy.md)「新机械门禁必须直接消灭可复现的产品级缺陷类」的门槛。**建议暂不新增循环门禁**；若未来要做，必须先把 type-only 边拆开或明确豁免。拆法可另议（把 `ToolPolicyRuleInput` 的归属移动/内联），但不是本轮可 promote 的项。

### E4：barrel 的宽度是一个真问题，但不能用静态指标拍板

[`core/index.ts`](../../../../packages/dsh-smart-assistant/src/core/index.ts) 85 行、63 条 export（62 条 `export *` + 1 条 `export type *`）；[`core/types.ts`](../../../../packages/dsh-smart-assistant/src/core/types.ts) 671 行；core 共 66 个 `.ts`、约 25.5k 行。host/client 共 40 条 core import，全部经两个 barrel。02 把「把整个实现 `export *` 出去的巨型 barrel」列为伪架构；本仓的 barrel 是**唯一被门禁强制的公开入口**，同时其宽度也确实等于整个 core 的所有导出。它是否该拆成多个更小的入口，是**高杠杆且不确定**的 interface 决策，单靠「文件长/导出多」不能裁决——留给 [M3 的 Design It Twice 实验](261226-03-design-it-twice-core-interface.md)。

## 四、可 promote 的候选与止损

### P1（建议做现在）：把 `tests/` 的 core 访问也收到统一入口

- 改 7 个测试文件的 11 条 deep import 到 `core/index.ts`（所有符号已由 barrel 导出；零行为变化）。
- 在 Gate 01 的 check 里把 tests 语料也送进 `coreBarrelAccessProblems`（或等价的独立子检查），并补一条 prove-it-red 负例。语料是 `tests/**/*.ts` 与 `*.tsx`；只约束 core 的入口访问，不约束 host/client internals。
- 预期收益：测试与 host/client 走同一条 seam；内部模块改文件名时，不会让测试跟着耦合到具体文件。成本：一个窄切片 + 一条门禁中负例。
- 风险/边界：若某个测试失败于符号名冲突或循环导入，先停手回报；不扩大白盒单测面。
- 这属于结构性整理，不是修复生产 bug；已由 [M4 深潜审计](261226-04-p1-deep-risk-audit.md) 临时落地实测全绿并回退；随后按产出卡正式落地（含新 gate probe）并在同变更归档。

### P2（不做）：照搬 `no-circular`、`tests-folder-is-private`、跨子域入口

- `no-circular`：见 E3，value 图已经干净；加门禁只会先红在无害类型环上。
- `tests-folder-is-private`：当前零违规；为了零违规新增一条门禁，低于 `docs/policy.md` 的门禁准入门槛。
- core 内部跨子域 import：`core` 是 module，内部子目录不是 module；按 02 的「Depth 属于公开 Interface，不禁止内部拆分」，这是合法内部缝。

### P3（不拍板）：把 core 的公开 interface 切小

见 M3；本材料只给事实，不把「巨型 barrel」直接当罪证。
