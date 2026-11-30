---
status: 已结
opened: 2026-11-29
---

# 收口卡：面向普通用户的桌面私人助理 UX 重塑与原生槽位布局（V3.5）

> 立卡：2026-11-29 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是 ｜ 结案：2026-11-29

**问题与期望结果：** V3 在脚本化 CDP 验收下全绿，但 2026-11-29 真实用户 5 分钟连续试用暴露出显著心智断层：原生 `+ 新会话` 与左上角 Logo 造出失忆分身且冒充私人幕僚；进入无席位会话后顶栏丢失 `← 返回私人主理人` 回家键；工程师调试视图 `轨迹`（`ui-trajectory`）、`DSH 本地构建` 与 `Finder` 图标占据 C 位；主理人后台静默强压 `effort=low` 却在界面显示 `High` 导致复杂问题敷衍抛问卷；记忆冲突静默冻结在二级管理后台不可见；`tools/dev/start.sh` 重启漏杀旧实例导致 `session.lock` 抢锁。本卡在不改动 `vendor/dsh`、不破坏物理三档隔离的前提下，把产品真正重塑为**「始终认识你的同一位私人助理 + 零工程师调试噪音 + 4 块原生黄金槽位按真实操作动线各归其位」**的普通用户桌面体验。
**当前情况：** `S1–S4` 四个垂直切片已在分支 `v3.5/ordinary-user-ux` 全量落地并通过全新隔离 Day-0 `M1–M6` 真实 LLM + 无头 Chrome CDP 逐屏审图验收（详见研究专题 [261129-executive-shell-ux-redesign](../research/261129-executive-shell-ux-redesign/README.md) 与正式决定笔记 [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)）；全部 12 条验收标准（`AC-01`–`AC-12`）、`pnpm check`、`pnpm export-dist` 与 `pnpm release-smoke` 全绿，本卡与关联研究专题同步归档。
**未决问题：** 无（12 条验收标准与 `M1–M6` 真机逐屏审图均已闭环；审图期间就地修复左栏三红点重复、Markdown `**粗体**` 星号裸露及新建 `primary-topic` 客户端自动刷新竞态，最终客户端 **1,701 / 1,800 行**）。
**下一步：** 已结案归档并合入 `master`；后续体验迭代按新 issue 立卡推进。

---

## 外部结果三要素

- **触发条件**：普通管理者 / 桌面个人用户通过 `pnpm start`（或安装包）打开桌面私人助理，按真实直觉连续进行日常对话、点击 `+ 新会话` 开独立议题、切换专席、查阅后台进度/交付物/记忆冲突，以及重启后继续使用。
- **用户得到什么**：
  1. **零调试噪音的中文产品壳子**：红框 `轨迹`（`ui-trajectory`）与顶栏 `Finder`（`ui-open-in-app`）彻底移除；左上角 `DSH 本地构建` 替换为中文品牌 **`私人幕僚台`**；
  2. **绝不迷路的“单一私人助理”心智（方案 B-Lite）**：左栏全局导航第 1 项永驻 **`私人助理`** 一键回家锚点，任何非主理人主线页右上角常驻主色 **`← 回到私人助理`**；用户在干净 `<deskDir>` 内点击 `+ 新会话` 开启的 `cabinet-general` 根会话自动作为**同一位主理人的分话题（`primary-topic`）**，共享长期记忆、`remember_preference` 与 `cabinet_ask`，绝不再出现失忆分身冒充私人幕僚；
  3. **当前对话内无缝伴随视图（绿框 2 `conversation.view`）**：`对话` 右侧由 **`进展与成果`**（后台任务进度 + 交付物直开右栏溯源 + 待办）与 **`TA 记得的`**（主理人画像/记忆/冲突一键裁决；专席白话隔离边界与专项记忆）取代原工程师 `轨迹`；同时记忆冲突在主理人底栏 `ambient-dock` 即时浮出 1 键裁决条；
  4. **输入栏发送前直觉微调（绿框 4 `conversation.input.left`）**：放 **`快答 / 深想`**（取消后台静默压 `low` 的表里不一；`深想` 真走高思考并先拆核心矛盾与框架）与 **`🤝 请幕僚 ▾`**（动态枚举清单，零硬编码，留在主窗内直接点将后台隔离专席）；
  5. **人话化的左栏全局资产（绿框 1 `sidebar.panellist`）**：清晰分为 **`私人助理`** · **`记忆与日程`**（画像、偏好、冲突、承诺日程、收件箱与历史交付物）· **`我的幕僚`**（编成、安全边界与 1v1 直连，路径搬家/审计/源码编辑折入高级区）；
  6. **干净不抢锁的启动体验**：`tools/dev/start.sh` 新起实例前自动清掉旧账本 dev 实例，杜绝多实例争抢 `session.lock`。
- **完成条件**：`S1–S4` 全部垂直切片落地并满足文末 `## 验收标准` 全部 12 条硬指标，真实 DeepSeek LLM + 无头 Chrome CDP 下逐一实测 `M1–M6` 全部 6 条用户操作路径并审图确认（浏览器 `consoleProblems=0`、`exceptions=0`），`pnpm check`、`pnpm export-dist` 与 `pnpm release-smoke` 全绿。

---

## Goal-Driven 执行协议（`/goal` 自主推进纪律）

> 本节供长程 `/goal` 或跨对话接力直接驱动执行，确保每一步目标明确、证据扎实、绝不假绿。

1. **分支与锚点纪律**：
   - 从当前 `master` 切出专用工作分支 `v3.5/ordinary-user-ux`；
   - **每完成 1 个垂直切片（`S1`..`S4`）必须同时交付「代码 + 单元/集成测试 + 契约更新」**，跑通本片必过证据后落 1 个独立 Commit 锚点，并实时回填下方 `## 切片台账`；
   - 严禁把临时调试脚本或损坏测试带入提交，每次 `git commit` 前核对 `git status` 与 `git diff --stat`。
2. **六条不可破红线**：
   - **绝不碰 `vendor/dsh/`**（只读铁律，Gate 5 机械阻断）；
   - **绝不禁用原生 `ui-sidebar`**（Gate 3）；
   - **运行时核心零示范席位 ID 硬编码**（Gate 1：主理人与可咨询专席一律从声明式 `primary` / `canConsult` / `manifest.seats` 动态读取）；
   - **物理三档隔离纹丝不动**（Gate 4：`primary-topic` 仅适用于 `<deskDir>` 下的 `cabinet-general` 根会话；`cabinet-external` / `cabinet-sealed` 与外部工作区会话零越权、零 `cabinet_ask` 泄漏）；
   - **严守 4 条 DSH 跨版本护栏**（Gate 2：禁 `agents.roots()`、`agents.resume()`、`settings.register()`、手写 JSONL；自定义消息源交叉 `& ContextFormed`）；
   - **薄客户端模块化预算受控**：因 V3.5 正式引入中文品牌、`conversation.view` 双伴随 Tab、`conversation.input.left` 双胶囊与 `记忆与日程`/`我的幕僚` 清晰分层，在 `S1` 同步将薄客户端门禁预算（Gate 7b `checks/gates/build-freshness.mjs`、`tests/composition/v2-bundle.spec.ts`、`docs/policy.md`）由 `1,000` 行调整为 **`<= 1,800` 行**，严禁继续靠把代码压成单行丑代码凑行数，也严禁无节制膨胀超出 `1,800` 行。
3. **禁止“测绿即过”的硬证据要求**：
   - **S1**：必须实跑 `pnpm start --fresh` + `probes/cdp/webui-preflight.mjs` 绿灯（确认禁用 `ui-trajectory` / `ui-brand-official` / `ui-open-in-app` 后 boot graph 与 `ui-attachment` 零报错），并实测新建 `primary-topic` 会话能看到 `USER.md`/长期记忆、挂有 `remember_preference` + `cabinet_ask`，且 `start.sh` 连续两次 `--fresh` 后仅存 1 个 dev 进程、0 个僵尸锁；
   - **S2**：必须实机 CDP 截图验证 `对话 | 进展与成果 | TA 记得的`（确认红框 `轨迹` 已彻底消失）、在 `TA 记得的` 与底栏 `ambient-dock` 一键裁决记忆冲突并真实落盘；
   - **S3**：必须实查真实会话日志 `request/header` 与 `plugin:cabinet/effort-override`，证明 `快答` 走 `low`、`深想` 不被压低（真走高思考）且点将 `🤝 请幕僚` 在主窗口内成功触发 `cabinet_ask` 后台委派；
   - **S4**：必须实跑全新隔离 Day-0 实例下的 `M1–M6` 6 条普通用户路径真机 CDP 逐屏截图审图（`consoleProblems=0`、`exceptions=0`）、`wc -l packages/dsh-smart-assistant/src/client/**/*.ts <= 1800`、`pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 全绿。
4. **遇阻停点（触发即转 `等人拍板`，绝不强行绕过）**：
   - 发现某项目标必须修改 `vendor/dsh` 才能实现；
   - 禁用 `ui-trajectory` / `ui-open-in-app` / `ui-brand-official` 引发任何无法通过本仓适配解决的客户端启动或功能回归；
   - 客户端总行数逼近 `1,800` 行红线。

---

## 切片台账（跨对话 / `/goal` 唯一进度源）

| 切片 | 主题 | 状态 | 核心交付与必过证据 | 提交锚点 |
|---|---|---|---|---|
| **S1** | 去噪 + 回家闭环 + 同源主理人分话题 + 启动器止漏 | **已完成** | `cordis.patch.yml` 禁用 `ui-trajectory`/`ui-brand-official`/`ui-open-in-app` 并登记 `docs/contracts/product.md`；新增 `brand-and-home.ts` 注册中文品牌 `私人幕僚台`（`sidebar.brand.mark/name`）与左栏第 1 项 `私人助理` 一键回家入口；`sidebar-slots.ts` 全场景常驻主色 `← 回到...` + 活态幕僚胶囊 + `primary-topic` 行首/Hero 标示；`service.ts` + `snapshot.ts` + `brain-hooks.ts` + `cabinet-routes.ts` 落地 `<deskDir>` 下 `cabinet-general` 同源 `primary-topic` 与非 desk 临时会话防冒充规则；`tools/dev/start.sh` 新起前先收旧实例；薄客户端预算调至 `<= 1,800` 行。**实测证据**：`src/client/**/*.ts` 1,170 / 1,800 行；`pnpm check` 17 套件 93/93 + 17/17 门禁全绿；连续 2 次 `pnpm start --fresh` 自动收旧（`33300→85372→86122`），`webui-preflight.mjs` 绿（64 entries），`ps` 仅存 1 个 dev 实例 | `c6711d8` |
| **S2** | 绿框 2 伴随 Tab（`进展与成果` + `TA 记得的`）+ 冲突即时浮出 | **已完成** | 新增 `session-views.ts` 注册 `conversation.view` 两个 per-session Tab（`cabinet-progress` 展示后台幕僚任务/审批入口、收件箱、交付物一键右栏溯源与承诺日程；`cabinet-memory` 在主理人/分话题展示画像、长期记忆与冲突一键裁决，在专席展示白话三档隔离边界与专项记忆，在外部临时会话明示不连长期记忆并引导一键回主理人）；`ambient-dock.ts` 补齐 `pendingConflicts` 1 行即时采纳/保留裁决条。**实测证据**：`src/client/**/*.ts` 1,422 / 1,800 行；`pnpm check` 17 套件 94/94 + 17/17 门禁全绿（实机 CDP 截图将在 S4 全路径 M1–M6 一并取证） | `62a5307` |
| **S3** | 绿框 4 输入栏微调（`快答 / 深想` + `🤝 请幕僚`）+ 真实深度联动 | **已完成** | 新增 `composer-controls.ts` 注册 `conversation.input.left` 双克制胶囊（`⚡ 快答 / 🧠 深想` + 动态读取 `canConsult` 的 `🤝 幕僚：自动 / 请 <专席>`，零硬编码）；新增认证端点 `POST /api/cabinet.turn-intent` 并在 `/api/cabinet.state` 透出 `turnIntentBySession`；`service.ts` + `roster-bridge.ts` + `brain-hooks.ts` 联动：选择 `deep` 时解除 `primary_default_low` 压制（`reason: 'user_deep_mode'`）并通过 B8 安全 `agent/pre-step` 每轮单次注入系统拆解与单次点将指引（发单后自动清回自动）。**实测证据**：`src/client/**/*.ts` 1,511 / 1,800 行；`pnpm check` 17 套件 95/95 + 17/17 门禁全绿 | `f9a6f3b` |
| **S4** | 绿框 1 全局面板人话重组（`记忆与日程` + `我的幕僚`）+ M1–M6 真机 CDP 终验与收口 | **已完成** | 新增 `memory-hub-panel.ts` 独立人话卡片化 `记忆与日程` 面板（画像偏好、共享背景、置顶冲突裁决、承诺日程、收件箱与历史交付物，按需展开编辑）；`cabinet-panel.ts` 聚焦 `我的幕僚` 并将工作台搬家折入 `<details>` 高级区；真机审图就地修复左栏红点单一归属、`**粗体**` 渲染与新建 `primary-topic` 客户端自动刷新竞态（`store.probeUnknownSession` + Host `ctx.agents.list()` 合并）。**实测证据**：全新隔离 Day-0 `M1–M6` CDP + 真实 DeepSeek LLM（`runtime/tmp/v35-cdp-verify/report.json` + `01..07.png`）全绿（`consoleProblems=0`、`exceptions=0`、`boot graph=64`、主理人 `user_deep_mode`、新话题 `Dedicated topic thread` 且 `ephemeralTag=null`/`composerControlsVisible=true`、`TA 记得的` 1 键采纳冲突落盘）；`src/client/**/*.ts` **1,701 / 1,800 行**；同步 `docs/` 与决定笔记 [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)；`pnpm check`（17 套件 96/96 + 17/17 门禁）、`pnpm export-dist`、`pnpm release-smoke` 全绿 | 本次结案提交 |

---

## 方案与取舍

完整 5 处真实根因、6 条普通用户操作模拟（`M1–M6`）、`vendor/dsh` 槽位可行性核实与 1 红 4 绿精确落位详见已定性研究正文：[261129-user-journey-and-slot-architecture.md](../research/261129-executive-shell-ux-redesign/261129-user-journey-and-slot-architecture.md)。

核心取舍摘要：
1. **顺应而非对抗 `+ 新会话`（方案 B-Lite）**：原生 `ui-sidebar` 的 `+ 新会话` 与非桌面端左上角 Logo 均调用 `openNewSession()`，普通人肌肉记忆必然触达；将 `<deskDir>` 下的 `cabinet-general` 新建根会话收编为同源 `primary-topic`（共享主理人记忆/工具/调度），同时保持 `cabinet-external` / `cabinet-sealed` 与非 `<deskDir>` 会话的严格隔离。
2. **用业务伴随视图替代工程调试视图**：移除 `ui-trajectory`（红框 `轨迹`）与 `ui-open-in-app`（顶栏 Finder），在 `conversation.view` 落地 `进展与成果` 与 `TA 记得的`，让“聊过程 / 看成果 / 查记忆裁决冲突”留在同一上下文内 0 迷路切换。
3. **显性化推理深度，消除表里不一**：废弃后台静默强压 `low` 却在 UI 展示 `High` 的黑盒逻辑，把 `快答 / 深想` 与 `🤝 请幕僚 ▾` 放到发送前的 `conversation.input.left` 黄金位。
4. **诚实调整客户端薄壳预算**：由已触顶的 `1,000` 行调整至 `<= 1,800` 行，换取清晰的组件分层与可维护单测，拒绝靠单行压缩伪造达标。

---

## 验收标准

| 编号 | 验收项 | 核验方式（硬证据） |
|---:|---|---|
| **AC-01** | 红框 `轨迹` Tab、顶栏 `Finder` 图标与 `DSH 本地构建` 彻底从主视图移除，左上角显示中文品牌 `私人幕僚台`，且 `ui-attachment` 等插件零加载异常 | `cordis.patch.yml` + `docs/contracts/product.md` 台账（Gate 8）+ `webui-preflight.mjs` 绿 + CDP 截图无 `轨迹`/无 `DSH 本地构建` |
| **AC-02** | 左栏全局导航（绿框 1）清晰呈现 `私人助理` · `记忆与日程` · `我的幕僚` 三项入口；在任意面板或会话点击 `私人助理` 1 次即回到主理人总对话 | 客户端单测 + CDP 实测 `M1` / `M6` 截图与状态断言 |
| **AC-03** | 任何非主理人总入口页面（1v1 专席、`primary-topic` 分话题、外部临时会话）右上角（绿框 3）恒常展示主色 `← 回到私人助理`；主理人总入口内展示活态幕僚状态胶囊（空闲 / 忙碌 / 待确认） | 客户端单测 + CDP 实测切换回主线截图 |
| **AC-04** | 用户在 `<deskDir>` 下点击 `+ 新会话` 新建 `cabinet-general` 根会话时，自动作为同源 `primary-topic` 共享 `USER.md`/长期记忆、`remember_preference` 与 `cabinet_ask`；非 `<deskDir>` 匿名会话明确自报临时对话、绝不冒充主理人 | Host 集成测试 + 真实 dev 会话日志验证 `M2`（新建话题能识别已有背景并可调度） |
| **AC-05** | 会话顶部 Tab 栏（绿框 2）呈现 `对话 \| 进展与成果 \| TA 记得的`：`进展与成果` 展示后台任务与交付物（支持一键右栏溯源）；`TA 记得的` 在主理人/分话题支持一键裁决记忆冲突，在专席展示白话隔离边界与专项记忆 | 客户端单测 + CDP 实测 `M4` / `M5` 截图与冲突落盘校验 |
| **AC-06** | 记忆冲突产生时，主理人对话底部 `ambient-dock` 与 `TA 记得的` Tab 均立即可见并支持 1 键采纳/保留，不再静默冻结在二级后台 | Host/Client 单测 + CDP 实测冲突即时浮出与裁决生效 |
| **AC-07** | 输入栏中间（绿框 4，`conversation.input.left`）呈现克制的 `快答 / 深想` 与动态 `🤝 请幕僚 ▾`（零示范席位 ID 硬编码）；`快答` 对应 `low`、`深想` 解除 `low` 压制走真实高思考并先做系统拆解；点将可在主窗口触发 `cabinet_ask` | Host/Client 单测 + 真实会话 `request/header` 与 `M3` 实测证据 |
| **AC-08** | `记忆与日程` 面板以人话卡片呈现画像偏好、置顶冲突、承诺日程、收件箱与历史交付物；`我的幕僚` 聚焦幕僚编成与 1v1 直连，路径搬家/审计流水/源码编辑折叠进高级区 | 客户端单测 + CDP 实测 `M6` 审图 |
| **AC-09** | `tools/dev/start.sh` 连续执行 `pnpm start --fresh` 或产物更新后重跑时自动停止旧账本 dev 实例，磁盘与进程表仅存 1 个 dev 实例、`0` 个遗留 `session.lock` 抢锁 | 启动器单测 / 实机连续 `--fresh` 验证 `ps` + `lsof` 仅 1 实例 |
| **AC-10** | 全部工程底线与安全隔离零倒退：`vendor/dsh` 洁净（Gate 5）、`ui-sidebar` 保留（Gate 3）、零示范席位硬编码（Gate 1）、三档物理隔离（Gate 4）、薄客户端 `src/client/**/*.ts <= 1800` 行（Gate 7b） | `pnpm check` 全套件与全门禁全绿 |
| **AC-11** | 全新隔离 Day-0 实例下走完 `M1–M6` 6 条普通用户路径，无头 Chrome CDP 全程 `consoleProblems=0`、`exceptions=0`，逐屏审图确认无布局错位或黑话裸露 | CDP 走查报告 + 逐屏截图审图记录 |
| **AC-12** | 现行文档契约同步更新（`docs/contracts/product.md`、`docs/architecture.md`、`docs/policy.md`、`docs/decisions.md`），交付包构建与发包冒烟通过，沉淀决定笔记 `notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md` | `pnpm export-dist` + `pnpm release-smoke` + `pnpm check` 全绿 |

---

## 仍未取

- （实施完成后由用户做最终桌面实机手感与品牌命名确认）

## 关闭条件

- `S1–S4` 全部交付并在 `## 切片台账` 记录真证据与提交锚点；
- `AC-01` 至 `AC-12` 全部核验通过；
- 沉淀决定笔记 `notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md` 并完成 `审查：` 记录；
- 本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`，同步将关联研究题 `261129-executive-shell-ux-redesign` 整目录归档至 `_backlog/_archive/research/`，全仓 `pnpm check` 全绿。
