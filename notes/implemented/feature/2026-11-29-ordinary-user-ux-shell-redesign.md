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

**去工程噪音、中文品牌与双保险回家。** `cordis.patch.yml` 禁用 `ui-trajectory`、`ui-brand-official`、`ui-open-in-app` 并登记于 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 的覆盖台账——开发者要看轨迹时改挂 dev overlay（见 [运行态留痕](2026-11-29-native-runtime-observability-and-diagnostics.md)），而不是让用户吃调试视图。`brand-and-home.ts` 注册 `sidebar.brand.mark/name`（中文品牌 `私人幕僚台`）与左栏第 1 项 `私人助理` 一键回家；`sidebar-slots.ts` 在**任何非主理人主线页**常驻 `← 回到<主理人>`，主线内显示活态状态胶囊（`幕僚团 · N 位待命` / `⏳ N 项进行中` / `N 项待确认`）。

**同源主理人分话题与临时会话防冒充。** `CabinetHostService.classifySessionRole` 把位于干净 `<deskDir>` 下、档位为 `cabinet-general` 的新建根会话识别为 `primary-topic`，自动共享声明式 `primary` 的长期记忆、`remember_preference` 与 `cabinet_ask`（异步回流精准回到发起分话题），前端以 `话` 徽章与主线 `首` 区分。落在 `<deskDir>` 之外或非主理人档的匿名会话定性为 `ephemeral`：`buildFrozenPromptSnapshot` 注入显式防冒充与禁翻源码规则，且跳过后台记忆巩固。

**伴随视图、输入栏微调与冲突即时可见。** `session-views.ts` 在原「轨迹」位置注册 per-session `进展与成果`（后台任务进度、收件箱、交付物一键右栏溯源、承诺日程）与 `TA 记得的`（主理人/分话题看画像、记忆、冲突一键裁决；专席看白话安全隔离边界与专项记忆）；`ambient-dock.ts` 增加待裁决冲突的单行即时浮出。`composer-controls.ts` 在 `conversation.input.left` 注册 `⚡ 快答 / 🧠 深想` 与动态读取 `canConsult` 的 `🤝 请幕僚 ▾`（零示范席位硬编码），经 `POST /api/cabinet.turn-intent` 联动宿主：选 `深想` 时解除 `primary_default_low` 压制（`reason: 'user_deep_mode'`），并经 `agent/pre-step` 每轮单次注入结构化拆解与单次点将指引。

**左栏全局资产人话重组与启动器止漏。** `memory-hub-panel.ts` 提供独立 `记忆与日程` 全局面板（画像、共享背景、置顶冲突、承诺日程、收件箱与历史交付物，原文编辑按需展开），`cabinet-panel.ts` 聚焦 `我的幕僚` 并把工作台搬家折入 `<details>` 高级区，左栏红点收敛到单一归属。`tools/dev/start.sh` 在任何新起路径前先收掉账本旧实例并等待退出。薄客户端预算由门禁 7b 封顶，现行值以 [`docs/policy.md`](../../../docs/policy.md) 为唯一真源。

## Alternatives considered

**移除或改写原生 `+ 新会话` 与 Logo 的行为**——否决。原生入口的用户预期是「自由临时聊」；禁用它是把产品缺陷转嫁给平台。改成识别分类（`primary-topic` / `ephemeral`）既保住自由会话，又把「哪些记忆与工具跟着走」说清楚。

**在提示词里给匿名会话加约束，不做角色分类**——否决。同一份提示词无法同时服务主理人、分话题与外部匿名会话；角色必须先分类，快照与工具面才有正确输入。

**保留 `ui-trajectory` 但加一层隐藏样式**——否决。CSS 遮蔽只是把调试视图从视觉上藏起来，DOM 与可访问树里仍在；禁用并登记台账，比隐藏更诚实、更少上游破坏面。

**让记忆冲突继续待在二级管理页**——否决。冲突的正确处理时机就是它出现的那一刻；浮到 `input.dock` 并给 1 键裁决，才有人真的会处理它。

**压缩单行把客户端压回 1,000 行以内的旧预算**——否决。为守旧预算而写的单行压缩会让「哪个槽位属于哪块 UI」不可读；把预算抬到与模块化相称的值（现行值见 `docs/policy.md`），并让门禁守住新预算，是更便宜的长期选择。

## Consequences

用户从 Day-0 起只面对一个人格（主理人），后台专席可以懒出现也可以被忽略；原生调试视图从用户面前消失，开发者改走 dev overlay；首轮深度与界面展示一致，冲突与记忆变成可操作对象而不是黑盒。

代价是角色分类成为一条必须维护的判定链（`primary` / `primary-topic` / `ephemeral` / `matter` / 专席子代理），每加一种会话形态都要同步 `classifySessionRole` 与提示快照；客户端预算抬了一次，模块化换来的是「每个槽位一个文件」的可读性。

## Testing

`tests/client/cabinet-ui-slots.spec.ts` 钉住槽位挂卸与交互（Hero 直发、预填聚焦、自定义草稿保护、分话题识别、回家锚点）；`tests/host/prompt-and-schema-snapshot.spec.ts` 钉住 `ephemeral` 的防冒充快照；`probes/cdp/webui-frozen-journeys.mjs` 在无 Key 下验证 Day-0、分话题与回家路径的可见结果。
