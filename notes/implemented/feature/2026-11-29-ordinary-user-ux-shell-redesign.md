# Agent Note: 面向普通用户的桌面私人助理 UX 与原生槽位布局

Status: implemented

## Problem

V3 打通了前台唯一主理人、异步非阻塞回流与动态 Lite-IFC，但真人五分钟无脚本试用暴露了五处体验断层：

1. **原生 `+ 新会话` 与 Logo 造出失忆分身**——`ui-sidebar` 的 `+ 新会话` 与非桌面端左上角 Logo 都调用 `openNewSession()`，普通人一按就掉进无席位匿名会话：看不到长期记忆也没有 `cabinet_ask` / `remember_preference`，却继承通用提示词冒充私人幕僚；
2. **迷路无回家键**——`createHeaderUtility` 只在其他专业席位渲染返回主理人按钮，无席位会话发完第一句后彻底失去回家锚点；
3. **工程师壳子噪音外露**——会话最显眼的次级 Tab 是面向开发者的 JSON 调试视图「轨迹」，左上角显示 `DSH 本地构建`，右上角 C 位是「在访达中打开」；
4. **首轮推理深度表里不一**——后台静默把主理人压到 `reasoningEffort: 'low'`，界面仍展示 `High`，复杂开放诉求首轮被敷衍成三道问卷；
5. **记忆冲突静默黑盒冻结，启动器漏杀旧实例**——冲突藏在二级管理页；`tools/dev/start.sh` 在 `--fresh` 或产物更新路径漏收旧实例，多进程争抢 `session.lock`。

## Decision

**去工程噪音、中文品牌与双保险回家。** `cordis.patch.yml` 禁用 `ui-trajectory`、`ui-brand-official`、`ui-open-in-app` 并登记于 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 的覆盖台账——开发者要看轨迹时改挂 dev overlay（见 [运行态留痕](2026-11-29-native-runtime-observability-and-diagnostics.md)），而不是让用户吃调试视图。`brand-and-home.ts` 注册 `sidebar.brand.mark/name`（中文品牌 `私人幕僚台`，拦截点击安全回主场）、`conversation.hero.brand.mark` 与 `main[key='cabinet-home']` 兜底跳转页（左栏主理人锚点于 2026-12-04 演进中并入 `action-board.ts`，见下）；`sidebar-slots.ts` 在**任何非主理人主线页**经 `conversation.session.header.actions` 常驻 `← <主理人>`，主线顶栏 `conversation.session.header.utilities` 显示活态状态胶囊（`幕僚 · N 位待命` / `N 位幕僚办理中` / `N 项待确认`，左栏折叠时额外补显 `N 件等你拍板`）。

**同源主理人分话题与临时会话防冒充。** `CabinetHostService.classifySessionRole` 把位于干净 `<deskDir>` 下、档位为 `cabinet-general` 的新建根会话识别为 `primary-topic`，自动共享声明式 `primary` 的长期记忆、`remember_preference` 与 `cabinet_ask`（异步回流精准回到发起分话题），前端以 `话` 徽章与主线 `首` 区分。落在 `<deskDir>` 之外或非主理人档的匿名会话定性为 `ephemeral`：`buildFrozenPromptSnapshot` 注入显式防冒充与禁翻源码规则，且跳过后台记忆巩固。

**伴随视图、输入栏微调与冲突即时可见。** `session-views.ts` 在原「轨迹」位置注册 per-session `进展与成果`（后台任务进度、收件箱、交付物一键右栏溯源、承诺日程）与 `TA 记得的`（主理人/分话题看画像、记忆、冲突一键裁决；专席看白话安全隔离边界与专项记忆）；`ambient-dock.ts` 增加待裁决冲突的单行即时浮出。`composer-controls.ts` 在 `conversation.input.left` 注册分段式 `快答 / 深想` 与动态读取 `canConsult` 的 `幕僚：自动` / `请 <专席>`（零示范席位硬编码），经 `POST /api/cabinet.turn-intent` 联动宿主：选 `深想` 时解除 `primary_default_low` 压制（`reason: 'user_deep_mode'`），并经 `agent/pre-step` 每轮单次注入结构化拆解与单次点将指引。

**左栏全局资产人话重组、DSH-Native 薄壳行动看板与双境降噪（2026-12-04 迭代）。** 实机演进证实传统 DSH 扁平会话列表（`工作区 > 高管幕僚台` + `首/事/话/财` + 顶部 `⊕ 新会话`）仍持续把非技术管理者拉向误建游离会话与五处重复橙灯焦虑。据此在保留原生 `ui-sidebar`（Gate 3）与零碰 `vendor/dsh` 的前提下升级为 **DSH-Native-First 终版**：① `action-board.ts` 以 `priority: -10` 在 `sidebar.workspaces` 落极薄单槽行动看板（绝不重声明 `ui-workspace` 子槽，卸载/HMR 自动回退原生 `WorkspaceBrowser`），100% 消费原生 `useSessions` / `useSessionStatus` / `useWorkspaces` / `uiWorkspace` / `ui-primitives`，呈现「私人主理人」永驻大锚点与「手头的事（等你拍板 → 办理中 → 已交卷 + 折叠已归档）」；② `记忆 / 规矩 / 幕僚` 迁至原生 `sidebar.footer.action` 紧贴设置上方，Brand 点击拦截安全回主场（放行折叠轨 `.railMark` 展开），作用域 CSS 隐藏 `⊕ 新会话`；③ 主画布经 `data-dsha-surface="lobby" | "matter"` 呈现纯白主场 vs 暖纸活卷宗双境，事项顶栏仅增量挂 `← 私人主理人` 与 `✓ 办完归档`（联动原生 `uiWorkspace.archiveSession`），幕僚透视、窄屏自动收轨、交付文件卡与选项芯片拍板全面复用原生 `ui-subagent`、`ui-layout`、`ui-deliverables` 与 `ui-user-questions`（主页事项卡桥接原生 `userQuestions` 投影）；④ 主场单点提醒降噪（`ambient-dock` 清退重复事项告警，主场顶栏仅在左栏折叠 `[data-sidebar-collapsed]` 时补显待拍板胶囊），`openMatter` 复用匹配活跃事项实现主场随口补充自动转交（`reused: true`，继承污点、零重复立项）。`tools/dev/start.sh` 在任何新起路径前先收掉账本旧实例并等待退出；薄客户端预算由门禁 7b 封顶，现行值以 [`docs/policy.md`](../../../docs/policy.md) 为唯一真源。

## Alternatives considered

**2026-12-04 复核并修订「保留原生 `+ 新会话` 与扁平列表」及「右栏双聊天框抽屉」**：实机试用表明，左上角 `+ 新会话` 与 Web 端 Brand 点击会持续按旧 Chatbot 肌肉记忆制造游离空白对话，而右栏再塞第二个聊天框（方案 A v1）既在 13 寸屏挤压又与 `SourceLinkedReader`/`subagentchat` 冲突；在 DSH 原生已有 `ui-user-questions`、`ui-layout`、`ui-subagent`、`ui-deliverables` 的前提下另造平行拍板/布局/幕僚框更是重造轮子。因此收口为：作用域 CSS 隐藏 `.newSession`、拦截 Brand 点击安全回主场、仅阴影 `sidebar.workspaces` 一处极薄行动看板，其余全部吃 DSH 原生机制。

**在提示词里给匿名会话加约束，不做角色分类**——否决。同一份提示词无法同时服务主理人、分话题与外部匿名会话；角色必须先分类，快照与工具面才有正确输入。

**保留 `ui-trajectory` 但加一层隐藏样式**——否决。CSS 遮蔽只是把调试视图从视觉上藏起来，DOM 与可访问树里仍在；禁用并登记台账，比隐藏更诚实、更少上游破坏面。

**让记忆冲突继续待在二级管理页**——否决。冲突的正确处理时机就是它出现的那一刻；浮到 `input.dock` 并给 1 键裁决，才有人真的会处理它。

**压缩单行把客户端压回 1,000 行以内的旧预算**——否决。为守旧预算而写的单行压缩会让「哪个槽位属于哪块 UI」不可读；把预算抬到与模块化相称的值（现行值见 `docs/policy.md`），并让门禁守住新预算，是更便宜的长期选择。

## Consequences

用户从 Day-0 起只面对一个人格（主理人），后台专席可以懒出现也可以被忽略；原生调试视图从用户面前消失，开发者改走 dev overlay；首轮深度与界面展示一致，冲突与记忆变成可操作对象而不是黑盒。

代价是角色分类成为一条必须维护的判定链（`primary` / `primary-topic` / `ephemeral` / `matter` / 专席子代理），每加一种会话形态都要同步 `classifySessionRole` 与提示快照；客户端预算抬了一次，模块化换来的是「每个槽位一个文件」的可读性。

## Testing

`tests/client/cabinet-ui-slots.spec.ts`、`tests/client/action-board-and-native-ux.spec.ts` 与 `tests/client/slot-runtime-integration.spec.ts` 钉住槽位挂卸、左栏薄壳行动看板（含 `priority: -10` 阴影与 HMR 自动回退原生 `WorkspaceBrowser`）、安全 Brand 点击、暖纸双境、单点降噪与原生 `userQuestions` 芯片桥接；`tests/host/ifc-taint-hardening.spec.ts` 钉住主场随口补充复用活跃事项与污点继承；`tests/host/prompt-and-schema-snapshot.spec.ts` 钉住 `ephemeral` 的防冒充快照；`probes/cdp/webui-frozen-journeys.mjs` 与 `probes/cdp/webui-ux-walk.mjs --dirty-seed` 在真实 Chromium 下验证 Day-0、五条冻结旅程、1440/1280 视口与落盘闭环。
