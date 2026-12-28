---
topic: 测试假桩危机、`<2s` 红绿反馈环瓶颈与治理/元测试 ROI 审计
intent: 对照 03-tight-loops-and-review（seam-tdd 与 tight-red-loop-debugging），用实测导入耦合、假桩源码与运行时序证明为何 1,752 条全绿测试依然漏出 P1 生产缺陷且阻碍 TDD
---

# 测试假桩、红绿反馈环与治理 ROI 审计

> 快照基准：`HEAD bdae696`（2026-12-28）。覆盖 `67` 份宿主测试（`27,112` 行）、`70` 份核心测试、`26` 份客户端测试、`51` 份 `tests/checks/` 元测试（`15,690` 行）及 `checks/`、`tools/maintenance/`。

## 一、共享宿主测试 Harness 假桩危机（`49/67 = 73.1%`）

| 宿主测试底座 | 文件数 / 占比 | 说明 |
|---|---:|---|
| `createRealCabinetHarness()`（**假桩 `sessionController` 与 `sessionQuery`**） | **49 / 67 (73.1%)** | 共调用 **189 次**（另有 2 次在 `tests/core/`、1 次在 `tests/live/`） |
| 真实 `boot()`（`@deepseek-ai/dsh-app-boot`） | 3 / 67 (4.5%) | `cabinet-composition`、`cabinet-real-controller-seams`、`companion-and-mcp-containment` |
| **真实 `SessionController` + 真实 SQLite `SessionQueryEngine`** | **1 / 67 (1.5%)** | **仅 `cabinet-real-controller-seams.spec.ts`（5 个用例）** |
| 真实 HTTP Webserver（仍垫假桩 Controller/Query） | 1 / 67 (1.5%) | `cabinet-routes-real-http.spec.ts`（额外 stub 了 `credentials`） |
| 手搓 `new Context()` + 多服务假 `ctx.provide` | 10 / 67 (14.9%) | `cabinet-routes.spec.ts`（2,221 行）与 `route-invariants-matrix.spec.ts`（517 行）假桩了**全部 4 个核心服务**（后者甚至伪造了真实 API 不存在的 `schedule.delete()`！） |
| 纯函数无 `Context` | 8 / 67 (11.9%) | 工具与纯函数契约测试 |

*文档误导*：`tests/host/helpers/route-test-calls.ts:2-3` 仍声称跑在「真实 `SessionController`、无服务替身」之上，与事实相反。

### 假桩掩盖的铁证生产缺陷与盲区

| 类别 | 被假桩彻底屏蔽的真实失效路径 |
|---|---|
| **M2（铁证现态缺陷）** | **`real-cabinet-harness.ts:678` 伪造了上游不存在的顶层 `agentPreset` 字段**：`vendor/dsh/packages/api/session-controller/src/types.ts:99-111` 的 `SessionSummary` 并无顶层 `agentPreset`（仅存于 `projections.values.agentPreset`）。`src/host/routes/state-route.ts:102` 读取该不存在字段并缺省回落 `'cabinet-general'`，真实运行态下非主理人档位的非空工作台会话会丢失 preset 过滤混入 `primaryTopicSessionIds`——但 49 份宿主测试全绿！ |
| **M2（死路径）** | `sessionQueryStub`（L574–620）缺失 `listSessions` / `filterEvents` / `observeSession` / `getListMetadata`，只查内存 `seededSearchHits`：`verify-tool.ts:199` 的 `lexicalFallbackSessionSearch` 在 49 份测试里 100% 早退返回 `[]`，真实 JSONL 落盘与检索回退泄密永远测不到。 |
| **M2 / M9（归档门缺失）** | 假桩 `sessionController` 从未挂载真实 `ArchivedSessionGate`（阻止已归档会话及其子代理继续跑 step），导致归档后晚唤醒 / 幽灵续跑缺陷在 49 份测试里永远不会炸错。 |
| **M9（生命周期）** | `brain-routes.ts:701-740` 依赖 `observeSession` + `[Symbol.dispose]()`；假桩 `rename` 写入无人读取的死 `sessionTitles` Map；`AbortSignal` 被完全忽略，租约泄漏与标题持久化回归无法变红。 |
| **M7（并发与写锁）** | 无真实 `resumes` 单飞去重与 `SessionAlreadyOwnedError`（`session/writer-held`）；`list()` 硬编码 `running: false` 且忽略冷态持久化会话；`cabinet-routes.spec.ts` 用内存 `Map` 绕过真实 HTTP 鉴权、Origin、序列化与 `ScheduleService` 落盘锁。 |

## 二、测试耦合、同义反复与叠层冗余

### 直接导入内部源码统计

| 目录 | 总文件数 | 运行期直插内部 `src/*`（绕过 barrel/入口） | 仅走公开入口 | 重灾区 |
|---|---:|---:|---:|---|
| `tests/core/` | 70 | **9 (12.9%)** | 61 (87.1%) | `host/host-fs-gateway`（6×）、`client/contract/i18n*`（3×） |
| `tests/host/` | 67 | **35 (52.2%)**（含 helper 36） | 31 (46.3%) | `host-fs-gateway`（8×）、`routes/state-and-seat`（6×）、`routes/brain-routes`（5×）、`roster-bridge`（5×） |
| `tests/client/` | 26 | **25 (96.2%)** | **1 (3.8%)** | `contract/api`（18×）、`panels/memory-hub-panel`（12×）、`board/action-board`（9×）、`panels/cabinet-panel`（9×）；仅 2 份用 `SlotTestRuntime` 且仍直插内部面板 |
| `tests/composition/` | 2 | **0 (0%)** | 2 (100%) | 干净 |

### 实测抽样命中的三类坏测试

1. **绑定内部实现（Implementation-coupled）**：
   - `tests/core/schema-sync.spec.ts:34-39` 用正则直接刮源码里的私有局部常量 `const SEAT_KEYS = new Set([...])`；
   - `tests/client/cabinet-ui-slots.spec.ts:38-41`（4,057 行）`vi.mock` 掉全部上游 `ui-primitives` 并现场调 `lightningcss` 编译 19 个内部组件与 CSS Module；
   - `tests/host/cabinet-composition.spec.ts:539-574` 在 Rung 4 组合测试里混写正则扫 `src/client/**/*.ts(x)`；
   - `tests/host/matter-active-question-projection.spec.ts:10-20` 测私有 helper 与 mock 实参引用相等；
   - `tests/core/i18n.spec.ts` 与 `localization.spec.ts` 错放在 `tests/core/` 却测 `src/client/` 与 `src/host/` 中文文案。
2. **同义反复（Tautological — 缺独立真值源）**：
   - `tests/host/cabinet-composition.spec.ts:535-536` 将 `headless.patch.yml` 与加载同一文件的 `overlayPatch()` **自己比自己**；
   - `tests/host/cabinet-composition.spec.ts:288` 照抄生产条件分支 `if (ctx.get('sessionQuery') !== undefined)`；
   - `tests/host/security-tool-matrix.spec.ts:39-44` 仍留着曾放走 `BUG-663` 的同源 `PATH_PROP_RE`；
   - `tests/client/growth-action-parity.spec.ts:31,82-90` 与 `tests/host/growth-action-parity.spec.ts:68,89` 把 `allowedGrowthActions()` 的输出既喂作 mock 又当预期值——该函数若恒返 `[]`，两份测试照样 100% 绿。
3. **叠层不替换（违背 *Replace, Don't Layer*）与孤儿资产**：
   - `i18n.spec.ts` 与 `localization.spec.ts` 重复断言完全相同的中文字面量，另叠 3 份中文化测试；路径围栏分散在 12+ 份文件（`fence-parameter-inventory.spec.ts` 叠在旧同义反复 `security-tool-matrix.spec.ts` 之上未替换）；核验收据按 Round 切出 4 份碎文件。
   - `tests/fixtures/adversarial-input-corpus.ts` 仍仅 1 个消费者；`fence-parameter-inventory.spec.ts` 与 `host-tool-contract-inventory.spec.ts` 仍 0 消费者。

## 三、`<2s` Tight Red Loop 瓶颈诊断

### 实测耗材（本调研沙箱只读禁止写 `node_modules/.vite-temp/`，故恰恰测出了「连 Vitest worker 都还没起」的纯预检税）

| 命令 | 墙钟 | 说明 |
|---|---:|---|
| `pnpm exec tsx checks/test/run.ts --list` | **3.90s** | **零测试运行**：仅 `tsx` 启动 + `discover()` + `laneViolations()` + 217 文件全仓 `ts.createSourceFile` AST + 2–4 次 `git show` |
| `pnpm test:spec tests/core/ifc.spec.ts`（写 tmp 前即停） | **1.96s** | **预检已吃光全部 2s 红绿预算** |
| `pnpm vitest run <单文件>`（写 vite temp 前即停） | **0.73–1.31s** | 仅解析 `tsconfig.tsx.json` 两次 + 扫 `vendor/dsh/vendor/` 构建别名 |

### `pnpm test` 耗时 `430s–578.9s` 的 6 个结构根因

1. `package.json:24` 无条件前置 `pnpm build`，而 **217 份测试中仅 4 份读 built `lib/`**；
2. `checks/test/run.ts:710-760` 哪怕只筛 1 个文件，也重扫全部 217 个文件做 AST 资产纪律与 `git show`；
3. 单一全局 `vitest.config.ts` 强制所有 217 份测试（含 70 份零 DSH 纯核）走 `pool: 'forks'` + `isolate: true` + `preload.ts` + 100+ 原始 TS `vendor/` 别名转换；
4. `maxWorkers: 2` + `nice=10`（`cpu-budget.ts`）把 217 个隔离进程与 189 次 harness 启动挤进双低优通道；
5. 21 份仅 1–3 个 `it()` 的迷你宿主 spec 各自付出完整 fork + 25 插件启机成本；
6. 缺纯核/单文件直跑 `pnpm tdd <file>` 入口，且最重元测试混在默认 `pnpm test` 内。

### 最慢 10 处热点

`gate-sampling.test.ts`（**600s 上限**，36 个子进程探针，实测 50s–180s+）、`v2-gates.test.ts`（180s，全仓 `ts.createProgram` 单例 33s–60s+）、`test-runner.test.ts`（13 个嵌套 Vitest 子进程）、`assembled-web-boot.spec.ts`（16s–88s）、`real-loop-replay-and-chaos.spec.ts`（18 次 harness + 6 HTTP mock server）、`ifc-taint-hardening.spec.ts`（23 次 harness）、`cabinet-composition.spec.ts`（12 次真 `boot()`）、`cabinet-host-and-roster.spec.ts`（13 次 harness）、`archive-ownership.spec.ts`（11 次 harness）与 `install-hooks.test.ts` / `commit-evidence.test.ts`（合计 62 次 `git` 子进程）。

## 四、治理与元测试体量 ROI 审计

| 层面 | 文件数（代码） | 代码/总行数 | 占产品 `src/`（`68,033` 行）比 | 其中纯文档/账本/仪式占比 |
|---|---:|---:|---:|---|
| 产品源码 `src/` | 152 (152) | 68,033 | 100.0% | — |
| `checks/gates/` | 21 (15) | 9,020 | 13.3% | **`22.6%`**（`2,038`L：`docs-collab`/`backlog-ledger`/`notes`/`markdown`；另有 `resolution.ts` ~650L 语言/JSDoc 风格） |
| `checks/verify/` + `checks/test/` | 16 (12) | 3,373 | 5.0% | 小部分（`seal-notes-archive.ts` 74L） |
| `checks/eval/` | 23 (9) | 7,707 | 11.3% | 属 Layer 3 评测资产（须去戏台补实） |
| `checks/release/` | 18 (17) | 2,962 | 4.4% | 发布/打包防线（保留） |
| `tools/maintenance/` | 23 (21) | 6,100 | 9.0% | **`51.0%`**（`3,108`L：`backlog-gc.ts` 单文件 `1,000`L + `history`/`close-bug`/`open-bug`/`mistake-classes`/`commit-evidence`/`rule-enforcement`） |
| `tests/checks/` | 51 (51) | **15,690** | **23.1%** | **`19.6%`**（`3,069`L 纯 Gate 13–16/账本/note/trailer，几乎追平全部 Gate 1–12 的 `3,423`L/`21.8%`！） |
| **治理/评测/发布/元测试小计** | **152 (125)** | **44,852** | **65.9%** | 与整个产品文件数 1:1 |

另：`tools/maintenance/gate-probes.baseline.json` 的 36 条负控探针里，**13 条（`36.1%`）** 在反复验证 Gate 13–16 散文与账本规则。

**ROI 处置原则**（严守 `docs/policy.md` §二.5–§二.6）：保留全部真安全/构建/隔离门禁（Gate 1–5、7–12、6 运行态半区），**不擅自静默删门**；先将 600s 的 `gate-sampling.test.ts` 与重型元采样拆出日常 TDD 内环（保留在 CI），再把 Gate 13–16 / `backlog-gc` 简化候选交由人类逐项勾选。
