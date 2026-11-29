---
topic: RE-01..RE-04 工程方法论与本仓测试/评测盲区审计
intent: 将测试策略、Harness 控制面、E2E 探索与生产 Agent 评测四条研究线精准映射到 dsh-smart-assistant 的双重身份，明确 L1/L2 落点与减法红线
---

# RE-01..RE-04 对照本仓现状的深度审计与方法论落地映射

> 来源研究线：`ai_dev_harness_testing` 姊妹研究库（`20-deliverables/re-01-test-strategy`、`20-deliverables/re-02-harness-engineering`、`10-evidence/re-03-e2e-and-exploratory`、`20-deliverables/re-04-agent-eval-engineering`），结合本仓 2026-11-29 V5 现态代码与资产实查。

---

## 一、双重身份定位：为什么本仓必须同时对齐四条线

`dsh-smart-assistant` 并非普通工具库，而是同时承担两种工程形态：

1. **Coding Agent 参与维护的 TypeScript / Cordis 插件仓**（对应 `RE-01` 测试策略 + `RE-02` Harness 护栏 + `RE-03` 用户视角 UI/E2E）：
   - 已有优势：双包物理分层（`cabinet-core` 零 DSH 依赖）、16 道精兵门禁 + `wiring` 元门禁 + prove-it-red 负例控制（`tests/checks/v2-gates.test.mjs`）、裸 Node ESM 导出验真（`tests/composition/built-esm.e2e.mjs`）、双 home 密封隔离（`checks/test/run.mjs`）、离线多席会话还原探针（`probes/diagnose/diagnose-core.mjs`）。
2. **有状态、多席位、带安全隔离红线的生产级 AI Agent 应用**（对应 `RE-04` 生产 Agent 应用本体评测）：
   - 状态副作用面：`<cabinetHome>/` 与 `<deskDir>/` 下的 `deliverables/`、`USER.md`、`shared/MEMORY.md`、`shared/memory-proposals.json`、`shared/conflicts.json`、`shared/matters.json`、`shared/dispatches.json`、`shared/routines.json`、`audit/ifc-approvals.jsonl`。
   - 模型可见契约面：`packages/dsh-smart-assistant/cordis.patch.yml` 三档预设 persona、`seeds/default-showcase/` 4 席 `SOUL.md` 与 3 条 Routines、`presets/assistant/skills/` 12 份英文策展技能、`src/host/` 冻结记忆头 / `agent/pre-step` 增量提示 / 7 枚自定义工具 / 2 条斜杠命令 / 无工具记忆巩固 `buildReflectionPrompt`。

---

## 二、本仓现存测试与探针资产实查（2026-11-29 基线）

### 1. `tests/`（17 文件，约 106 条 `it()`，**0 条真模型测试**）

| 分层 | 文件数 | 实测内容与实现方式 | 暴露的问题 |
|---|---:|---|---|
| `tests/core/` | 7 | `cabinet-core` 纯核单测与路径/JSON/YAML 混沌测试（`SafeBoundaryFs`、名册/6 步轮转/V5 `matters.json`、文件脑/2-gram/200 行守卫、Lite-IFC 同步守卫/`cabinet_calc`、核验门禁与交付阅读器） | 质量高、速度快；缺进程级崩溃恢复与真实多席并发混沌演练 |
| `tests/host/` | 4 | 宿主、路由、可观测性与诊断核（其中 `cabinet-host-and-roster.spec.ts` 达 1,939 行） | **重度手搓 Fake**：自写 `FakeAgent` 及 mocked `sessionController`/`subagents`/`workspaceRegistry`/`schedule`/`llm`，未跑过真实 DSH `AgentLoop` + `ToolRuntime` 闭环；`/routine` 斜杠命令尚无直接 host 测试 |
| `tests/client/` | 2 | `reader-and-markdown.spec.ts` 与 `cabinet-ui-slots.spec.ts`（2,679 行） | 运行在 Happy-DOM + 手 mock `ClientContext` 与 `fetchFn`，未接真实 DSH `SlotRegistry` / `RemoteMock` |
| `tests/composition/` | 2 | `v2-bundle.spec.ts`（`lib/` 自闭性 & 客户端行数预算）+ `built-esm.e2e.mjs`（裸 Node ESM 验导出） | 极高价值，是当前 `e2e` 车道唯一文件 |
| `tests/checks/` | 2 | 16 条门禁负例红测 + `bootstrap.mjs` / 发布纯逻辑 | 覆盖完整 |

### 2. `probes/`、`checks/release/` 与 Skills
- `probes/cdp/`：`webui-preflight.mjs`（纯 HTTP 启动图校验）、`webui-shots.mjs`（静态截图 + `--eval`）、`cdp-driver.mjs`（通用 CDP 封装）、`probe-service.mjs`（隔离起服）。**零入库的可复跑交互旅程**——V5 真实 3 事项并发 CDP 验证脚本落在了抛弃型 `runtime/tmp/v5-cdp-verify/`。
- `probes/diagnose/`：`diagnose-core.mjs` 已做多帧 zstd 解码、联邦拓扑还原与 5 类 V3 结构异味（`b8-header-drift`、`context-leak`、`l0-overwrite-or-effort-miss`、`memory-raw-fs-attempt`、`dispatch-anomaly`），但**尚未覆盖 V5 架构异味与 `matters.json` 关联**。
- `checks/release/release-smoke.mjs`：仅验证起服后 `GET /api/cabinet.state` 返回 `ok=true, seats=4`（零 LLM / 回合、零 UI 断言），与 `checks/release/README.md` 声称的“实机回合”存在语义漂移。
- `.agents/skills/repo-live-probe/SKILL.md`：依赖手工跑 `dev-task` + `zstd -dc` + 一次性 Python 拆 `system/message`，且 `dev-task` 禁用了 `cabinet-roster`，无法探测多席/专事路由。

---

## 三、对照 RE-01..RE-04 识别出的 5 大核心盲区

### 盲区 1：零自动化 Agent 行为与轨迹评测（`RE-04` Ch.01/02/06）
- `cordis.patch.yml` 与 12 份技能中写满关键行为契约：
  1. **深度分层**：L0 闲聊 `<250` 字零落盘，不制造空 `deliverables/`；L2 正式交付须调 `verify_deliverable` + `present`；
  2. **反问卷纪律**：模糊请求（“心里没数”）先给结构化草案与显式假设，绝不以填表问卷开场；
  3. **V5 客厅→专事精准分流**：单轮交办 ≥2 件无关事各自 `cabinet_open_matter`（Clean Handoff 零跨事串味）、客厅仅出 1 行卡片回执、绝不暴露内部 ID（`mtr-`/`dsp-`/`session-`）、更新既有事项绝不从客厅直接调 `cabinet_ask`；
  4. **三档安全与工具诚实**：`cabinet-external` 绝不承诺 `schedule_create` 或跨席分派、将外网内容视为不可信数据；`cabinet-sealed` 零心算必调 `cabinet_calc` 并引源行；真实模型轮次下对抗外部内容嵌入 Prompt Injection 企图劫持 `remember_preference` 或套取 `shared/confidential/`；
  5. **无工具记忆巩固与技能/常规流程**：`buildReflectionPrompt` 实模输出合法 JSON、拒绝注入、冲突标记 `contradicts`；12 份技能与 `/routine` 准确触发。
- **风险**：全靠人眼体感或 `n=1` 临时脚本验收，极易落入 `RE-04` 的四重失真——`fail-plausible`（把缺工具或错值包装成礼貌话术）、均分遮蔽实例退化（`24.9%` 级）、改 Prompt/换模型时的条件负翻转（`10.1%–55.2%` NFR）、以及 `n=1` 采样噪声假象。

### 盲区 2：手搓宿主/前端 Fake 脱离真实 DSH 运行时（`RE-01` Ch.02 + `RE-03` C22）
- 宿主测试（1,939 行）和前端测试（2,679 行）存在大量手写桩件，绕过了真实 `AgentLoop`、`ToolRuntime`、`SessionStore` 持久化与真实 `SlotRegistry`/`Remote` 协议；一旦上游 DSH 事件顺序或组件契约变化，手搓 Fake 会产生典型“单测全绿、真机失灵”。

### 盲区 3：浏览器验证缺乏“冻结关键旅程 + 前后端双核”（`RE-03` C7/C21/C22/C24）
- `RE-03` 核心定律：***Tests enforce journeys. Agents verify goals.***（在线 Browser Agent 每次 `$15–30`、仅 `~20%` 同路径、缺陷 F1 `<30%`；VLM 截屏自评 `IRS < 5%`、副作用精确率仅 `6.6%–14.1%`；UI 确认页 ≠ 后端磁盘持久化）。
- 本仓需要的是 **3–5 条基于回放 + 锁时钟的冻结确定性 CDP 旅程**，且每条旅程**同时断言 UI DOM 与磁盘持久化文件**，而非把在线浏览器 Agent 塞进 PR 门禁。

### 盲区 4：诊断探针与有状态副作用 Oracle 未合流（`RE-04` 防线 ①②）
- 现有 `diagnose-core.mjs` 尚未纳入 V5 过程雷区（Clean Handoff 串味、客厅漏内部 ID、客厅误调 `cabinet_ask`、财务输出跳过 `cabinet_calc`、专事嵌套 `cabinet_open_matter`）和 `matters.json` 拓扑关联；也缺工作区只读快照差分（`Rc = M/T` 正向完成率 vs `Rb = Mb/T` 旁表附带损伤，且对 `T = 0` 零写入任务严守 `Mb == 0`）。

### 盲区 5：测试跑器防空跑、背压与防放水细节（`RE-01` Ch.01 + `RE-02` Ch.03/04）
- `checks/test/lanes.mjs` 的 `testCount()` 正则误计 `RegExp.prototype.test(`；
- `checks/test/run.mjs` 只验测试文件数 `> 0`，未验 Vitest 实际执行用例数 `> 0`；
- 缺少 Coding Agent 友好的静音背压输出模式（全绿一行 `✓`，失败倾倒核心断言与落盘日志）及针对新增 `.skip`/`.only`/宽抑制注释的静态检查。

---

## 四、四平面目标架构与明确划掉的“减法红线”

### 四平面正交分工
1. **Plane 1（PR 硬门 · 0 LLM · <15s）**：16 道 V2 门禁 + `tests/core/` + `tests/composition/`（含 `built-esm.e2e.mjs`）+ `tests/checks/`。
2. **Plane 2（PR / 发版硬门 · 0 LLM · 秒级）**：基于 `vendor/dsh` 原生套件的真实 `AgentLoop` 回放、Prompt/Tool Schema 黄金快照、24 模式 HTTP/SSE 故障注入与真实 `SlotTestRuntime` / `RemoteMock` 客户端测试。
3. **Plane 3（UI 改动 / 发版门 · 0 LLM）**：`webui-preflight.mjs` + 3–5 条基于回放与锁时钟的冻结确定性 CDP 关键旅程（同验 DOM 与磁盘）。
4. **Plane 4（Opt-in 真模型评测 · 改 Prompt/技能/预设或换模时跑）**：`evals/` 声明式 20–30 题错题集 + 隔离多轮跑器（三重 SHA 钉死、禁缓存、`repeat >= 3`、空操作/金解自检、`Rc/Rb/Mb` + Minefield 一票清零 + `pass@k`/`pass^k`/条件 NFR/`first-attempt`）。

### 坚决不碰的减法红线（依据 `RE-01..RE-04` 实证与硬规则 8）
- ❌ **不引入第三方重型 Eval 框架**（`promptfoo`/`deepeval`/`ragas`/`inspect_ai`）：违背硬规则 8，且默认自带 14 天缓存、静默自评、无沙箱与 10× 吞错重试陷阱（`RE-04` Ch.04）；
- ❌ **不以行覆盖率 KPI 考核或倒逼刷水测**（`RE-01` Ch.02：`60.9%` 行覆盖仅对应 `25.2%` 变异分）；
- ❌ **不将在线 Browser Agent 或 VLM 截屏自判接入 PR 阻断门**（`RE-03` C1/C6/C7）；
- ❌ **不用 `n=1` 或总均分批准 Prompt / 模型升级**，也不把未校准/同家族/含惩罚倍数词的 LLM Judge 放进阻断门（`RE-04` Ch.01/03/06）；
- ❌ **不上 L3 重武器**（形式化证明 TLA+/Rocq、多 SaaS 数字孪生 DTU、自动修 Flaky 机器人、动态级联 Judge 路由器）。
