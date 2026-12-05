---
status: 已结
opened: 2026-12-05
---

# BUG-395–424 系统性根因分析与全量修复收口（30 项）

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 `2671/3000` LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（4 视口全绿） + live CDP 实机探针全绿 + `pnpm verify-notes-archive` 绿｜去向：none ｜ 可关闭：是

> 来源：用户本轮明确授权根据 handoff 自主按仓库流程分析根因、拟定计划并全面推进修复 [`../../bugs/README.md`](../../bugs/README.md) 全部 30 项活跃缺陷（`BUG-395`–`BUG-424`，含 2 个 P0 与 28 个 P1），严格遵守 `vendor/dsh` 只读铁律（Gate 5）、客户端 `<= 3,000` LOC 与 `!important <= 20` 预算（Gate 7b）及 [`docs/testing.md`](../../../docs/testing.md) 五级测试台阶。

## 外部结果三要素

- **触发**：`_backlog/bugs/` 新登记 30 个 UI/UX 与前后端协同缺陷（2 个 P0、28 个 P1），按共享代码所有权归纳为五大修复波次：
  1. **Wave 1 · P0 阻断与核心导航 / 席位自愈（BUG-395 / BUG-396 / BUG-397 / BUG-415 / BUG-417）**：`ui-workspace` 快捷键泄漏误归档主理人/专席锁死；`快答 / 深想` 与原生 `ModelSelect` 裂脑且点击短路；品牌 `<button>` 热区漏绑与 macOS 折叠顶栏；冷启动恢复空白会话竞态与左栏空白分话题泄漏；已归档席位直连与启动对账不自愈。
  2. **Wave 2 · Store 并发、根级轮询与事项 / 轮次生命周期（BUG-398 / BUG-399 / BUG-400 / BUG-418 / BUG-419 / BUG-420 / BUG-424）**：切换管理面板或 1v1 专席后全站轮询停摆；`mutationEpoch` 吞并发 `refresh()` 且卡死 `loading`；事项归档双重 RPC 闪白滞留与恢复导航竞态；`consumeTurnGuidance` 被非用户步偷消费及中断重试失效；定时 `ask_user_question` 超时 `continued` 误清 `pendingQuestion`；答复待定项后轮询弹回 `pending_confirm`；`cabinet_ask` 卡片对报错/繁忙/早期历史永驻运行态。
  3. **Wave 3 · 记忆完整性、`记住这条` 与跨会话隔离（BUG-401 / BUG-416 / BUG-421 / BUG-422 / BUG-423）**：无逐字原话记忆误贴绿色「你的原话」徽章；`Cabinet` 文件保存无乐观锁整文件覆盖与「别记」跨文件前缀误删；确认记忆提案绕过冲突检测与不可信双确认；「记住这条」冷/归档/Fork 会话 404 及含 Markdown 链接外联 422 生错；「进展与成果」破坏 5 类会话隔离并冻结承诺列表。
  4. **Wave 4 · 溯源阅读器、复核凭证与常规流程（BUG-409 / BUG-410 / BUG-411 / BUG-412 / BUG-413 / BUG-414）**：多文件包及含 `verification.json` 包丢失宿主 `hostReceipt` 且默认打开附录而非 `README.md`；刷新后右栏 `SourceLinkedReader` 清空；未访问会话点击交付物打开右栏竞态吞错；含空格/`%20`/括号引用截断 404；引用行号不自动滚动高亮且办公文档重复 `L<n>: L<n>:`；已停用专席定时流程谎称主理人代管实则静默删除日程。
  5. **Wave 5 · CSS / 布局 / Chrome、目录选择器与英文双语化（BUG-402 / BUG-403 / BUG-404 / BUG-405 / BUG-406 / BUG-407 / BUG-408）**：搜索框清除按钮撑满 50% 宽度；并发原生 `<Toast>` Portal 同坐标叠压阻塞「撤销」；事项顶栏 `overflow: hidden` 裁切 `ui-subagent` 按钮；开屏起手卡写死 3 列在窄屏挤压成竖条；一级管理页在 macOS 折叠侧栏下漏接 `--dsh-frame-top-clearance`；`locale: en` 多处泄漏硬编码中文与内部 slug；席位表单「选目录」Web 回退篡改工作台搬家路径。
- **用户得到**：30 项缺陷全部经根因验证与统一抽象落地修复，补齐对应单元测试、DSH 回放/HMR/组合测试与 CDP 实机验证，客户端源码保持在 `<= 3,000` LOC 与 `!important <= 20` 预算内，30 张缺陷卡全部流转归档至 `_backlog/_archive/fixed_bugs/`。
- **完成条件**：Slice 1–6 全部 `已完成`，`BUG-395`–`BUG-424` 全部经 `修复就绪` → `修复落地` → `已修` 归档，全仓 `pnpm check`、CDP 实机旅程与脏态多视口走查全绿，完成阶段收口 Agent Note 体检并归档本卡。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查阅 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、4 份薄合同（[`product.md`](../../../docs/contracts/product.md) · [`presets.md`](../../../docs/contracts/presets.md) · [`security.md`](../../../docs/contracts/security.md) · [`data-model.md`](../../../docs/contracts/data-model.md)）、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：
  - 严守 `vendor/dsh/` 只读（Gate 5）、不禁用原生 `ui-sidebar`（Gate 3）、不引入自造并行 UI 壳（[`2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)）、客户端逻辑 TS `<= 3,000` LOC 且 CSS 单行 `<= 320` / `!important <= 20`（Gate 7b）。

## 方案与取舍

- **Slice 1 · Wave 1 P0 阻断与核心导航 / 席位自愈（BUG-395/396/397/415/417）**：客户端全量拦截泄漏 `ui-workspace` 快捷键并结合宿主活跃席位防归档自愈（BUG-396）；`composer-controls` 与宿主 `bindPrimaryEffort` 以显式 `model/selection` 与 `turnIntent` 对齐并全档映射（BUG-417）；品牌 `<button>` 捕获期 `click` 拦截与无障碍标签同步（BUG-395）；冷启动辨别未绑定空白会话并过滤左栏 `blank` 分话题（BUG-397）；`openDirect` 与 `runReconcileSeats` 对已归档席位自愈（BUG-415）。
- **Slice 2 · Wave 2 Store 并发、根级轮询与事项 / 轮次生命周期（BUG-398/399/400/418/419/420/424）**：根级 `ctx.effect` 统一轮询并支持 `document.hidden` 暂停与唤醒补刷（BUG-398）；`CabinetClientStore` 并发 `refresh` 脏标记合并补刷与 `loading` 必复位（BUG-399）；归档顺序与 `action-board` 单调导航取消守卫（BUG-400）；`consumeTurnGuidance` 强门控 `pendingHuman.length > 0` 与按 `message.id` 去重/提交消费（BUG-418）；对齐 `ask_user_question` `{ pending: true }` `continued` 生命期与官方 `userQuestions` 投影真相（BUG-419）；`answerMatterPendingItems` 置 `active` + `reconcileActiveMatters` 尊重 `answeredSinceDelivery`（BUG-420）；`CabinetAskCard` 兜底解析 `[cabinet_ask <status>]` 文本结果（BUG-424）。
- **Slice 3 · Wave 3 记忆完整性、`记住这条` 与跨会话隔离（BUG-401/416/421/422/423）**：`MemoryHubPanel` 来源徽章与详情三态统一（BUG-401）；`loadSeqRef` + `/api/cabinet.file` `expectedSha256` 乐观锁 + `matchMemoryProposal` 强制匹配 `targetFile` 与全文（BUG-416）；`remember_preference` 入队与 `POST /api/cabinet.memory-proposal` 落盘均执行 `findConflictingLine`（BUG-421）；`handlePinMemory` 读全谱系会话事件并将 Markdown 链接降纯文本去外链（BUG-422）；`CabinetProgressView` 五类会话角色隔离、刷新重读承诺与正确传递交付物标题（BUG-423）。
- **Slice 4 · Wave 4 溯源阅读器、复核凭证与常规流程（BUG-409/410/411/412/413/414）**：`HostVerificationReceipt` 增记 `fileName`、优先采信有效宿主复核凭证并支持多文件切换（BUG-409）；`SourceLinkedReader` 目标通过原生 `contentId` 资源路径持久化跨刷新恢复（BUG-410）；`openDeliverableInReader` rAF + 有界重试与失败提示（BUG-411）；放宽定界引用内空格/`%20`/括号并安全解码 `parsed.file`（BUG-412）；`SourceLinkedReader` 自动滚动定位 `.dsha-reader-hl` 并消除办公文档双重 `L<n>:` 前缀（BUG-413）；前后端统一停用专席定时流程暂停语义（BUG-414）。
- **Slice 5 · Wave 5 CSS/布局/Chrome、目录选择器与英文双语化（BUG-402/403/404/405/406/407/408）**：收窄 `.dsha-search-box` 子选择器（BUG-402）；原生 `<Toast>` 串行队列防叠压（BUG-403）；移除 `.titleCluster` `overflow: hidden` 与刚性面包屑最小宽保 `ui-subagent`（BUG-404）；`.dsha-hero-cards` 响应式栅格（BUG-405）；一级管理页接入 `--dsh-frame-top-clearance`（BUG-406）；补全 `en` 双语本地化与宿主结构化 code 返回（BUG-407）；`cabinet-panel` 跟踪 `browseTarget` 就地渲染并回填 `newDirPath`（BUG-408）。
- **Slice 6 · 全量验证、实时 CDP 复测、卡片归档与 Note 体检**：跑通 `pnpm check`、`pnpm probe:gates`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与实机复测脚本，归档全部 30 张缺陷卡与本卡，完成阶段收口 Agent Note 体检。

## 验收标准

1. `BUG-395`–`BUG-424` 共 30 张卡全部经 `修复就绪` → `修复落地` → `已修` 归档至 `_backlog/_archive/fixed_bugs/`，每张卡具备明确 `## 修好定义`、`## 验收证据` 与互补回归测试。
2. `pnpm check`（`typecheck` + `build` + `test` + `verify` 全 17 项门禁，含 Gate 5 `vendor/dsh` 只读洁净、Gate 7b 客户端 `<= 3,000` LOC / CSS 单行 `<= 320` / `!important <= 20`）全绿。
3. 客户端与浏览器实机补充门禁全绿：`pnpm probe:gates`、`pnpm cdp:journeys`、`pnpm walk:dirty` 及在 fresh `pnpm start` 实例上复测实机复现缺陷（`BUG-395` / `BUG-396` / `BUG-397` / `BUG-401` / `BUG-402` / `BUG-404` / `BUG-407` / `BUG-410` / `BUG-417`）。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · Wave 1 P0 阻断与核心导航 / 席位自愈 | `BUG-395/396/397/415/417` | `pnpm typecheck && pnpm build && pnpm test:spec -- action-board-and-native-ux cabinet-ui-slots companion-and-provenance cabinet-routes cabinet-host-and-roster` (5 files, 84/84 passed) | 已完成 |
| Slice 2 · Wave 2 Store 并发、根级轮询与事项/轮次生命期 | `BUG-398/399/400/418/419/420/424` | `pnpm typecheck && pnpm build && pnpm test:spec -- action-board-and-native-ux slot-runtime-integration real-loop-replay-and-chaos cabinet-host-and-roster cabinet-routes` (5 files, 53/53 passed) | 已完成 |
| Slice 3 · Wave 3 记忆完整性、`记住这条` 与跨会话隔离 | `BUG-401/416/421/422/423` | `pnpm typecheck && pnpm build && pnpm test:spec -- companion-and-provenance cabinet-routes cabinet-host-and-roster bug-109-114-contracts bug-158-proposals` (5 files, 65/65 passed) | 已完成 |
| Slice 4 · Wave 4 溯源阅读器、复核凭证与常规流程 | `BUG-409/410/411/412/413/414` | `pnpm typecheck && pnpm build && pnpm test:spec -- verify-reader reader-and-markdown action-board-and-native-ux companion-and-provenance cabinet-routes cabinet-host-and-roster cabinet-ui-slots` (7 files, 94/94 passed) | 已完成 |
| Slice 5 · Wave 5 CSS/布局/Chrome、目录选择器与英文双语 | `BUG-402/403/404/405/406/407/408` | `pnpm typecheck && pnpm build && pnpm test:spec -- action-board-and-native-ux cabinet-ui-slots companion-and-provenance reader-and-markdown slot-runtime-integration` (5 files, 70/70 passed) + `pnpm verify:fast` (16/16 passed; commit `dc60bed`) | 已完成 |
| Slice 6 · 全量验证、CDP 实机复测、客户端收敛与卡片归档 | 全量验收与归档 | `refactor(client)` 收敛共享助手（`4489980`，客户端 `2,671/3,000` LOC 消除 Gate 7b 90% 预警） + `pnpm check`（59 文件 pass + 1 skip live，409/409 测试 + 17/17 门禁）+ `pnpm probe:gates`（15/15）+ `pnpm cdp:journeys`（8/8 `consoleProblems=0, exceptions=0`）+ `pnpm walk:dirty`（4 视口全绿）+ fresh dev 实例 live CDP 复测全绿 + `pnpm verify-notes-archive` 绿 + 30 张缺陷卡归档与 Note 体检 | 已完成 |

## 阶段收口 Agent Note 体检报告

- **现存总量盘点**（`git ls-files notes/`）：`implemented/` 共 17 篇（`architecture` 3 · `feature` 5 · `process` 6 · `testing` 3）、`rejected/` 共 5 篇（`architecture` 2 · `feature` 1 · `process` 1 · `testing` 1）、`archived/` 共 1 篇（`2026-11-29-v3-quick-chat-and-first-mile-ux.md`）、`proposed/` 0 篇。
- **体检动作结果**：新建 0 篇 · 删除 0 篇 · 冻结 0 篇（已有 `archived/` 保持冻结）· 保留 17 篇 `implemented/` + 5 篇 `rejected/`；全仓已记录架构/流程决策均与 V2 现态及 Gate 16 对齐，本轮 30 项缺陷修复均按 [`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 计 `去向：none`。

## 关闭条件

- [x] Slice 1–6 状态均为 `已完成`；
- [x] `BUG-395`–`BUG-424` 全部归档至 `_backlog/_archive/fixed_bugs/`；
- [x] `pnpm check` 及补充浏览器 CDP 验证全部通过；
- [x] 完成 `审查：agent — …`、阶段收口 Note 体检并归档本卡至 `_backlog/_archive/settled_issues/`。
