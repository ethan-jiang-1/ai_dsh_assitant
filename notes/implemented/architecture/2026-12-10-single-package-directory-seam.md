# Agent Note: 单包目录接缝——收回双包物理分层，收敛到 `src/core/` barrel 纪律

Status: implemented

## Problem

V2 切代把领域纯核拆成独立 workspace 包（`private: true`，构建期 tsdown 内联进分发包，现已并入 [`src/core/`](../../../packages/dsh-smart-assistant/src/core/)），边界判据是「是否 `import '@deepseek-ai/*'`」。这笔投资押在一个期权上：将来出现第二个适配器（IM 渠道 / 独立控制面）时直接复用纯核。

实证盘点后，期权与代价两头都变了形：

1. **接缝是假的**：运行时消费者只有 `dsh-smart-assistant` 一个适配器（host 20 文件 value 导入、client 9 文件全 `import type` 编译期擦除、维护 CLI 走相对路径绕开包说明符）；[V2 切代 note](2026-11-28-v2-cabinet-epoch-cutover.md) 里的「IM 渠道 / 独立控制面」只出现在 `## Problem` 的动机句，`## Decision` 从未把第二适配器列为交付物，零代码零提案。
2. **纯核认识 DSH 的形状**：`CabinetPresetId` 字面量、原生工具名表、`schedule` snake_case 线格式与会话概念已烤进纯核类型与签名——「零 DSH」只是导入级真实，第二适配器仍须满足 DSH 形状契约，复用期权**双重失效**。
3. **代价是真金白银**：内联构建机制（`alwaysBundle` + `dts.resolve`）、双包版本锁步、workspace/private 簿记，以及约 30+ 个按键控路径的门禁/配置/测试文件（指纹基线、负控夹具、相对导入测试、根 tsconfig 映射）。

## Decision

**收回包级物理接缝，保留模块级接缝。** 原独立包 `src/` 并入 [`packages/dsh-smart-assistant/src/core/`](../../../packages/dsh-smart-assistant/src/core/)，宿主/客户端改**相对导入**（按域入口 `../core/<domain>/index.ts` / `../core/types.ts`；聚合桶 `../core/index.ts` 仅 tests）——不再以 `cabinet-core` 为主说明符；该别名现在只作为 tsconfig/vitest 路径别名供 tests/CLI 使用，说明符与磁盘结构必须一致，幻影包名会反噬「一眼能懂」的初衷。目录接缝替代包接缝，五条机器保证以目录形式续存：

1. **Gate 01 目录化**：`coreDir` 指向 `src/core/`，收集器随迁；导入扫描是**唯一**纯度守卫（旧的四依赖段 `cabinet-core/package.json` 扫描退役——合并后的 manifest 合法持有 `@deepseek-ai/*` peer deps）。
2. **barrel 目录门禁**（新增 `coreBarrelAccessProblems`）：运行时 `src/` 只能经 8 个按域入口 `src/core/<domain>/index.ts` / `types.ts` 触达纯核；tests 可经 `src/core/index.ts` 聚合桶；`cli.ts` 仅 CLI 脚本与 tests；相对深插与别名子路径深插双拦，配 prove-it-red 负例，语料覆盖 runtime `src/`、tests、tools、checks、probes（详见 [core 按域入口与全消费面 Gate 01 语料](2026-12-28-core-domain-entrypoints-and-gate-01-corpus.md)）。
3. **core 独立 typecheck 道续存**：`tsconfig.core.json`（严格旗标逐字不变）由根 `typecheck` 仍跑独立程序。
4. **发布自闭改由产物与闭合校验守**：Gate 12 的 `lib/` 零 `cabinet-core` 说明符条款退役（恒真空转），由 `publishedClosureProblems` / `builtEsmExportProblems` / release-smoke / export-dist 承担。
5. **棘轮基线纯前缀重键**：`unknown-casts.baseline.json` / `deprecated-suppressions.baseline.json` 条目数与指纹多重集模前缀不变。

**回归纪律**：结构-only，core 52 文件纯 `git mv`（零内容改动），台阶 5 金样（单轮五面 + 四条多轮转录）逐字节零 diff，持久态合同 `Mb == 0`，负控探针仍红。

## Alternatives considered

- **保留 `cabinet-core` 说明符、内部别名重指 `src/core/`**（host/client 29 处零改）：diff 最小，但包已不存在，import 却仍写 `from 'cabinet-core'`，靠别名魔法解析——保留的正是本次要退役的旧心智，且别名子路径深插可能重新可解析。除非相对导入构建不可行才退到透明目录别名（`@core/*`），绝不用幻影包名。
- **维持双包，仅补文档说清边界**：不解决「界限说不清」的根——横切纯度分层把每个功能摊平到两个包，AI Coding Agent 要的功能纵向局部性被拆散。
- **为「将来第二适配器」保留期权**：删除测试给出反证——删掉包边界，消失的是内联/锁步/簿记与按键控路径的维护面（pass-through 开销），而非任何能力；而 core 模块删掉，轮转状态机、pack 校验、IFC 决策、核验算法会在 host 重新长出来。申报的是不同两条接缝。
- **给每个自定义席位动态生成 DSH preset**：更早的[显性蓝图决策](2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)已否决（破坏三档可审计性），本次不重开。

## Negative knowledge

- **barrel 纪律的强制层级下降了，这是真实降级不是等价替换。** 双包时代深插被双重拦截：包 `exports` 映射（Node/tsdown 解析层根本不可解析）+ Gate 12 src 越界条款（lint）。合并后 `exports` 映射消失，`../core/roster/store.ts` 在解析层畅通，**只剩目录门禁这一道 lint**。残余窗口 = 深插在 build/runtime 可行直到 `pnpm verify` 捕获；结构-only + prove-it-red 下可接受，但记录在案。
- **Gate 01 regex 从来就是唯一纯度守卫，不存在解析层 defense-in-depth。** 复核过：根 `node_modules` hoist 全部 `@deepseek-ai/*`，纯核源码向上 walk 今天就能解析到它们；双包时代的「物理上无法解析」是错觉。故合并**不丢失**任何解析层保证，但 Gate 01 的 prove-it-red 负例是承重墙，语义变更门禁的负例必须重新论证仍测真实性质，不能「还红着但红错理由」。
- **门禁语义变更 ≠ 改路径。** Gate 12 的 `vendor/` 提防被纯核里 L85 的模型可见提示词字符串（`Never search or read host software/repository sources (e.g. vendor/dsh …)`）误触发；把该检查改成 AST 区分模块说明符/调用实参，prose 放行——提示词不改，金样才保得住。
- **构建侧：`dts: {}` 不要整个删掉 `dts` 键。** 删键会关掉声明产出；相对导入下 rolldown-plugin-dts 默认内联，`dts: {}` 即可，且保留 V2 的共享程序防 OOM 模式。

## Consequences

- **收益**：`packages/` 从两个包收成一个，删除内联机制、版本锁步、workspace 簿记与 Gate 12 空转条款；import 图诚实反映单包结构；纯核仍零 DSH 导入、独立严格 typecheck、可脱离 Harness 单测；功能纵向局部性恢复。
- **代价与维护义务**：barrel 纪律依赖目录门禁（见上）；`src/core` 不得再从宿主侧「向下」引用，`@module` 注释一律写 `src/core/*`；新增语义门禁必须同时给负例重新证义。

## Owner 裁定（本轮显性化资产，与合并同批）

- **settings volatile（`activePack` 进原生 Settings）：不采纳。** 纯产品取舍——定制面收敛到 pack + schema + 技能 + 幕僚面板一条显性主线（取消的不是「一条 vs 两条」，而是自定义面板 vs 原生 Settings 谁拥有 pack 选择权；代价是放弃用户找配置 toggle 的惯例位置，主动留痕）。
- **team / workflow / Creator：本批不引入。** Creator 是真第二定制范式，否决成立；workflow（脚本 fan-out）/ agent-team（单树任务板）是模型可调用的编排能力而非用户定制入口，作为专事内编排能力待具体需求另立卡，非路线级永久否决。
- **fs-observation-policy / compaction-image-offload：延后独立卡**——改模型可见行为，混进结构-only 批次会污染金样零 diff 判据。

## Testing

- 全量地板：`pnpm check`（typecheck 含 `tsconfig.core.json` 独立程序 → lint → dup 0 克隆 → test 632/75 → verify 17/17）；`pnpm release-smoke` 50 文件 tarball、零幻影说明符、live web ACTIVE。
- 结构-only 证明：core 52 文件 `git mv` 零内容改动；`DSH_SNAPSHOT=replay` 下单轮金样 8 条 + 多轮转录 5 条逐字节零 diff。
- 新门禁：`tests/checks/v2-gates.test.ts` 新增 barrel 负例（相对深插 + 别名子路径深插双红，两 barrel 绿）；Gate 01 import-scan 负例保留；退役条款旧负例同步退役。
- 棘轮基线：两文件重键后 deep-equal、条目数与指纹多重集模前缀不变；验收时负控探针 `pnpm probe:gates` 全绿。
- 显性化资产：`tests/core/schema-sync.spec.ts` 6 条（schema 键集合 = core 白名单、demo round-trip、`$schema` 允许但剥离不入 typed 结构）。
