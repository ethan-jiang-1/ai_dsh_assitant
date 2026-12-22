---
status: 已完成
opened: 2026-12-23
---

# 收口：Round-6 73 项 P0/P1 缺陷（BUG-883–BUG-955）系统性修复

> 立卡：2026-12-23 ｜ 状态：已完成 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 说明：S1–S9 全部完成，73/73 张 P0/P1 缺陷卡（8 P0 + 65 P1）已逐片完成 4-shot 独立对抗复核与红绿回归并归档至 `_backlog/_archive/fixed_bugs/`。

## 外部结果三要素

- **触发**：Round-6 对抗审计（消化 `RE-31` 动态验证五重武器与 `RE-51` Tests-as-Data/双投影/三域保护/元验证）已开出 **73 张**活跃缺陷卡（[`BUG-883`](../bugs/BUG-883-growth-skill-yaml-frontmatter-injection.md)–[`BUG-955`](../bugs/BUG-955-gate4-tier-forbidden-plugin-slugs-incomplete.md)：**8 P0 + 65 P1**），当前全部停在 `排查中`。
- **用户得到**：不是 73 处零散 `if` 补丁，而是围绕 8 大系统性根因完成 SSOT 收敛、fail-closed 加固、跨层契约对齐与永久域内不变量测试覆盖；全部高危面提交前经独立 fresh-context 4 枪对抗复核。
- **完成条件**：73/73 张卡完成 `## 修好定义` 四轴与先红后绿回归、`git mv` 归档至 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)（`status: 已修`）；`pnpm check` 全绿；涉及 `src/client/` 的片同步跑过 `pnpm check:ui`（`cdp:journeys` + `walk:dirty`）；`vendor/dsh` 零改动；`pnpm export-dist` 刷新安装手册。

**当前情况：** `_backlog/bugs/` 活跃 73 张（8 P0 + 65 P1），`Next BUG ID = 956`；`verify:fast` 基线 17/17 通过；尚无任何产品源码修复。

**未决问题：** 无架构阻件；待用户确认本计划并启动 `/goal` 授权实施（尤其 8 张 P0 及触及 `docs/` 合同/门禁的切片）。

**下一步：** 用户确认后通过 `/goal` 启动 S1 → S9 顺序推进；每片独立小提交 anchors，先 `## 修好定义` 四轴 + 翻 `修复就绪` → 红测 → 修 → 绿 → fresh-context 对抗复核 → 提交并归档本片缺陷卡。

## 八大系统性根因（二犯必重构，拒叠 `if` 补丁）

1. **影子正则与手写拼接（S1）**：`growth/proposals.ts` 维护旧版 `EXTERNAL_URL_RE`/`INVISIBLE_BIDI_RE` 且手拼 YAML frontmatter；`wrapUntrustedExternalContent` 未中和闭合标签；`kb_search` 元数据漏框；`host-fs-gateway.ts` 大小写敏感拦截 `index.yaml`；`resolveContainedPath` 未复用 `SafeBoundaryFs`。**根治**：共用 `yaml` `stringify`、共用 `stripInvisibleControls`（`\p{Cf}`）+ `UNTRUSTED_URL_RE`、迁移 `SafeBoundaryFs`、统一转义闭合标签与保留名折小。
2. **知识挂载单席局部视角与边界表缺口（S2）**：`resolveSeatKnowledgeCollections` 只看单席且忽略 `pack.yaml`/兄弟/他席声明；`isForbiddenAuthorizedDir` 漏 `insideOrEqual(advisors)` 与 `audit/`；`ingest-target.ts` 把损坏当缺失。**根治**：全名册单调上限 + 全局 `excludedRoots` + `kb_search` 按真实路径复核污点 + 统一三态索引读取。
3. **Lite-IFC 护栏漏面、撤权不彻底与并发窗口（S3）**：`matter.specialistChildren` 未随档位/权限变更失效；`producesUntrusted: false` 可被覆写；非键名相对路径与 `ws://`/`wss://`/`ftp://` 绕过；`TaintTracker` 200 条淘汰与损坏 fail-open；DNS 失败 fail-open；`grep/glob` 漏 `untrusted` 反向包含；`TurnWriteBudget` 缺在途预留；`headless-guard` 接受禁用行；`apply_patch` 未 trim。**根治**：单一路径/污点传播 helper、能力签名绑定、fail-closed 预留与持久化策略。
4. **验证器 ParseGap 与解析器 DoS/截断（S4）**：`citation` 候选检查与读取分叉；`verification-trust.ts` 量纲/括号/日期邻格漏洞；OOXML O(N²) 正则与 PDF `0x78` 毒死预算；`index-engine` 无界读与 `SQLITE_BUSY` 删库；`citationsFromRecord`/`memo-gate` 早停漏检；收据按目录而非 `(dir, fileName)` 绑定。**根治**：检查与读取共享候选全集、单遍 O(N) 解析、RFC 1950 校验与 `busy_timeout`、精确收据键。
5. **Core 账本损坏 fail-open 与无损/巩固破坏（S5）**：`routines`/`matters`/`telemetry`/`dream` 损坏静默回空或丢条；`export/import` 漏声明式 `confidential`、零软链检查与非 `ok` 覆写；`rebuildDreamStateFromDisk` 用 `degraded` 推水位线；无损清理跨章节去重且 Undo 错放；巩固误删非 bullet 正文；`SafeBoundaryFs` 抛 `ENOTDIR`/`EACCES`。**根治**：全 `core` 读盘统一三态 `ReadResult` fail-closed（绝不把非 `ok` 当 `[]`），结构化保持章节/缩进锚点。
6. **Host 入口一致性、互斥锁与并发状态机（S6）**：`pin-memory` 漏 `confidentialContext`、`resolveProposal` 放行机密入 `shared`、`ingest-inbox` 缺围栏与互斥锁、`onHumanMessage` 漏刷熔断回调、多宿主入口非 `ok` 仍覆盖活账本、noop `applied` 撤回误删既有记忆、`deleteRoutine` 与 sync 竞态、`legacy async` 抛错卡死、`DreamCoordinator` 100/200 截断、`answerMatterPendingItems` 缺 `await` 后复检。**根治**：抽取共享 `inbox` 安全定位锁、写前统一 `ReadResult.kind === 'ok'` 守卫、串行锁与状态机闭环。
7. **Client UI 跨表面风险闸门不一致与双投影假绿（S7）**：3 个入口对 `untrusted`/`confidential` 确认强度不一（甚至后端零校验）；`draftShas = ""` / `savedSha` 失效 409、`openRawEditor` 丢草稿；`conflictQueued` 假成功、吞错、`reader-tab` 失败留旧绿标、宽屏藏警示、`batchRunId` 错指。**根治**：统一 `NRiskConfirm` + 服务端确认标志、严格基线 SHA 语义、共享 `toastForProposalOutcome` 与 `useBusyLock` 错误边界。
8. **工具链/安装器与门禁双事实源漂移（S8）**：`handoff-scan` 512 KB 静默跳过发布 JS；`e2e-world` 软链绕过 + 凭据写跟随软链；`bootstrap` 穿越与 Windows `shell: true` 注入；`sweep` `lsof` fail-open；Gate 8 / Gate 4 / `env.sh` / `bootstrap` 与真实清单及 `engines.node` 脱节。**根治**：从 `HEADLESS_CODING_ROWS`、`engines.node` 与禁挂总表单一派生，所有安全扫描与清理脚本 fail-closed。

## 切片台账

| 片 | 状态 | 缺陷（共 73 张） | 主要改动面 | 证据目标 |
|---|---|---|---|---|
| S1 成长与知识入库 P0 封口 | 已完成 | `BUG-883, 884, 885, 886, 890, 891`（5 P0 + 1 P1） | `core/growth/proposals.ts`、`core/brain/proposals.ts`、`core/ifc/taint.ts`、`host/host-fs-gateway.ts`、`host/growth-coordinator.ts`、`host/routes/growth-routes.ts`、`host/verify-tool.ts` | 6 卡已归档；修前 6/6 红 → 复核抓 6 项修齐 → 77/77 + typecheck 5/5 绿 |
| S2 知识库跨席与单调隔离 P0 | 已完成 | `BUG-887, 888, 895, 920`（2 P0 + 2 P1） | `core/knowledge/{catalog,ingest-target}.ts`、`core/ifc/paths.ts`、`core/roster/pack.ts`、`host/service.ts`、`host/verify-tool.ts` | 4 卡已归档；修前 4/4 红 → 复核抓 3 项修齐 → 112/112 + typecheck 5/5 绿 |
| S3 Lite-IFC / 撤权 / 污点 / 预算 / Headless | 已完成 | `BUG-889, 892, 893, 894, 896, 897, 898, 899, 900, 901, 902`（1 P0 + 10 P1） | `core/ifc/{guard,tool-policy,paths,taint,budget}.ts`、`host/{ifc-hooks,dispatch-coordinator,headless-guard,verify-tool,service,roster-bridge}.ts` | 11 卡已归档；4 枪复核抓 F1–F10 全修齐 → 89/89 + typecheck 5/5 + lint + verify 绿 |
| S4 Verify 信任链与解析器加固 | 已完成 | `BUG-909, 914, 915, 916, 917, 918, 919, 921, 922, 923`（10 P1） | `core/verify/{citations,verification-trust,document-reader,memo-gate,freshness}.ts`、`core/knowledge/index-engine.ts`、`host/{verify-tool,host-fs-gateway}.ts`、`host/routes/deliverable-routes.ts` | 10 卡已归档；4 枪复核抓 #1–#9 全修齐 → 8 组套件 + lint + typecheck 5/5 + verify 绿 |
| S5 Core 账本 fail-closed、可移植性与安全 FS | 已完成 | `BUG-924, 925, 926, 927, 928, 929, 930, 931, 932, 933, 934`（11 P1） | `core/safety/fs.ts`、`core/roster/{portability,routines,matters}.ts`、`core/growth/telemetry.ts`、`core/dream/{schema,clean-and-patch,plan}.ts`、`core/brain/consolidate.ts` | 11 卡已归档；4 枪复核抓 #1–#10（#1–#9 当场修齐、#10 入 S6）→ 8 组核心套件 + lint + typecheck 5/5 + verify 绿 |
| S6 Host 路由、协调器与并发状态机 | 已完成 | `BUG-903, 904, 905, 906, 907, 908, 910, 911, 912, 913`（10 P1） | `host/routes/{brain,growth,workflow}-routes.ts`、`host/{brain-hooks,growth-coordinator,dispatch-coordinator,dream-coordinator,routine-coordinator,matter-coordinator,memory-write-facade,service}.ts` | 10 卡已归档；4 枪复核抓 #1–#10 全修齐 → 4 组宿主套件 + lint + typecheck 5/5 + verify 绿 |
| S7 Client UI 风险闸门、乐观并发与双投影 | 已完成 | `BUG-935, 936, 937, 938, 939, 940, 941, 942, 943, 944, 945, 946`（12 P1） | `client/panels/{dream-tab,memory-hub-panel,memory-hub-helpers,cabinet-panel}.tsx`、`client/conversation/{ambient-dock,growth-slots}.tsx`、`client/reader/{reader-tab,source-linked-reader}.tsx`、`client/contract/i18n.ts`、`host/growth-coordinator.ts`、`host/routes/{brain,growth}-routes.ts`、`probes/cdp/webui-frozen-journeys.ts` | 12 卡已归档；4 枪复核抓 P1-1..P1-3 & P2-1..P2-7 全修齐 → `ui-risk-and-concurrency-invariants` 5/5 + `typecheck` 5/5 + `lint` + `cdp:journeys` 12/12 + `verify:fast` 16/17 绿（仅 Gate 11 延后 S9） |
| S8 工具链、安装器与门禁 SSOT 收口 | 已完成 | `BUG-947, 948, 949, 950, 951, 952, 953, 954, 955`（9 P1） | `checks/release/handoff-scan.ts`、`checks/gates/composition.ts`、`core/ifc/tool-catalog.ts`、`host/headless-guard.ts`、`tools/dev/{e2e-world,env.sh,lib/dev-credentials.ts}`、`tools/maintenance/sweep.ts`、`packages/dsh-smart-assistant/bootstrap.mjs`、`package.json` | 9 卡已归档；4 枪复核抓 P1-1..P1-6 & P2-7..P2-10 全修齐 → 7 组 `tests/checks/` 94/94 + `typecheck` 5/5 + `lint` + `verify:fast` 16/17 绿（仅 Gate 11 交 S9） |
| S9 全量收口与发布面验证 | 已完成 | 73/73 归档与总验证 | `_backlog/`、`_dist/` 安装手册 | `export-dist` 全绿（含 16MB `handoff-scan`）+ `vendor/dsh` 零改动 + `pnpm check` 17/17 绿 |

## 已知与未决

- **测试策略**：遵循 [`docs/testing.md`](../../docs/testing.md) §五「提交时构造防呆」——优先补进常驻域内不变量测试套件（不再按轮堆叠零散补丁测试文件）；每张修复测试先见红再见绿。
- **高危复核**：8 张 P0 与全部涉及 IFC/知识隔离/门禁/跨表面共享状态的切片提交前，按 [`commit-adversarial-review`](../../.agents/skills/commit-adversarial-review/SKILL.md) 另起无作者上下文只读 subagent 执行 4 枪对抗复核。
- **红线约束**：`vendor/dsh/` 只读（Gate 5）；`ui-sidebar` 永不禁用；三档物理隔离不放松；不写 `runtime/harness-home`（E2E 仅用 `runtime/e2e/`）；**每片小提交、仅 `git add` 本片改动路径**。
- **跨片顺序约束**：S5（Core `ReadResult` 合同）须在 S6（Host 写入守卫）之前完成；S6（服务端确认标志）先于或协同 S7（Client `NRiskConfirm`）收口；S1–S3（全部 8 张 P0）优先落地止血。

## 验收标准

1. **73/73 闭环归档**：`BUG-883`–`BUG-955` 全部补齐 `## 修好定义` 四轴（值域 / 表示 / 时序 / 相反证据，每轴指明 `it()` id 或不适用理由）、记录先红后绿证据、`审查：` 与 `去向：`，`git mv` 至 `_backlog/_archive/fixed_bugs/` 且 frontmatter `status: 已修`；`_backlog/bugs/` 活跃清单归零且 `Next BUG ID = 956`。
2. **全量绿灯**：`pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；触及 Client UI 与渲染器后 `pnpm check:ui`（`cdp:journeys` + `walk:dirty`）全绿。
3. **发布与边界洁净**：`pnpm export-dist` 刷新安装手册（`handoff-scan` 覆盖全部真实体积的发布 JS 产物）；`vendor/dsh` 零改动；无新增 `.skip`/`.only` 或宽抑制注释。
4. **对抗复核留痕**：每个代码片均有 fresh-context 只读 subagent 4 枪复核 PASS 记录（阻断项当场清零）。

## 关闭条件

全部 9 片完成且上述 4 条验收标准全部满足后，更新本卡 `可关闭：是` 并 `git mv` 归档至 [`../_archive/settled_issues/`](../_archive/settled_issues/README.md)。
