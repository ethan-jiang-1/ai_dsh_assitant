# Agent Note: 薄宿主单责协调、结构防呆与真接缝验证转向

Status: implemented

## Problem

在测试/门禁/探针代码量已远高于生产代码规模的前提下，高频功能迭代与 UI/UX 演进后仍持续出现五类系统性漏网故障：

1. **宿主上帝对象与补丁跑步机**：`packages/dsh-smart-assistant/src/host/roster-bridge.ts` 长期膨胀并集中持有 29 个跨异步步骤共享的可变内存容器，导致每轮缺陷修复都靠叠加新锁与特判维持，跨 `await` 中途失败与并发重入持续复发。
2. **安全与核验单点补丁复发**：宿主多个文件各自直接调用 `node:fs` 读取受控目录或写长期记忆，且核验绿标依据曾与席位可写交付目录混放，导致软链越界、记忆投毒与伪造核验 JSON 同类漏洞跨波次重演。
3. **客户端行数硬帽的逆向扭曲**：Gate 7b 曾对全部客户端文件按原始物理行数设 3,000 行上限，倒逼样式代码被压成 44KB 单行压缩字符串塞进 `theme.ts`，同时挤压客户端错误处理、并发锁与单所有权状态代码。
4. **AI 循环自证（Circular Self-Verification）**：同一上下文中同时编写客户端/技能实现与脱离上游契约的手写 Mock 测试（如忽略 Cordis 点分服务 `remote.userQuestions` 或跳过真实 `ScheduleService` 规则校验），使整条核心链路在全绿单测下仍于真实运行时断链。
5. **浏览器真接缝探针滞后与元治理自转**：冻结 CDP 旅程停留在旧交互闭环，脏态走查局限于单一大视口且缺少通用几何碰撞断言；同时在文档/账本元门禁上的持续投入未能拦截真实产品缺陷。

## Decision

本仓确立四项长期架构与验证边界，取代单点打补丁模式（与 [V2 纪元切代与双包分层](2026-11-28-v2-cabinet-epoch-cutover.md)、[四平面 DSH-First 测试工程与 Opt-in 评测](../testing/2026-11-29-testing-harness-and-agent-eval-engineering.md) 及 [防漂移机械门禁固化](../process/2026-12-03-anti-drift-guardrails.md) 协同生效）：

1. **薄宿主单责协调器拆分与单一状态主权**：
   - `packages/dsh-smart-assistant/src/host/roster-bridge.ts` 收敛为薄 Cordis `Service` 门面与顶层事件路由器，全部有状态编排拆归 4 个独立拥有状态容器与 `dispose()` 的内部协调器：`routine-coordinator.ts`、`seat-lifecycle.ts`、`matter-coordinator.ts`、`dispatch-coordinator.ts`（共用纯辅助住 `roster-shared.ts`）；协调器间仅经窄回调依赖通信，互不共享内部 `Map`。
   - 跨 `await` 多步编排以 `tests/host/coordinator-failure-matrix.spec.ts` 固定 Step-K 失败注入、single-flight 并发防重与归档级联清理矩阵。
2. **结构性安全防呆与主机核验收据隔离**：
   - 宿主受控工作台/交付物读取与记忆落盘收口至唯一能力门面 `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`；主机 `host-recomputed` 核验收据以内容 SHA-256 存入 `<deskDir>` 之外的 `<cabinetHome>/shared/verification-receipts.json`，席位可写目录下的未签 JSON 仅降级为 `seat-declared`。
   - Gate 2（`checks/gates/architecture-boundary.mjs`）机械禁止工具层绕过网关裸读文件或跨门面直写受保护记忆文件，复杂畸形样本常驻 `tests/core/helpers/executive-corpus.ts`。
3. **客户端样式模块化、Gate 7b 结构纯净度守卫与 `dshaSurface` 根级单主权**：
   - 客户端 CSS 拆分为按域归属的逐行可 `git diff` 审查 CSS Modules（`packages/dsh-smart-assistant/src/client/contract/*.module.css` 及各域 `*.module.css`，由 `tsdown.config.ts` 经 `lightningcss` 编译注入）与变量层 `packages/dsh-smart-assistant/src/client/contract/theme-surface.css`（`?inline` 注入 `packages/dsh-smart-assistant/src/client/contract/theme.ts`）。
   - Gate 7b（`checks/gates/build-freshness.mjs`）弃用曾倒逼单行压行或机械凑数的物理行/字符预算帽，改用基于结构与 AST 的静态守卫：`CLIENT_PLATFORM_MODULES` 11 项白名单与 AST import 校验（禁 `node:*`，`cabinet-core/types` 仅允 `import type`）、机械禁止 `theme-styles.ts` / `*.styles.ts`、CSS Modules 单行 `<= 320` 字符、`[class*=] = 0`、`!important = 0`、纯 ESM 入口校验，以及产物 `lib/client/index.js` `__ModuleLoader__.load` + `require` 闭集 AST 验证。
   - `document.documentElement.dataset.dshaSurface` 由 `packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx` 的根级 `ctx.effect` 独占读写（覆盖空白 `hideChrome: true` 会话与 Hero 卸载场景），Gate 2（`checks/gates/architecture-boundary.mjs`）机械拦截多文件竞争写入与客户端 `src/client/` 裸 `.toISOString()` 格式化泄漏。
4. **真接缝反循环自证、参数化 UX 契约与多视口阻塞式浏览器探针**：
   - `tests/host/cabinet-composition.spec.ts` 正确跳过泛型并匹配点号 `.`，静态校核 `cordis.patch.yml`（含 `tool-ask-user` `mode: 'timed'`）、`headless.patch.yml` 同源性以及 `src/client/` 全部 `readOptionalService`（实证命中点分服务 `remote.userQuestions`）在 `src/client/index.ts` 的真实注入声明；`tests/client/slot-runtime-integration.spec.ts` 经 `tests/client/helpers/dsh-client-contract-harness.ts` 直接驱动真实 `SlotTestRuntime` 并校验全槽位 `en-US` 零中文泄露；`tests/client/ux-invariants-contracts.spec.ts` 以参数化矩阵守卫表单草稿/双击 `busyRef` 单飞锁、Store 并发/重载与快捷键/深度档位同步；`tests/host/skill-and-form-schema-parity.spec.ts` 让策展技能与 UI 表单直通真实 `ScheduleService` 与工具 Schema。
   - `probes/cdp/webui-frozen-journeys.mjs` 运行 V5 全闭环 **J1–J10**（含首步 `[Turn Intent Guidance]`、原生 `timed` `ask_user_question` 芯片拍板、快捷键 `A`/`N`/`K` 平权、归档恢复、专席表面态、右栏阅读器引文滚动、真实 `Page.reload()` 水合生存、Brand 护栏、主理人 `Alt+Meta+A` 保护与后台轮询保活），并在 `reader/reader-tab.tsx` 采用 `requestAnimationFrame` + `25ms setTimeout` 兜底与活面板验证以消除无头/后台标签页恢复空白；`probes/cdp/webui-ux-walk.mjs`（`--dirty-seed`，已接入 CI 阻塞门与 `pnpm check:ui`）经 `probes/cdp/geometry-invariants.mjs` 在 `1440×900` / `1280×800` / `1024×768` / `1024×560` / `720×450`（200% 缩放等价）五视口 × 全面板（含安全审计页签）执行 8 项确定性 `getBoundingClientRect()` / `elementFromPoint()` 物理与 `en` 文本纯净度校验。
   - 冻结纯文档/账本类元门禁扩张：新增机械门禁直接消除产品级缺陷类并配套 `tests/checks/` 负例红测与 `pnpm probe:gates` 实证。

## Alternatives considered

- **继续在单体 `roster-bridge.ts` 上逐个缺陷打补丁与加锁**：短期改动面小，但共享可变状态容器持续增长，跨 `await` 回滚与并发竞态无法在模块边界上穷举验证，只会加深补丁跑步机。
- **直接放宽 Gate 7b 总行数上限或维持 `theme.ts` 单行压缩 CSS**：放宽总行数会丧失防止客户端演化为平行 UI 壳的护栏（见 [平行 UI 壳与双聊天抽屉否决](../../rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)）；维持单行压缩 CSS 则持续导致样式变更不可审且扭曲逻辑代码质量。
- **在 `happy-dom` 中完整模拟 DSH Web 壳或引入 VLM 截屏审图门禁**：`happy-dom` 无法暴露真实 Cordis 点分服务代理与浏览器的排版碰撞；未校准 VLM 审图成本高且存在漂移（见 [重型 Eval 与 VLM 门禁否决](../../rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)），远不如纯 `getBoundingClientRect()` 多视口几何不变量与无 Key 回放 CDP 旅程确定可靠。
- **继续扩张文档/账本类静态元门禁**：元门禁对运行态跨层断链零拦截力，反而消耗维护算力并挤压真接缝验证建设。

## Consequences

- **收益**：宿主 4 个协调器与安全网关各自具备可独立注入失败的窄边界；客户端以 CSS Modules + 域图依赖隔离消除了单行压缩 CSS 与隐式耦合，同时保留 `[class*=] = 0` / `!important = 0` 与 `PLATFORM_MODULES` 依赖纯净度；4 套客户端参数化契约直接暴露并清除了 `panels/routines-panel.tsx` 双击新建缺失 `busyRef` 单飞锁；真机 CDP J1–J10 与 CI 阻塞 5 视口 `walk:dirty` 在 0 LLM 费用下捕获并发/排版/`rAF` 挂起与跨面板陈旧阅读器恢复漏洞。
- **代价与维护义务**：新增宿主跨步骤状态编排必须归属单一协调器并补 `coordinator-failure-matrix.spec.ts` 失败用例；新增客户端可选上游服务必须同时登记于 `src/client/index.ts` 并通过 `cabinet-composition.spec.ts` 核对；每次 UI/UX 或客户端改动须按 `.agents/skills/client-ui-contribution/SKILL.md` 完成 6 刀清单与 `pnpm check:ui` 验证。
