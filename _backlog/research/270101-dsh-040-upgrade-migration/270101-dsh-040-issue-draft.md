---
topic: DSH 0.4.0-rc.2 升级实施卡的候选草案
intent: 先在 research 里推敲；证据与切片被评审到足够有信心后，再 promote 为 _backlog/issues 的门牌卡
---

# 候选 issue 草案（未 promote）：把 `vendor/dsh` 从 `dsh-v0.3.0-rc.4` 升到 `dsh-v0.4.0-rc.2`

> 研究期草案（2027-01-01）｜ 尚未 promote 为 issue；不授予实施许可，不代表已立卡状态。证据与方案收敛后再按 `_backlog/issues/README.md` 的形状迁入。

**问题与期望结果：** 本仓当前钉 `dsh-v0.3.0-rc.4`，分发包 `dsh-smart-assistant@0.5.2` 的 `engines.dsh = ">=0.3.0-rc.4 <0.4.0-0"` 在 `0.4.0-rc.2` 上会被启动预检禁用。用户要求升到 `dsh-v0.4.0-rc.2`，第一位是**升级后插件能安装、激活并正常运行**，不是顺手接入主机新功能。完成后 pin、版本边界、现有契约、测试、真宿主安装与文档都应在同一套证据上收口。

**当前情况：** 研究进行中（[题名页](./README.md)）：上游手册与 0.4.0-rc.2 源码已核；本仓 baseline `pnpm typecheck` 5/5 通过；本仓没有 workflow/Ralph、timer、agentLoop.create、agentCarrier、outputSchema、PTC 三键等硬引用，但有 `engines.dsh` 断代、LLM 类型图声明、点号 Cordis 服务键、workspace v3 组合测试、headless/闭集清单和版本文档这些必改面。计划见 [migration plan](./270101-dsh-040-migration-plan.md)，实现细节取证见 [宿主材料](./270101-dsh-040-host-runtime-impact.md) 与 [客户端/组合材料](./270101-dsh-040-client-composition-impact.md)。

**未决问题：** 无阻塞项；typecheck 的实际报错、真实组合测试的 HOST_PLANE/闭集差异、全局 0.4.0-rc.2 真安装结果在实施中据实补进切片台账。若发现新默认行为触及既有合同（例如遥测、辅助模型或工作区 v3 语义），先登记风险并单独裁决，不在本卡顺手扩大授权。

**下一步：** 先完成研究、复核争议面并打磨到足够有信心；promote 为正式 issue 后才进入 S1→S5 实施。每一步以真跑命令/真实组合/真宿主为证，最后归档。

## 已知与未决

### 已确认事实

- **目标与基线**：`dsh-v0.3.0-rc.4`（`22a53e17f6b4c380`）→ `dsh-v0.4.0-rc.2`（`29eacede0b60be1d`），1,159 commits；Node 门槛未变（`^24.22.3 || >=26.13.1`），本机 Node 24.23.0、全局 DSH 已是 0.4.0-rc.2、pnpm 11.28.5 与目标一致。
- **P0-1 引擎预检**：现行 range 在 `includePrerelease` 下仍拒绝 `0.4.0-rc.2`；`engines.dsh` 决定预检，旧宿主会禁用整行。新范围采用 `>=0.4.0-rc.2 <0.5.0-0`，包版本跨 minor 断代到 `0.6.0`。
- **P0-2 LLM 类型图**：`src/host/brain-hooks.ts` 仍在 `declare module '@deepseek-ai/dsh-llm'` 声明 `MessageSourceMap`；0.4 要求改到 `@deepseek-ai/dsh-llm/types`，否则 TypeScript 可丢合并，根值导入 `createUserMessage`/`ContextFormed` 不变。
- **P1-1 Cordis 关联键**：客户端 `remote.userQuestions` 桥的 inject/get/optional map/测试都还是点号；0.4 只是静默归一化，下一轮删兜底，必须改 `remote:userQuestions`，属性访问 `ctx.remote.userQuestions` 不变。
- **P1-2 死 workflow 面**：`cabinet-core.patch.yml` 三处 `workflowEngine: true` 隔离、headless 的 `tool-workflow` 禁用行、`HEADLESS_CODING_ROWS`/guard 包名与测试期望都还指向上游已删对象；须清理并让 headless SSOT 与 overlay 同源。工具策略的 `workflow`/`run_workflow` deny 作为未知来源防御保留。
- **P1-3 workspace v3 / 组合**：本仓生产路径只用 `workspaceRegistry` 的 `create`/`archiveSession`/`unarchiveSession`/`pinSession`/`archivedSessionIds` 与 `workspaceId` 建 Session，未读旧 `Workspace.path`；运行期/测试须在 v3 形状下复验。Web 新活跃行（auxiliary-model 等）必须逐行审阅进闭集雷达，CUA 两行继续关闭。
- **P1-4 `session_recall` 不误迁**：本仓直接依赖 `sessionQuery.searchSessions/listSessions/filterEvents/readTitleSnapshots`，0.4.0-rc.2 仍保留该 API 与 `openAt`；显式侧栏/实验工具的新 `sessionSearch` 不替代本仓带污点分类/归档元数据的召回路径。保留 `session-query-sqlite` 覆盖并加真 SQLite 证据。
- **无命中项**：timer 旧键、`ctx.on/once` 布尔第三参、`agentLoop.create`、`agentCarrier`、`parentAgentOptionsForDelegation`、subagent `outputSchema`、workflow/Ralph 包 import、PTC 三配置、`session/page`/`/client/directories`/`scrollMark`/`newFilePreview` 均不在本仓生产代码。
- **上游行为风险（记录，不自动扩权）**：辅助模型默认可能改变标题请求提供方/计费；Web 产品分析/遥测默认条件变化；workspace v3、schedule v3 与新 5 类 Session 事件带来存储单向性。CUA 仍按已否决路线关闭。

### 历史 ADR 与否决边界核对

- 已查 `docs/contracts/{product,presets,security,data-model}.md` 直链、`notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md`、`notes/rejected/`、`_backlog/triggers.md` 与活跃 `notes/`：既有“vendor 只读、断代不双版本、CUA 关闭、core 零 DSH 依赖、静默运行”边界继续成立；0.4 跨 minor 需要新的架构 Note，旧 0.3 Note 保留为历史并互链。
- 本仓历史先例：`261215-upgrade-dsh-030.md` 的跨 minor 换包版本、`261218-upgrade-dsh-030-rc4.md` 的同线只收 `engines.dsh` 下界；本轮是跨 minor，因此换包版本 + 收新下界 + 清旧上限。

### 已拍板（用户本轮授权）

1. 目标 pin `dsh-v0.4.0-rc.2`，唯一升 pin 通道 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync`。
2. 本轮优先保证插件安装/激活/运行；新上游功能默认不扩面。
3. 断代 `dsh-smart-assistant@0.6.0`、`engines.dsh=">=0.4.0-rc.2 <0.5.0-0"`，不保留 0.3 双兼容。
4. 现有 0.3 Note 不能承载 0.4 的新边界，新建 0.4 架构迁移 Note（`去向：implemented`）。

## 方案与取舍

1. **先立卡后动 pin**：研究计划与 issue 先落库提交，再升 pin；避免把“改了什么”与“为什么改、如何验”混成一团。
2. **只改本仓适配层**：`brain-hooks` 类型图入口、客户端 colon 键、组合死引用、闭集/headless 测试装置、版本与文档；不碰 vendor。
3. **保留自研召回架构**：`sessionQuery` 是当前带污点/归档/席位分类的召回核；不因上游新增 `sessionSearch` 就换路，除非源码证明旧路径失效且新路径能证明同等安全语义。
4. **headless 与红线保持 fail-closed**：只删除已不存在的 workflow 行；新 base 行逐行审阅；CUA 关闭、`ui-sidebar` 永不关闭。
5. **版本断代同步发布/安装事实**：`engines.dsh`、README/AGENTS/架构/合同、工具注释、验证账本与安装手册口径一致；真宿主安装验证通过后才写 verified。
6. **不做**：不改 vendor；不兼容 0.3 与 0.4；不借升级接新功能；不自动改上游默认隐私/计费行为；不把旧 `_dist` 当新版本发布物；不机械刷新金样。

## 外部结果三要素

- **触发**：用户明确要求把 `vendor/dsh` 从 `dsh-v0.3.0-rc.4` 升级到 `dsh-v0.4.0-rc.2`，并按仓库流程落地。
- **用户得到**：`dsh-smart-assistant@0.6.0` 在 DSH `0.4.0-rc.2` 上可安装、可装配、可激活；原有三档隔离、headless fail-closed、自研召回、UI 与归档行为不退化。
- **完成条件**：验收表全过；pin/产物/typecheck/全量门禁/真浏览器/全局 0.4.0-rc.2 真安装均有真跑证据；现行文档与迁移 Note 同步；卡与研究按规则归档。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---|---|---|---|---|---|---|
| 1 | `vendor/dsh` 精确升到目标 tag | 编排 | `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` | `vendor/UPSTREAM.md` 与 submodule HEAD/detached 一致；vendor 洁净；Gate 5 绿 | 无确认标志/树脏拒绝；手改 vendor 红 | `sync-dsh.ts`、Gate 5 |
| 2 | 版本边界覆盖 0.4 且拒绝 0.3/0.5 | 编排 | 根/包 manifest | `0.6.0` 同步；range 接受 `0.4.0-rc.2`/`0.4.0`，拒绝 `0.3.0-rc.4`/`0.5.0-rc.1`；Gate 6a 绿 | 旧 range/版本不一致红 | `vendor-release.ts`、README/docs |
| 3 | 新 pin 可编译 | 确定性 | `pnpm typecheck` | 5 个 program 通过；类型图声明在 `/types` | 真实 API 漂移 -> 修适配层 | typecheck、brain-hooks 测试 |
| 4 | 真实组合与三档仍装配 | 确定性/组合 | `cabinet-composition.spec.ts` + build | 裸包名解析 built lib；host/roster 激活；workspace v3 行为通过；闭集无未审阅行 | 旧 HOST_PLANE/旧闭集红 -> 修夹具/审阅表 | `tests/host/cabinet-composition.spec.ts` |
| 5 | 客户端运行在真实 0.4 结构上 | 确定性/UI | 客户端套件 + `pnpm e2e` | `remote:userQuestions` 桥、命令/可选服务、Action Board/事项卡/归档/UI 槽可用；J1–J12 通过 | 点号残留/槽位失效 -> 修接线，不弱化断言 | `tests/client/*`、CDP journeys |
| 6 | 自研召回与安全语义不退化 | 确定性/安全 | 真 `sessionQuery`、taint 套件 | 仍走 `sessionQuery` 且有 `openAt` 覆盖；机密/外源/归档分类包裹不变 | 误换服务/误删配置 -> 红 | `session-recall-tool.ts`、taint/recall 套件 |
| 7 | Headless/红线不退化 | 组合/安全 | overlay/guard/闭集测试 | headless 禁用集与 overlay 同源；workflow 死行清除；CUA 仍禁；新行已审阅 | 死行、未审阅活跃行、CUA 放开 -> 红 | headless/composition/Gate 8 |
| 8 | 现行文档/Note/发布账本一致 | 编排 | docs/notes/manifests/tools | 版本/范围/pin 口径一致；迁移 Note 入链；旧历史不回填；`release-verification.json` 有 `0.4.0-rc.2: verified` | 旧范围残留/Note 断链 -> 红 | Gate 16、文档核对 |
| 9 | 全地板、真宿主安装可运行 | 编排 | `pnpm check`、`pnpm e2e`、全局 DSH 兼容矩阵、必要的 release/upgrade smoke | 真跑绿且有证据；全局 `0.4.0-rc.2` 接受 tarball 并出现 preset；安装无插件禁用行 | 任一真红 -> 不翻 `已结`；环境噪声单列 | `pnpm check` / compat / release |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 研究定性与先立卡 | 已完成 | 三份研究材料与本题名页就位；本卡先于 pin/源码提交。 |
| S1 升 pin、重建 vendor、生成 paths、typecheck 暴露 | 未开始 | — |
| S2 宿主/运行时适配与核心套件 | 未开始 | — |
| S3 客户端/组合死引用、闭集与 headless 清理 | 未开始 | — |
| S4 版本断代、文档/发布与迁移 Note | 未开始 | — |
| S5 全地板、真宿主安装、收口归档 | 未开始 | — |

## 关闭条件

验收标准 1–9 全绿；S0–S5 每片有真跑命令与证据；`审查：`/`去向：` 已记；`vendor/dsh` 无手改；卡翻 `已结` 并归档，研究题无活消费者后按规则归档；`pnpm verify` 与适用发布证据通过。

## 去向

`implemented` — 待交付后落 `notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`（当前仅计划路径，不提前写 implemented），并在 `docs/contracts/product.md` 与 `docs/architecture.md` 挂活入链。
