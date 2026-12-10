# Agent Note: V2 纪元切代——同仓硬切代与 Option 5 + 3 可配桌面幕僚团

Status: implemented

## Problem

V1 围绕三块重资产演化到约 13.6 万行代码、测试与过程文档，并带 77 条深度绑定其形状的门禁：外置 Python 记忆服务 `openviking`（含云端 VLM/embedding 与不可关停的 MCP 写工具面）、工程工单派活引擎 `dsh-superagent`（`Source/Thread/Eval/Ticket/Mandate` + `tickets.db` + 短命无态 worker），以及禁用 DSH 原生 `ui-sidebar` 的重型自绘外壳。它与「企业/高管桌面 Personal Agent」（`P1–P3` / `O1–O6`）存在四处结构错位：

1. **心智错位**——高管期待长期共事的具名幕僚，而不是反复开单结单的外包工单流水线；
2. **安全重心错位**——未能物理拆散「私密数据 + 不可信外部输入 + 外发/Shell 执行」致命三要素，且上游适配事实是 `fs-sandbox` 不拦读、`sandbox-local` 全平台不断网；
3. **部署与噪声税**——外部重服务与 77 条 V1 门禁让每轮 AI 维护会话都支付严重的上下文串味税，干净 profile 发包脆弱；
4. **演进锁死**——业务逻辑与 DSH 宿主 API 深度耦合，阻塞未来 IM 渠道或独立控制面复用。

## Decision

**路线 B · 同仓硬切代。** 原地抢救并去耦可复用的确定性核（`SafeBoundaryFs`、`readDeliverableBundle` 的交付物读取、算术/引用/备忘录核验、`SourceLinkedReader`、`MarkdownSafe` 与高管方法论技能），一次性移除错配的第三方底座、工单运行时、自绘外壳、旧测试快照与历史过程文档，把 V1 门禁瘦身为精兵门禁（清单以 [`docs/policy.md`](../../../docs/policy.md) 为唯一真源）。旧纪元以附注 Tag 封存，不另开仓库。

**Q1 · 物理分层与发包自闭。** 内部零 `@deepseek-ai/*` 依赖纯核住 `src/core/`（含 `safety/` · `roster/` · `brain/` · `ifc/` · `verify/`），分发包名保持 [`packages/dsh-smart-assistant/`](../../../packages/dsh-smart-assistant/package.json)，构建期由 `tsdown` 把纯核 JS 与 `.d.ts` 完整打包进 `lib/`，浏览器端打出 CJS 模块工厂包（`__ModuleLoader__.load`，classic-script 可执行）。`pnpm typecheck` 走纯 `--noEmit`，绝不污染 `lib/`。（包级物理分层已由[单包目录接缝](2026-12-10-single-package-directory-seam.md)收回；本文保留切代与预设/安全裁决。）

**Q1 · 宿主拆分。** `cabinet-host` 在 Web 与 Headless 均激活，Web 专有的 `cabinet-roster` 在 Headless overlay 显式 `disabled: true`。全仓遵守 DSH 跨版本护栏（以门禁 2 为唯一真源），自定义消息源一律交叉 `& ContextFormed`，绝不手写会话 JSONL。

**Q2 · 规矩硬守、席位声明式可配。** 1 席 = 1 个原生 DSH 根会话，保留原生 `ui-sidebar` / `ui-workspace`；运行时核心零示范席位 ID 硬编码（门禁 1 机械硬守），默认 4 席蓝图仅住 [`packages/dsh-smart-assistant/packs/executive-cabinet/`](../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)。固定三档物理能力预设 `cabinet-general` / `cabinet-external` / `cabinet-sealed`（定义见 [`docs/contracts/presets.md`](../../../docs/contracts/presets.md)），全局禁用 `tool-working-directory` 与内置编程预设（覆盖台账在 [`docs/contracts/product.md`](../../../docs/contracts/product.md)）。纯同步 `checkHardGuardSync` 在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard` 双防线挂载，并沿 `parentSession` 覆盖子代理。安全克隆强制剥离 `currentSessionId`、私有 `MEMORY.md`、`authorizedDirs`、`canDispatch`/`canConsult` 与活跃日程。

**Q3 · 极薄原生桌面 UI 与可调干净工作台。** 客户端源码只消费原生槽位（`sidebar.workspaces`、`sidebar.footer.action`、`sidebar.session.row.leading`、`sidebar.session.row.hover`、`sidebar.workspaces.session.menu.item`、`main[key='cabinet']`、两阶段 `sidebarRightTabs` + `sidebar.right.pane.tab` 等；后续槽位布局演进见 [面向普通用户的桌面私人助理 UX](../feature/2026-11-29-ordinary-user-ux-shell-redesign.md)），零 DOM 魔改，体量由门禁 7b 封顶（预算以 `docs/policy.md` 为唯一真源）。认证管理路由 `/api/cabinet.*` 经 `ctx.connection.fetch.register` 挂在 Web 专有的 `cabinet-roster` 内；工作台目录支持宿主 `ctx.uiWorkspace.pickDirectory()` 与远端 `listDirectory()` 降级浏览。

## Alternatives considered

**渐进共存改造**（边留 V1 工单/Viki 边塞 V2 幕僚）——否决。两套矛盾架构会长期驻留 HEAD，每轮 AI 维护会话都得支付上下文串味税，每删一处旧代码就撞红十条 V1 门禁，最终滑向半调子混合体。

**路线 A：另开全新 Git 仓库搬家**——否决。会割断仓库 URL、`vendor/dsh` 历史与连续 git 考古链路；本仓当时没有外部下游分支，同仓打附注 Tag 封存能在零历史损失下获得同等洁净度。

**Option 1（纯单主脑）**——否决。无法在工具挂载层物理拆散致命三要素，只能靠提示词自觉防泄密，高管机密与公网注入同炉。

**Option 2（拼装社区第三方单点插件）**——否决。供应链割裂，且无法共享统一的 Lite-IFC 污点与凭据边界。

**Option 4（站队重型外部底座如 `DS-Bot`）**——否决。体量庞大且丧失极薄可控与安全主权；正确姿态是只借源码思路，不绑重底座。

**用 DSH Subagent 承载常驻幕僚**——否决。上游源码实证：subagent 侧栏隐藏、`dsh-tool-schedule` 硬拒、审批默认拒，且依赖父会话存活，无法承载「常驻、可直连、有自己日程」的席位。

**把外层分发包同步改名 `dsh-cabinet`**——否决。会破坏 `setup.sh` / `export-dist.mjs` / `bootstrap.mjs` 的既有外部锚点；保留包名、内部拆纯核是零破坏路径。

## Consequences

一条命令起的干净 profile 就位，维护上下文从 77 条门禁的噪声降到精兵门禁的可读范围（实测纯核约 1.3 万行，早期「千行级」估计已被取代）；三档预设把安全边界从提示词自觉变成物理挂载差异，席位名册因此可以自由增删改名而不动核心。

代价是放弃 V1 工单/Viki 生态与那批过程文档，并接受一个窄内核：跨席协作只到「声明式单跳请托 + 异步回流」，重型编排不做。纯核内联也让发包体积与构建链绑定 `tsdown`，换构建器要重做自闭验证。

## Negative knowledge

**`tsdown` 不要在大类型图之后保留 `dts: { eager: true }`。** `eager: true` 会为每个源文件起独立 TS 程序，导入 `sessionController`/`typert` 后触发 4 GB 堆 OOM；改成共享程序模式（`dts: {}`，纯核经相对导入打包）后构建稳居秒级。发包自闭由 `publishedClosureProblems` 与 release-smoke / export-dist 产物扫描兜底。

**上游 DSH 的三个能力假设不能当既有事实。** `fs-sandbox` 不拦读、`sandbox-local` 全平台不断网、`dsh-tool-session-query` 不在发布闭包内——这三条是选型时的实机证伪结果；任何「原生已经帮我们挡住了」的假设都要先跑一遍再信。

## Testing

门禁 1–4 守纯核纯度、席位零硬编码、原生侧栏保留与三档物理隔离；门禁 7b 守客户端预算，门禁 8 守组合闭包与覆盖台账，门禁 12 守发包自闭。行为证据在 [`tests/composition/v2-bundle.spec.ts`](../../../tests/composition/v2-bundle.spec.ts) 的导出形态与自闭守卫（台阶 1）、[`tests/host/cabinet-composition.spec.ts`](../../../tests/host/cabinet-composition.spec.ts) 的进程内 REAL composition（台阶 4）、`tests/host/` 的桌面剧本与 `checks/release/` 的干净装包冒烟。
