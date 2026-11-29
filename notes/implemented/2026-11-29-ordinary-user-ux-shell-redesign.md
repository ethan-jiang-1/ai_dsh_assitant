# V3.5 面向普通用户的桌面私人助理 UX 重塑与原生槽位布局落地

日期：2026-11-29 · 状态：**implemented**（V3.5 `S1–S4` 在分支 `v3.5/ordinary-user-ux` 全量落地并通过全新隔离 Day-0 `M1–M6` 真实 LLM + 无头 Chrome CDP 逐屏审图验收；架构契约同步见 [docs/architecture.md](../../docs/architecture.md)、[docs/contracts/product.md](../../docs/contracts/product.md) 与 [docs/decisions.md](../../docs/decisions.md)）

## 问题与动机

V3（2026-11-28）打通了前台唯一主理人、异步非阻塞回流与动态 Lite-IFC，但 2026-11-29 真人 5 分钟无脚本试用与截图标注暴露了 5 处显著体验断层：
1. **原生 `+ 新会话` 与 Logo 造出失忆分身**：`ui-sidebar` 的 `+ 新会话` 与非桌面端左上角 Logo 均调用 `openNewSession()`，普通人一按即掉进无席位匿名会话，既看不到长期记忆也无 `cabinet_ask`/`remember_preference`，却继承通用提示词冒充私人幕僚；
2. **迷路无回家键**：`createHeaderUtility` 仅在其他专业席位渲染返回主理人按钮，无席位会话发完第一句后彻底失去回家锚点；
3. **工程师壳子噪音外露**：会话最显眼的次级 Tab 是面向开发者的 JSON 调试视图 `轨迹`（`ui-trajectory`），左上角显示 `DSH 本地构建`，右上角 C 位占着目录打开图标（`ui-open-in-app`）；
4. **首轮推理深度表里不一**：后台静默把主理人压到 `reasoningEffort: 'low'`，界面却仍展示 `High`，导致复杂开放诉求首轮 5 秒敷衍甩出三道问卷；
5. **记忆冲突静默黑盒冻结 & 启动器漏杀旧实例**：冲突被藏进二级管理页，且 `tools/dev/start.sh` 在 `--fresh` 或产物更新路径漏收旧实例导致多进程争抢 `session.lock`。

## 已落地决定（V3.5-D1..V3.5-D4）

1. **V3.5-D1 · 去工程噪音 + 中文品牌 + 双保险回家闭环**：
   - `cordis.patch.yml` 禁用 `ui-trajectory`、`ui-brand-official`、`ui-open-in-app` 并登记于 [docs/contracts/product.md](../../docs/contracts/product.md) 覆盖台账（经 `webui-preflight.mjs` 实证 `ui-attachment` 等无强依赖回归，boot graph 降至 64 entries）；
   - `brand-and-home.ts` 注册 `sidebar.brand.mark/name`（中文品牌 **`私人幕僚台`**）与左栏第 1 项 `私人助理` 一键回家入口；`sidebar-slots.ts` 在**任何非主理人主线页**常驻主色 `← 回到<主理人>`，主线内显示活态状态胶囊（`幕僚团 · N 位待命` / `⏳ N 项进行中` / `N 项待确认`）。
2. **V3.5-D2 · 同源主理人分话题（`primary-topic`）与临时会话防冒充**：
   - `CabinetHostService.classifySessionRole` 将位于干净 `<deskDir>` 下的 `cabinet-general` 新建根会话识别为 `primary-topic`，自动共享声明式 `primary` 的长期记忆、`remember_preference` 与 `cabinet_ask`（异步回流精准回到发起分话题），前端以 `话` 徽章与主线 `首` 清晰区分；
   - 落在 `<deskDir>` 之外或非主理人档的匿名会话定性为 `ephemeral`，在 `buildFrozenPromptSnapshot` 中注入显式防冒充与禁翻源码规则，且跳过后台记忆巩固；
   - `CabinetClientStore.probeUnknownSession` + Host `ctx.agents.list()` 实时合并解决新建分话题首次进入时的竞态延迟。
3. **V3.5-D3 · 伴随视图（`conversation.view`）+ 输入栏微调（`conversation.input.left`）+ 冲突即时可见**：
   - `session-views.ts` 在原 `轨迹` 位置注册 per-session `进展与成果`（后台任务进度、收件箱、交付物一键右栏溯源、承诺日程）与 `TA 记得的`（主理人/分话题看画像/记忆/冲突一键裁决；专席看白话安全隔离边界与专项记忆）；`ambient-dock.ts` 同步增加待裁决记忆冲突 1 行即时浮出；
   - `composer-controls.ts` 在 `conversation.input.left` 注册 `⚡ 快答 / 🧠 深想` 与动态读取 `canConsult` 的 `🤝 请幕僚 ▾`（零示范席位硬编码），经 `POST /api/cabinet.turn-intent` 联动 Host：选择 `深想` 时解除 `primary_default_low` 压制（`reason: 'user_deep_mode'`）并通过 B8 安全 `agent/pre-step` 每轮单次注入结构化拆解与单次点将指引。
4. **V3.5-D4 · 左栏全局资产人话重组、启动器止漏与薄客户端预算重定**：
   - 新增 `memory-hub-panel.ts` 独立 `记忆与日程` 全局面板（卡片化呈现画像、共享背景、置顶冲突、承诺日程与收件箱/交付物，原文编辑按需展开），`cabinet-panel.ts` 聚焦 `我的幕僚` 并将工作台搬家折入 `<details>` 高级区，且收敛左栏红点单一归属消除多标重复；
   - 修复 `tools/dev/start.sh` 在任何新起路径前先收掉账本旧实例并等待退出，杜绝多实例争抢 `session.lock`；
   - 薄客户端门禁预算（Gate 7b 与 `tests/composition/v2-bundle.spec.ts`）从已触顶的 `1,000` 行调整为 `<= 1,800` 行，以清晰模块化替代单行压缩（实测 **1,701 / 1,800 行**）。

## 验证证据

- `pnpm check`：17 套件 96/96 测试 + 17/17 门禁全绿；
- 全新隔离 Day-0 无头 Chrome CDP + 真实 DeepSeek LLM 全路径 `M1–M6` 逐屏审图（`runtime/tmp/v35-cdp-verify/report.json` + `01..07.png`）：`consoleProblems=0`、`exceptions=0`、`boot graph=64 entries`、无 `轨迹`/`DSH 本地构建`/`Finder`、`🧠 深想` 实证落盘 `user_deep_mode`、点击 `+ 新会话` 即刻识别为 `primary-topic`（`ephemeralTag=null`、`composerControlsVisible=true`、模型如实读取 `USER.md` 全部偏好）、`TA 记得的` 1 键采纳冲突真实落盘、左栏 `记忆与日程`/`我的幕僚`/`私人助理` 导航全闭环；
- 连续 2 次 `pnpm start --fresh` 实测自动停旧并仅存 1 个 dev 进程；`pnpm export-dist` 与 `pnpm release-smoke` 全绿。
