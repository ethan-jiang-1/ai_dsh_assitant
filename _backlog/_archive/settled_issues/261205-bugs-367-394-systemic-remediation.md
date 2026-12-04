---
status: 已结
opened: 2026-12-05
---

# BUG-367–394 系统性根因分析与全量修复收口（28 项）

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 审查：agent — `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 `2996/3000` LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）

> 来源：用户本轮明确授权自主按仓库流程分析根因、拟定计划并修复 [`../../bugs/`](../../bugs/README.md) 全部 28 项活跃缺陷（`BUG-367`–`BUG-394`，含 4 个 P0 与 24 个 P1），严格遵守 `vendor/dsh` 只读铁律（Gate 5）、客户端 `<= 3,000` LOC 预算（Gate 7b）与 [`docs/testing.md`](../../../docs/testing.md) 五级测试台阶。

## 外部结果三要素

- **触发**：`_backlog/bugs/` 新登记 28 个缺陷（4 个 P0、24 个 P1），系统性归纳为五大根因簇：
  1. **核验信任、引用定位、算术防伪与文档提取（BUG-367/368/370/371/394）**：`parseDeliverableVerification` 放行未核验 `checks[]` 劫持 `host-recomputed` 绿标；`documentPrintsNumber` 漏判 Unicode/括号负号与复合量词；`extractXlsxLines`/`extractXmlElements` 遇稀疏/自闭单元格及 `<si/>` 左移错列；`checkCitations`/`readCitedSource` 硬截断大二进制文档并虚报 `truncated: false`；`SourceLinkedReader` 在 `verificationRows` 为空时隐藏 `seat-declared` 降级警告。
  2. **安全围栏、Lite-IFC 血缘隔离与活记忆防投毒/防竞态（BUG-369/372/373/374/375/376/392）**：`verify_deliverable` 传 `workspace` 绕过 `cabinet-external` 读围栏、相对路径 `lstatSync` 用 `process.cwd()` 绕过软链拦截；`confidentialRead` 漏追他席 `authorizedDirs` / 非外联 `advisors/<id>/` / `sessions/`；`resolveLazyParent` 错把专事 `originSessionId` 当父会话造成跨专事/主场污点回流；`remember_preference` 缺 `withBrainWriteLock` 且 `provenance` 绕过注入/外链校验；干净轮 `consolidate.ts` 跳过 `normalizeMemoryBullet`；`agent/pre-step` 扫描 `ownEvents()` 漏掉首步 `user/message` 并致 `delegateSeatId` 卡死。
  3. **`RosterBridge` 专事状态机、派单回滚、切档轮转与原生日程同步（BUG-377/378/379/380/381/382）**：`cabinet_ask` 提前 `syncMatterFromDispatch` 致失败路径永久卡死 `active` 与幽灵 ID；`handleMatterTurnEnd`/`syncMatterFromDispatch` 忽略 `pendingAnsweredAt` 复活已拍板项；`routines.ts` `HH:mm` 与 `ScheduleService` `HH:mm:ss` 不兼容且吞错假绿；`toggle-disabled` 不刷新原生 `ctx.schedule`；切档轮转 `archiveSession` 报错回滚时把旧 `cabinet-sealed` 写回已绑定 `cabinet-external` 的新会话；`activeRoutineRunBySession` 标量覆盖并发例程。
  4. **浏览器客户端状态安全、内联作答、槽位与 `cordis.patch.yml` 组合（BUG-383/384/385/386/387/393）**：`MemoryHubPanel` 在加载失败或未就绪时提交快记/行内编辑会静默清盘；`reader-model`/`markdown-safe` 丢弃 `#` 引文定位符；`MatterCard` 内联 `ui-user-questions` 漏 `timed` 配置与 `sessions`/`remote` 注入且允许空选/重复提交；`composer-controls` 失败不回滚原生 `reasoningEffort` 且漏订晚绑定 `modelDirectories`；`CabinetHeroSeat` 卸载误删 `data-dsha-surface="specialist"`（同时须严守 Gate 7b `<= 3,000` LOC 预算）。
  5. **随包引导、Headless 隔离导出、策展技能与诊断脚本（BUG-388/389/390/391）**：`morning-brief` 技能示例使用 `HH:mm` 遭 `ScheduleService` 拒收；`bootstrap.mjs --workspace` 被 `cabinet-host` 静默忽略；随包与发行手册的 Headless 指引遗漏根平面裁剪；`diagnose-core.mjs` 在当前 `deskDir` 桶存在时跳过全部桶扫描。
- **用户得到**：28 项缺陷全部经根因验证与统一抽象落地修复，补齐对应单元测试、DSH 回放/HMR/组合测试与 CDP 实机验证，客户端源码保持在 `<= 3,000` LOC 预算内，28 张缺陷卡全部流转归档至 `_backlog/_archive/fixed_bugs/`。
- **完成条件**：Slice 1–6 全部 `已完成`，`BUG-367`–`BUG-394` 全部经 `修复就绪` → `修复落地` → `已修` 归档，全仓 `pnpm check`、打包/发版一致门与 CDP 实机旅程/脏态走查全绿，完成阶段收口 Agent Note 体检并归档本卡。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查阅 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、4 份薄合同（[`product.md`](../../../docs/contracts/product.md) · [`presets.md`](../../../docs/contracts/presets.md) · [`security.md`](../../../docs/contracts/security.md) · [`data-model.md`](../../../docs/contracts/data-model.md)）、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：
  - 严守 `vendor/dsh/` 只读（Gate 5）、不禁用原生 `ui-sidebar`（Gate 3）、不引入外部 Eval/自造并行 UI 壳（[`2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)）、若新增 `cordis.patch.yml` 覆盖行（如 `tool-ask-user`）须同步登记于 `docs/contracts/product.md` §三 override 台账（Gate 8）。

## 方案与取舍

- **Slice 1 · 核验信任、引用定位、算术防伪与文档提取（BUG-367/368/370/371/394）**：收紧 `parseDeliverableVerification` 仅对通过复算的 `figures`/`totals` 授予 `host-recomputed`；扩展 `documentPrintsNumber` 拦截 Unicode/括号负数与复合/科学计数/英文缩写量词；补全 `extractXmlElements` 自闭元素保留与 `extractXlsxLines` 列坐标稀疏映射；重构 `checkCitations`/`readCitedSource` 避免误截断并如实透传 `truncated`；修正 `SourceLinkedReader` 在空行场景展示 `seat-declared` 警告。
- **Slice 2 · 安全围栏、Lite-IFC 血缘隔离与活记忆防投毒/防竞态（BUG-369/372/373/374/375/376/392）**：修复 `verify_deliverable` 相对软链 `cwd` 解析与 `workspace` 围栏越界；补全 `confidentialRead` 全席 `authorizedDirs` / 非外联 `advisors/` / `sessions/` 追踪；移除 `resolveLazyParent` 错绑 `originSessionId` 并补齐 `session_recall` 父绑定拦截；为 `remember_preference` 加锁与 `sanitizeProvenance` 安全过滤；在干净轮巩固统一调用 `normalizeMemoryBullet`；修复 `agent/pre-step` 基于 `payload.messages`/`payload.turn` 注入并及时清理 `delegateSeatId`。
- **Slice 3 · `RosterBridge` 专事状态机、派单回滚、切档轮转与原生日程同步（BUG-377/378/379/380/381/382）**：推迟 `syncMatterFromDispatch` 至派单成功受理并修全错误出口；抽取统一 `resolveMatterPendingItems` 守住 `pendingAnsweredAt`；统一例程 `HH:mm:00` 规范化与错误显式上报回滚；`toggle-disabled` 同步刷新原生 `ctx.schedule`；切档轮转第 4 步提交后 `archiveSession` `WorkspaceActiveSessionError` 只告警不回滚旧预设；`activeRoutineRunBySession` 改为可区分并发/排队与普通轮次的归因跟踪。
- **Slice 4 · 浏览器客户端状态安全、内联作答、槽位与 `cordis.patch.yml` 组合（BUG-383/384/385/386/387/393 + Gate 7b 收敛）**：为 `MemoryHubPanel` 增加显式加载状态与失败阻断；统一 `reader-model`/`markdown-safe` `#` 定位符支持；在 `cordis.patch.yml` 启用 `tool-ask-user` `timed` 模式并更新 `product.md` 台账、`client/index.ts` 注入 `sessions`/`remote`、修复 `MatterCard` 空选/防重提交与兜底跳转；修复 `composer-controls` 串行回滚与 `modelDirectories` 订阅；移除 `CabinetHeroSeat` 对 `data-dsha-surface` 的竞争清理；通过提取公共辅助维持客户端 `<= 3,000` LOC。
- **Slice 5 · 随包引导、Headless 隔离导出、策展技能与诊断脚本（BUG-388/389/390/391）**：修正 `morning-brief/SKILL.md` 为 `HH:mm:ss`；打通 `bootstrap.mjs --workspace` / `ASSISTANT_WORKSPACE` 到 `cabinet-host`；导出与 `profile-patch-headless.yml` 同源的 `./headless.patch.yml` 并同步随包 `README.md` 与 `export-dist.mjs`；修复 `diagnose-core.mjs` 传入 `explicitSessionId` 时的全桶检索逻辑。
- **Slice 6 · 全量五级验证、CDP 实机旅程、发版/打包冒烟、缺陷归档与阶段收口 Note 体检**：执行 `pnpm check`、`pnpm probe:gates`、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys`、`pnpm walk:dirty`（视可用环境并如实报告），归档全部 28 张缺陷卡与本收口卡并完成 Note 全量体检。

## 验收标准

1. `BUG-367`–`BUG-394` 共 28 张卡全部经 `修复就绪` → `修复落地` → `已修` 归档至 `_backlog/_archive/fixed_bugs/`，每张卡具备明确 `## 修好定义`、`## 验收证据` 与互补回归测试。
2. `pnpm check`（`typecheck` + `build` + `test` + `verify` 全 17 项门禁，含 Gate 5 `vendor/dsh` 只读洁净、Gate 7b 客户端 `<= 3,000` LOC、Gate 8 override 台账对齐）全绿。
3. 触及打包/文档/客户端/技能面对应的补充门禁全绿或如实记录：`pnpm probe:gates`、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys` 与 `pnpm walk:dirty`。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · 核验信任、引用定位、算术防伪与文档提取 | `BUG-367/368/370/371/394` | `pnpm test:spec -- document-reader-limits verify-gates verify-reader cabinet-routes reader-and-markdown cabinet-ui-slots` (6 files, 75/75 passed) | 已完成 |
| Slice 2 · 安全围栏、Lite-IFC 血缘隔离与活记忆防投毒/防竞态 | `BUG-369/372/373/374/375/376/392` | `bug-158-proposals` (5/5) + `bug-167-consolidate-and-ledger` (4/4) + `brain-and-verify` (8/8) + `real-loop-replay-and-chaos` (7/7) + `ifc-taint-hardening` (8/8) + `cabinet-host-and-roster` (11/11) | 已完成 |
| Slice 3 · `RosterBridge` 专事状态机、派单回滚、切档轮转与原生日程同步 | `BUG-377/378/379/380/381/382` | `pnpm test:spec -- cabinet-routes` (17/17) + `pnpm test:spec -- cabinet-host-and-roster` (11/11) | 已完成 |
| Slice 4 · 浏览器客户端状态安全、内联作答、槽位与 `cordis.patch.yml` 组合 | `BUG-383/384/385/386/387/393` | `pnpm test:spec -- companion-and-provenance cabinet-composition action-board-and-native-ux reader-and-markdown cabinet-ui-slots slot-runtime-integration prompt-and-schema-snapshot` (all passed) + `pnpm verify:fast` (16/16, client 2996/3000 LOC) | 已完成 |
| Slice 5 · 随包引导、Headless 隔离导出、策展技能与诊断脚本 | `BUG-388/389/390/391` | `pnpm test:spec -- cabinet-service-contracts cabinet-composition` (11/11) + `pnpm test:checks` (11 files, 80/80) + `pnpm typecheck` + `pnpm probe:gates` (15/15) + `pnpm verify:fast` (16/16) | 已完成 |
| Slice 6 · 全量五级验证、CDP 实机、发版冒烟、卡片归档与 Note 体检 | 全量验收与归档 | `pnpm check`（55 pass / 1 skip live，381/381 测试 + 17/17 门禁，Gate 7b `2996/3000` LOC）+ `pnpm probe:gates`（15/15）+ `pnpm pack-parity`（43 files）+ `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`，4/4 metamorphic zero flake）+ `pnpm cdp:journeys`（5/5）+ `pnpm walk:dirty`（全绿）+ 28 张卡归档与 Note 体检 | 已完成 |

## 阶段收口 Agent Note 体检报告

- **现存总量盘点**（`git ls-files notes/`）：`implemented/` 共 15 篇（`architecture` 2 · `feature` 5 · `process` 5 · `testing` 3）、`rejected/` 共 5 篇（`architecture` 2 · `feature` 1 · `process` 1 · `testing` 1）、`archived/` 共 1 篇（`2026-11-29-v3-quick-chat-and-first-mile-ux.md`）、`proposed/` 0 篇。
- **体检动作结果**：新建 0 篇 · 删除 0 篇 · 冻结 0 篇（已有 `archived/` 保持冻结）· 保留 15 篇 `implemented/` + 5 篇 `rejected/`；全仓已记录架构/流程决策均与 V2 现态及 Gate 16 对齐，本轮 28 项系统性缺陷修复按 `note-intake-owner-first` 原则计 `去向：none`。

## 关闭条件

- [x] Slice 1–6 状态均为 `已完成`；
- [x] `BUG-367`–`BUG-394` 全部归档至 `_backlog/_archive/fixed_bugs/`；
- [x] `pnpm check` 及适用外层验证全部通过；
- [x] 完成 `审查：agent — …`、阶段收口 Note 体检并归档本卡至 `_backlog/_archive/settled_issues/`。
