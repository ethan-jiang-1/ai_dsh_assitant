---
topic: Design It Twice 实验：core 公开 interface 的三套互斥方案与取舍
intent: 用三个 fresh-context 设计者、同一问题空间、互斥硬约束试验 core 入口形状；按 Depth / Locality / Seam 对比，给出强推荐并停在人类拍板
---

# M3 · Design It Twice：core 公开 interface 的三套互斥方案

> 方法对照：外部 02 方法包 `design-it-twice.md`。
> 实验事实：三个独立 fresh-context subagent（未见过彼此提案，也未见过任何候选草图）拿到同一组源码事实与同一问题，各自被施加一条互斥的硬约束；只读、不改代码。本页是主编的综合比较，三段提案正文在各 subagent 的回复里。

## 一、问题空间（给人类看的同一份硬约束）

**问题**：`src/core` 的公开 interface（入口数量、每个入口暴露什么、类型层与运行时层如何区分、怎样继续被机械门禁守住）应该是什么形状，才能让 host / client / 测试用最小的学习面获得最大的行为杠杆？

**固定事实**：

- 单包 `packages/dsh-smart-assistant`；`src/core` 是零 `@deepseek-ai/*` 依赖的纯领域核：66 个 `.ts`、约 25.5k 行、8 个内部领域子目录（safety / verify / roster / knowledge / growth / brain / dream / ifc）。
- 今天是两个入口：`core/index.ts`（85 行；62 条 `export *` + 1 条 `export type *`）与 `core/types.ts`（671 行）；Gate 01 的 `coreBarrelAccessProblems` 强制 host/client 只准走这两个文件，client 只准 `import type`（Gate 7b）。
- 40 条 host/client core import 全部走两个入口；22 个测试文件走 barrel；7 个测试文件（11 条 import，26 个符号）深插 core 子目录，26 个符号今天全部已由 barrel 重导出。
- 约束：不拆新包（[2026-12-10 单包目录接缝 note](../../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)）；不新增运行时依赖；不引入 tsconfig alias；core 有独立 `tsconfig.core.json` 严格程序；tsdown 打包 core；发布产物不暴露 core 子路径。

**三条互斥硬约束**（每案只给一位设计者）：

- A 极小表面积：入口总数 ≤3，每个入口压榨最大 leverage，内部子目录一律不公开。
- B 最大扩展性：每个能力都有小的精准入口，新增能力零改中心清单，路径规则化。
- C 高频零样板：最常见路径一个默认入口一眼写对，低频能力才多一步。

## 二、三套提案（只述要点，均未落地）

### A · 极简 façade：`openCore(env) → Core` 能力对象

- **Interface**：两个入口。`index.ts` 只导出 `openCore(env: CoreEnv): ReadResult<Core>` 与 `Core` 能力对象：`view()`、`guard(req): ToolVerdict`、`verify(req): ReadResult<VerifyVerdict>`、`applyMemory(req): ReadResult<MemoryReceipt>`、`rotateSeat(req, host: RotationPorts)` 等；`types.ts` 是唯一 type 入口。不变量：读用五态 `ReadResult<T>`（`absent` 不是空）；`decide*` 与 `guard` 纯且总；写必须带 `expectedRevision`、原子、失败补偿回滚，失配走 conflict 零改动；合法顺序 `view → decide → apply`；只有编程违约才 throw。
- **Caller usage**：host `const o = openCore({ cabinetHome, deskDir }); if (o.kind !== 'ok') ...; const core = o.value; core.view(); await core.rotateSeat(req, hostPorts)`；client 只 `import type`；测试用临时目录走同一个 seam。
- **Hidden complexity**：路径/软链判定、原子写、schema 与 pack lock、6 步轮转、记忆提案生命周期与 lease、FTS5/JS 回退、IFC 策略合并/taint/审批/预算/熔断、核验门链等全部 8 域行为。
- **Dependency & adapters**：in-process 判定无 adapter；local-substitutable 文件树用真实临时目录，唯一现成 adapter 是 `SafeBoundaryFs`，不把它抬进 interface；DSH session/schedule/model 不归 core，宿主注入 `RotationPorts` 等端口；无 true-external。
- **Trade-offs**：Leverage 最高——学 2 个入口与 3 条规则拿 8 域行为；最弱是手写 façade 会成为瓶颈/上帝对象、输入类型可能把复杂度推回 `types.ts`；且 40 条 host/client 导入 + 现有一大批测试要改成对象式，迁移面极大。

### B · 最大扩展性：每能力目录一对 `public.ts` / `public.types.ts`

- **Interface**：删掉两个根 barrel；每个能力目录即一个 module，入口与实现同处：`roster/rotation/public.ts` 显式具名导出 `executeSeatRotation(ports, input): Promise<SeatRotationOutcome>`，`public.types.ts` 只放可移植类型（禁 node 导入、禁导入 Implementation）；入口数量 = 能力数 × 2、无上限、新增领域只加目录。core 内跨 module 只能走对方的这两类入口；client 只能 `import type` `public.types.ts`。新增 `tsconfig.core-types.json`（`types: []`）验证类型层不引 Node。
- **Caller usage**：`import { executeSeatRotation } from '../../core/roster/rotation/public.ts'` + `import type { RotationPorts } from '.../public.types.ts'`；测试换 ports 走同一入口。
- **Hidden complexity**：同 A 的八域行为；调用方只需知道「一个能力操作 + 它的 input/outcome」。
- **Dependency & adapters**：in-process 无 adapter；文件/时钟/索引以 local-substitutable 走真实替身；DSH session/workspace/schedule 的 remote-owned 由 host 侧 `RotationPorts` 等 adapter 承接；无 true-external。
- **Trade-offs**：新能力只需加目录、Locality 最强；但公开 seam 从 1 个变成「能力数 × 2」，与 02 自己「Seam 越少越好」相冲突；Gate 01 的白名单要从路径约定重写、`docs/architecture.md`/`docs/policy.md` 要改，40 条 import 迁移；且路径门禁无法证明 Depth（胖入口/照抄内部 export 也能过）。

### C · 高频零样板：默认动词 + `advanced` 命名空间

- **Interface**：仍只两个入口。`index.ts` 写成 `export type * from './types.ts'` + 少量具名默认动词（例：`resolvePrimarySeat`、`resolveEffectiveCapabilities`、`checkHardGuardSync`、`isOk`）+ `export * as advanced from './advanced.ts'`（现有 62 条导出搬进 advanced）；默认集冻结并禁 index 顶层 `export *`；`types.ts` 仍是浏览器唯一类型窗。调用方默认只需 `import { resolveEffectiveCapabilities, advanced } from '../core/index.ts'`，低频才写 `advanced.foo()`。
- **选词证据（提案自带测量）**：host 侧共 308 个名字 / 472 条按文件去重引用，top-20 只覆盖 23.5%，分布极平，所以不是按频率挑 top-N，而是按「整件事」的动词挑。
- **Hidden complexity**：仍藏住 66 文件 / 8 域；默认动词把主理人决议、路径规范化与软链逃逸、五态结果、revision 冲突压进一个签名；`advanced` 是逃生口，多一个点 = 「用机制原语」。
- **Dependency & adapters**：全部 in-process；文件树 local-substitutable，不造第二个 fs adapter；host 是唯一运行态 adapter，client 只是类型消费者；无 true-external。
- **Trade-offs**：常见路径最短、默认集可机械冻结（新增 `coreDefaultSurfaceProblems`、Gate 7b 收紧 client specifier）；但 23.5% 的平坦分布说明「少数默认动词覆盖多数调用」并不成立；冻结名单会漂；其余所有调用都要改写成 `advanced.foo`，迁移面也不小。

## 三、三尺对比与强推荐

| 尺 | A 极简 façade | B 每能力入口 | C 默认 + advanced | 现状（两 barrel） |
|---|---|---|---|---|
| **Depth（leverage / 学的 interface）** | 最高：2 入口 + 5 个操作方法 | 中：每个能力一个深入口，但入口数很多 | 中：默认层小，逃生口仍宽 | 中：一个 barrel 宽，但按名导入即可 |
| **Locality（改动集中）** | 中央 façade 会成为改动热点 | 最强：能力与入口同目录 | 默认清单集中，容易漂 | 强：core 是唯一 module |
| **Seam placement** | 一个 seam 移到 `openCore`；迁移最重 | seam 数爆炸、Gate 要重写 | 保留一个 seam，但新增默认层 | **一个 seam，已被 Gate 01 咬住且有负例** |

**强推荐：不采用三套重切方案中的任何一套；维持现有的 `index.ts` + `types.ts` 两入口，只采纳 [M1 的 P1](261226-01-boundary-mechanics-and-test-seam.md)（把 7 文件 / 11 条测试深插改走 barrel，并让 Gate 01 检查覆盖 `tests/`）。**

理由：

1. **没有观测到的摩擦**。同一轮 [M2 热点巡检](261226-02-hotspot-scan-and-method-fit.md) 对最高 churn 的 12 个源文件做了 fresh-context 走读，0 个浅簇候选；没有证据表明 `core/index.ts` 的宽度正在拖慢任何真实改动。
2. **深度不等于窄**。当前 barrel 是「真封装 + 门禁」的入口，不是 02 所骂的「拿 `export *` 冒充深模块的假 barrel」：实现厚度是真的（25.5k 行、8 域算法/状态机），host/client 无法绕过入口。三套方案都只是把同一个 interface 换个形状重新分配，没有提出可度量的 leverage 增益。
3. **迁移成本与收益不对称**。A 要改 40 条 host/client 导入与大批测试成对象式；B 要推翻已定的 Gate 01/两入口规则并改文档门禁；C 要改大多数调用为 `advanced.*` 并新增冻结门禁。三者都拿不出今天会修掉的具体缺陷；违反 02 自己「只对高杠杆、拿不准时用，不为每个 helper 开 subagent」「冷代码不动刀」的刹车。
4. **02 的 seam 极简主义也指向现状**：一个 module 一个公开 interface、seam 越少越好。B 的「能力数 × 2 入口」正好反着来；A 与 C 的收益只是推测。
5. 若未来出现了明确的高 churn Spec 或用户点名痛点，再拿这三案里的元素作为起点；**本实验的硬停手线是：本页未改任何生产代码，选不选、选哪套由人类拍板。**

## 四、方法本身的复盘

- 三个 fresh-context 设计者确实给出了形状激进不同的三案（对象 façade / 按能力目录公开入口 / 默认动词+逃生口），不是同一方案的三个换皮，说明「互斥硬约束 + 隔离简报」对防锚定有效。
- 但成本不低（3 个 subagent + 它们各自读源码）；只对这类全仓唯一高杠杆 interface 用过一次才合理，不值得流程化到每个 helper。
- 输出停在人类决策；三案的共同空白（都没有回答「改变后 host 究竟少学什么」）恰好支持「现状不改」的强推荐。
