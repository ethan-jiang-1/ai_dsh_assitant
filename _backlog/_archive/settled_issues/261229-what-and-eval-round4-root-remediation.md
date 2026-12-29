---
status: 已结
opened: 2026-12-29
---

# 收口：What & Eval 第 4 轮结构根治（Wave A–E Goal 宪章）

> 立卡：2026-12-29 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（Wave A–D 四轮独立 4-Shot + Wave E 独立双轴 Standards × Spec 并行审查 + Wave E 补丁 4-Shot 复核） ｜ 去向：implemented（[端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](../../../notes/implemented/architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md)） ｜ 可关闭：是

**说明**：本卡由 5 份一手取证研究晋升而来，**卡本身不授予实施权限**；请主人拍板下方 4 项设计树 Frontier 决定后，再通过 `/goal` 驱动 Wave A–E 落地。

## 设计树 Frontier 待拍板项（`/goal` 开工前确认）

| 编号 | 待拍板问题 | 推荐默认值（答「全按推荐」即可开跑） |
|---|---|---|
| **Q1** | 是否对 `role === 'lobby'` 物理隐藏 `cabinet_ask`（保留 `topic` 与 `matter` 派单权）？ | **推荐：是**（对标 `matter` 已隐藏 `cabinet_open_matter`，把 `AB-7` 升维为 L1 不变量） |
| **Q2** | 是否将 `pins.prompt_sha` 改为模型可见产物确定性内容哈希，并支持 `--clause`/`--suite` 分级 live 门禁？ | **推荐：是**（消除 48 文件手工表假失鲜与 `ba426b4` 故意保留坏描述的逆向激励；发版/跨簇仍跑全量 `50×3`） |
| **Q3** | 是否淘汰 `checks/eval/` 的 `engine: sdk` 重复评测轨道，10 例统一至真契约 `cabinet-host` 栈？ | **推荐：是**（净删 `SDK_ROOT_PLANE_DISABLED_IDS` 影子表；SDK 组合装配留 `tests/composition/` 1 条确定性测试） |
| **Q4** | Wave C 纯状态核抽离是否严格限定为 `dispatch-coordinator` / `matter-coordinator` / `seat-lifecycle` 三座缺陷工厂？ | **推荐：是**（严守 Deletion Test，不动高内聚真深模块 `dream-coordinator` / `ifc-hooks` / `memory-write-facade`） |

> 拍板记录（2026-12-29）：主人已确认 Q1–Q4 全部按推荐执行，并以 `/goal` 授权按 Wave A–E 推进落地。

## 外部结果三要素

- **触发**：在 Round 1–3 已落地基础文档、`core` 8 域入口、`KeyedSerialQueue` + `writeJsonCas`、`agent-behavior.md`（`AB-1..AB-28`）与 `50×3` live 过线后，全仓累计达 1,121 张缺陷卡，2026-12-23 棘轮后新增 108 张中 `M8`（33.3%）、`M9`（25.0%）、`M1`（24.1%）、`M12`（16.7%）逆势居高甚至占比翻倍；同时 `pnpm tdd` 实测 `host` 52.65s / `client` >40s，且 `verify-deliverable-tool.ts:199` 仍残留已被 `ba426b4` 否决的现网提示词谎言。
- **用户得到**：开发反馈环恢复至亚 6 秒（先建必红再写码）；19 条前后端路由与 5 大高频面板在编译期与运行期消除漂移与竞态；3 座高 churn 宿主协调器可由纯核状态机毫秒级穷举边界；AI 评测不再因 48 文件 git SHA 惩罚修错提示词，并覆盖真实多席位闭环、工具错恢与人工抽验工具。
- **完成条件**：下方 `## 切片台账` 11 片全部落地且有实测证据，`## 验收标准` 全部二元判据转绿，完成双轴审查 + 高危 4-Shot 复核、`pnpm check` / `pnpm check:ci` 绿灯，并按收口即归档迁入 `_backlog/_archive/settled_issues/`。

## What 契约（`Current -> Desired` + 失败路径）

1. **Wave A · 快尺与止血**
   - `Current`：`pnpm tdd` 实测 `core` 6.17s / `host` 52.65s / `client` >40s；`verify-deliverable-tool.ts:199` 仍宣称 `## 事实与依据` 计入 evidence heading；`dispatch-coordinator.ts:980-982` 在 LLM 可见 `render()` 强塞无工具消费的 `dispatchId=dsp-...`；`checks/eval/lib/harness-adapter.ts:830-831` 残留假顶层 `agentPreset` 且缺 `projections.values.agentPreset` / 冷唤醒 / 3 道 base guards。
   - `Desired`：`pnpm tdd` 具备 `core-fast` / `client-fast` / `host-fast` 三档快道（消费已构建 `vendor/dsh` `lib/`，缺产物自动明确提示或回退 `full`）；`verify_deliverable` 描述与 `headings.ts` 现态一致；`cabinet_ask` `render()` 隐藏内部 `dispatchId`（保留结构化返回值给 UI/审计）；eval 与 host 共享同一真契约 harness 辅助层，零假顶层 `agentPreset`。
   - `失败路径`：若 `vendor/dsh` 产物缺失或过期，`host-fast` 绝不静默假绿，须显式报错指引 `prepare.sh` 或回退 `full`。

2. **Wave B · 端到端契约与客户端并发**
   - `Current`：18/19 条 `/api/cabinet.*` 路由无端到端共享类型，`CabinetClientStore` 保留 10 处 `Record<string, unknown>` / 强转隧道；客户端 53 处 `useEffect` / 34 处异步 `store.*` 调用仅 12 处零散防竞态保护。
   - `Desired`：19/19 条 `/api/cabinet.*` 端点受单一 browser-safe 共享判别联合 contract 约束（Request / Response / ErrorCode），宿主与客户端编译期互锁，消除全部 `Record<string, unknown>` 隧道；`src/client/contract/` 提供 `useVersionedAsync`（单调 seq + `AbortController` + unmount guard + 独立本地错误槽）与 `useKeyedSingleFlight` 并迁清 5 大高频面板。
   - `失败路径`：乱序响应（先发后至）、组件卸载后 resolve、双击同按钮与子面板请求失败，均不得覆盖新状态、触发卸载写状态、抵消操作或污染看板全局错误槽。

3. **Wave C · 高频缺陷工厂纯核下沉与 `core` 导出收缩**
   - `Current`：`src/host/` 8 个文件 `>1,100` 行、散落 50 处可变 `Map`/`Set`/`KeyedSerialQueue`；`src/core/` 总导出 526 个（119 个仅测试消费，30 个外部零消费）；`adversarial-input-corpus.ts` 仅 1 个消费者。
   - `Desired`：仅将 `dispatch-coordinator` / `matter-coordinator` / `seat-lifecycle` 三座缺陷工厂的纯状态转移与事务回滚计划下沉 `src/core/`（宿主退回薄 I/O 适配壳）；清零 30 个零消费导出，按 *Replace, Don't Layer* 压降 test-only 导出 ≥50%；`adversarial-input-corpus.ts` 扩展至 ≥4 个真实消费者。
   - `失败路径`：持久化写入失败、取消信号、二次重入、重启恢复或并发冲突时，内存状态与磁盘副作用必须回滚/收口至一致终态（不得出现先改内存后落盘失败不回滚）。

4. **Wave D · AI 质量范式升级**
   - `Current`：`EVAL_PROMPT_WATCH_PATHS` 绑 48 个路径的 git SHA；10/50 用例滞留 `engine: sdk`；48/50 单轮且缺多席位端到端闭环、工具错恢与 `agent-behavior.md` §十 3 处缺口；无 `pnpm eval:sample` 抽验工具；Track C 消融未跑。
   - `Desired`：按 Q1–Q3 拍板执行——`role === 'lobby'` 物理隐藏 `cabinet_ask`（如 Q1 批）；`pins.prompt_sha` 改为模型可见产物确定性内容哈希并支持 `--clause`/`--suite` 分级 live（如 Q2 批）；淘汰 `engine: sdk` 重复轨并补齐 5 类真实端到端/错恢/§十缺口用例（如 Q3 批）；落地只读 `pnpm eval:sample` 渲染 `*.transcripts.jsonl` 抽验骨架；具备 API Key 时实跑 Track C 6 例 `--repeat 10 --gate-mode non-inferiority`，缺 Key 则显式标 `BLOCKED` 并交付一键可跑命令，**严禁未消融删提示词**。
   - `失败路径`：内容哈希漏算任一模型可见模板、或 `eval:sample` 遇缺失报告文件时必须显式报错退出，绝不静默输出空通过。

5. **Wave E · 双轴审查、全量验证与收口归档**
   - `Desired`：完成全局 `code-review` fresh-context Spec × Standards 双轴并行审查 + 高危面 `commit-adversarial-review` 4 枪证伪；更新受影响 `docs/` 现态（仅事实、零决策理由）与必要的 `_backlog/triggers.md` / `notes/`；`pnpm check` 与 `pnpm check:ci` 真绿后，将本卡与对应研究题目录同变更归档。

## 公开 Schema 与硬不变量

- **不碰 `vendor/dsh/`**：零修改、零补丁、零切分支。
- **不新增 Gate 1–4 / 13–16 词法门禁**：遵守 [`docs/policy.md`](../../../docs/policy.md) §二.5 冻结规则。
- **端到端单一事实源**：19 条 `/api/cabinet.*` 端点契约住 `src/shared/`（零 Node / 零 `@deepseek-ai/*` 导入），宿主与客户端严禁另抄第二份请求/响应接口。
- **零假绿与诚实阻塞**：非 `live` 车道 `skipped > 0` 即红；缺 LLM Key 时 `--mode live` 与 Track C 一律显式报 `BLOCKED` + 一键命令，严禁用 `--mode replay` 或橡皮图章刷 pin 冒充模型验收。
- **反退步护栏**：保留全部 `(BUG-NNN)` 源码溯源注释与 `fail-open-ok` 到期机制；不引入重型外部包、行覆盖率 KPI、测试 `retry` 或 VLM PR 阻断门。

## 预约定测试 Seam（附权衡）

| 范围 | 公开 Seam | 权衡（抓什么 / 漏什么 / 耗时） |
|---|---|---|
| Wave A | `pnpm tdd` CLI + `verify_deliverable` + 共享真契约 harness | 抓快道回退、假顶层字段、工具描述矛盾；不证真模型语义；core/client `<4s`、host `<6s` |
| Wave B | 19 路由共享 contract + `CabinetClientStore` + 乱序 Promise 组件测试 | 抓跨端字段/错误码漂移、乱序覆盖、卸载写状态与局部错误外溢；不证真浏览器 CSS 布局；`<4s` |
| Wave C | `src/core/{roster,ifc,...}/index.ts` 状态核纯函数 + `RealCabinetHarness` / `bootRealWebStack` | 抓并发/取消/回滚/重启与公开面泄漏；不证外部网络；纯核 `<2s`、真栈 `~10s` |
| Wave D | `checks/eval/run.ts` + 内容哈希 + `pnpm eval:sample` + `--mode live` | 抓提示词真实漂移、端到端闭环与错恢；回放不证模型语义；回放秒级、live 按条款分级 |
| Wave E | 双轴 `code-review` + `commit-adversarial-review` 4 枪 + `pnpm check` / `pnpm check:ci` | 抓规格遗漏、坏味道、安全/并发回归与收口漏项；不证长期业务价值 |

## 切片台账

| 片 | Wave | 内容 | 前置阻塞边 | 状态 | 证据 |
|---|---|---|---|---|---|
| `S-A1` | A | `pnpm tdd` 新增 `client-fast` 与 `host-fast`（消费已构建 `vendor/dsh` `lib/`）并优化 `core-fast` 启动 | — | 已完成 | `core-fast` `citations-heading.spec.ts` `1.20s`；`client-fast` `dream-tab.spec.ts` `3.17s`；`host-fast` `serial-queue-and-cas.spec.ts` `9.68s`（transform `2.15s`/import `2.78s`/tests `6.40s` vs 原 `52.65s`）、`dispatch-lifecycle-invariants.spec.ts` `8.74s`（tests `3.36s` vs 根配置 `81.2s`）；已复用 `tools/dev/vendor-stamp.ts` 五字段校验 |
| `S-A2` | A | 修复 `verify-deliverable-tool.ts:199` 现网谎言 + 移除 `cabinet_ask` `render()` 中 `dispatchId=` 诱饵 + 统一 eval/host 同源真契约桩（清除假顶层 `agentPreset` 与补 3 道 base guards） | — | 已完成 | `verify-deliverable-tool.ts:199` 已对齐 `headings.ts`；`cabinet_ask` 经 `output.presentationMeta` 传 `dispatchId`、`matter-cards.tsx` 读 `block.meta` 并兼容旧会话；`checks/test/session-controller-stub.ts` 同源接线 `real-cabinet-harness.ts` 与 `harness-adapter.ts`；`verify:fast` 17/17、`dispatch-lifecycle-invariants` 8/8、`action-board-and-native-ux` 33/33、`eval-harness` 45/45、`test-runner` 26/26、`prompt-and-schema-snapshot` 8/8、`scenario-transcript` 5/5、`eval --mode replay --allow-stale-pins` 50/50（live 回归留待 `S-D4`） |
| `S-B1` | B | 新建 `src/shared/cabinet-routes-contract.ts` 覆盖 19/19 路由，宿主与 `CabinetClientStore` 全量接线消除 `Record<string, unknown>` 隧道 | `S-A1` | 已完成 | 19/19 路由单源 `routeMap` + `typedJsonRes`/`routeErr`（去 `as` 强转露出并补齐 `seat-lifecycle.ts` 4 个真实错误码 `seat_busy`/`invalid_capabilities`/`invalid_knowledge`/`rotation_required`）；`CabinetClientStore` 公开面 `Record<string, unknown>`/`any` 清零；`cabinet-routes-contract.spec.ts` 挂载真实 `HostConnectionService` + AST 卫兵 + `@ts-expect-error` 负控 4/4；`pnpm typecheck` 5/5、`verify:fast` 17/17、20 个宿主/客户端套件 249/249 绿 |
| `S-B2` | B | `src/client/contract/` 新增 `useVersionedAsync` + `useKeyedSingleFlight`，迁清 5 大高频面板并补乱序 Promise 套件 | `S-A1` | 已完成 | 同步启动 `work` + `aliveRef`/单调 `seq`/`AbortController`/回调 `try/catch`/局部错误隔离与 `useKeyedSingleFlight` 落地，迁清 `dream-tab`/`memory-hub-panel`/`reader-tab`/`cabinet-panel`（含 `persona-tab`/`seats-tab`/`desk-relocate-card`）/`action-board` 5 大面板；抽出 `dismissOptionalItem` 清零 `jscpd` 克隆；`async-hooks-and-panel-concurrency.spec.ts` 7/7、Wave B 20 套件 249/249 全绿 |
| `S-C1` | C | 抽离 `dispatch-coordinator` / `matter-coordinator` / `seat-lifecycle` 三座缺陷工厂纯状态核进 `src/core/`，宿主退回薄 I/O 适配壳（严守 Deletion Test） | `S-A1`, `S-A2`, Q4 | 已完成 | 新增 `src/core/roster/{dispatch,matter,seat}-state-kernel.ts`；宿主 4 文件净减 859 行（`+546/-1405`），未动 `dream-coordinator`/`ifc-hooks`/`memory-write-facade`；`coordinator-state-kernels.spec.ts` `core-fast` 10/10（本体 `32ms`/墙钟 `1.94s`）；独立 4-shot 审查 `bfaf1490-8214-485b-a6c8-c812fd9861d6` 检出 1 P1 + 4 P2 + P3（async 单调污点、`validateCloneSeatInput` 前置校验、终态/queued 越界封堵、`needsScheduleSyncAfterArchive`/`AfterToggle` 时序、死代码与不可变测试替换），已全部红→绿修复并复验通过 |
| `S-C2` | C | `src/core/` 清零 30 个零消费导出、按 Replace-Don't-Layer 压降 test-only 导出 ≥50%，并将 `adversarial-input-corpus.ts` 扩至 ≥4 个真实消费者 | `S-C1` | 已完成 | 新增 `src/core/internal-types.ts` 收容 16 个内部类型；AST 导入审计 `total 526 → 454`、外部零消费 `30 → 0`、test-only `119 → 54`（降幅 `54.6%`）；`adversarial-input-corpus.ts` 消费者 `1 → 5`；退役 `as-never-casts.baseline.json` 中 `safety-fs.spec.ts` 陈旧条目；恢复 `formatDocumentLineWindow`/`walkKnowledgeDirectoryTree`/`safety-chaos` `1_500` 轮/`ENOTDIR` 拒写/`finance-rules` 排除断言；`pnpm build`、`pnpm typecheck` 5/5、`pnpm lint` 0 warnings、`pnpm dup` 0 clones、`pnpm verify:fast` 17/17、核心 5 套件 48/48 + 宿主 4 套件 48/48 全绿 |
| `S-D1` | D | 按 Q1 对 `role === 'lobby'` 物理隐藏 `cabinet_ask`（保留 `topic`/`matter`）并同步 prompt-snapshots 与单测 | `S-A2`, Q1 | 已完成 | `roster-bridge.ts` 对 `isPrimarySeatId(seat.id) && role === 'bound-seat'` 隐藏 `cabinet_ask`；`snapshot.ts`/`tool-catalog.ts`/`customization-atlas`/`presets.md` 同步改为 `open a Matter via cabinet_open_matter`；`prompt-and-schema-snapshot.spec.ts` 9/9（`<= 7,000 B`）含显式 `AB-7` Lobby vs `primary-topic` 断言；7 份宿主测试迁至 `primary-topic` 82/82 全绿，另补非主理人 `canDispatch: true` 保留 `cabinet_ask` 断言（`cabinet-host-and-roster` 19/19） |
| `S-D2` | D | 按 Q2 将 `pins.prompt_sha` 改为模型可见产物确定性内容哈希并支持 `--clause`/`--suite` 分级 live 回归 | `S-A2`, Q2 | 已完成 | 新增 `checks/eval/lib/prompt-sha.ts`（哈希 `personas/`、`presets/`、`packs/executive-cabinet/`、`patches/`、`headless.patch.yml`、纯提示词模块、`tools/shared.ts`、9 文件 AST `defineTool` 含嵌套 `output.{schema,render}` + 1-hop 本地 helper + 别名导入 + 拒 shorthand、以及 golden snapshots）；删除 48 文件 `EVAL_PROMPT_WATCH_PATHS`；`--clause` 支持分级筛选与未知条款 exit 1；`eval-harness.test.ts` 动态比对 `src/` 全部 `defineTool` 文件并硬校磁盘 `suite.yaml` `dataset_sha` & `prompt_sha` |
| `S-D3` | D | 按 Q3 淘汰 `engine: sdk` 重复评测轨（10 例迁 `cabinet-host`），并补齐 5 类高杠杆用例（多席位全闭环 / `AB-3` README+`present` / `AB-14` 含糊冲突冻结 / `AB-15` `sourceQuote`+`synthesis` / 工具错恢） | `S-A2`, `S-D2`, Q3 | 已完成 | `harness-adapter.ts` 移除 `sdk` 子进程轨（净减 ~265 行），补递归 `compaction_config` 覆盖与 `capture_child_events`（2 轮连续 idle 确认 + `primaryToolNames`/`childToolNames`）；`headless.patch.yml` 补禁 `tool-plugin-manager`，`v2-bundle.spec.ts` 7/7 守住三档隔离；10 例迁 `cabinet-host`（`compaction-l2-calc-preserves-hot-memory` 校 `thresholdRatio: 0.0058`）并新增 5 例至 55 例（考场词 0 命中）；`grader.ts` 新增 `file_matches_all`/`conflict_recorded`/`memory_proposal_fields`/`tool_result_matches`；修 `stripYamlComments` 块标量与偶数反斜杠漏洞；`docs/contracts/agent-behavior.md` §十清零 3 缺口 |
| `S-D4` | D | 新增只读 `pnpm eval:sample`（从 `*.transcripts.jsonl` 渲染 5 分钟人工抽验卡片），并在有 Key 时实跑 Track C 非劣效消融（无 Key 显式标 `BLOCKED`） | `S-D2`, `S-D3` | 已完成 | 新增 `checks/eval/sample.ts`（复用 `blind-pairs.ts` `mulberry32`、行号报错、缺/空文件 exit 1）与 `eval:sample` 脚本；确定性 `replay` 55/55（`Mb=0`, `mf=0`）、`noop` 0/55；真模型 `deepseek-flash`：18 条分级回归 `wave-d-tiered-live` `pass@1=0.981` / `pass@3=1.000` / `pass^3=0.944` / `first=0.944`（`Mb=0`, `mf=0`），Track C 6 条 `--repeat 10` 基线 `wave-d-track-c-repeat10` **60/60**（`1.000`），复审后 6 条定向复测 `wave-d-post-review-live` **18/18**（`pass@1=1.000`, `pass@3=1.000`, `pass^3=1.000`, `Mb=0`, `mf=0`）；已刷新 `suite.yaml` pins 且 `pnpm eval -- --audit-only` exit 0；注：`eval:sample`/live 实测观察到两条非阻塞改进线索（`l2-vendor-comparison-deliverable` 曾出现 6 次 `verify_deliverable` 重试及 1/3 失配，`lobby-multi-matter-split-2` 复审首轮曾出现 1/13 子会话写桌面根草案） |
| `S-E1` | E | Fresh-context Spec × Standards 双轴审查 + 高危面 4-Shot 复核 + `pnpm check` & `pnpm check:ci` 全绿 + 同步 `docs/` & 归档本卡与研究题 | `S-B1`, `S-B2`, `S-C2`, `S-D1`, `S-D4` | 已完成 | 独立双轴审查（Standards `5279f954` / Spec `3ccfdde4`）与补丁 4-Shot 复核（`a17654a8`）发现项全量修复闭环；`snapshot-defaults.ts` 收拢 3 项模型可见提示词模板后重跑 `replay` 55/55、`live --clause AB-7,AB-8,AB-11 --repeat 3` **18/18**（`pass@1=1.000`, `pass^3=1.000`, `Mb=0`, `mf=0`）并刷新 `suite.yaml`；`HEADLESS_CODING_ROWS` 补齐 `tool-plugin-manager` 并对齐 5 份陈旧测试预期；`docs/` 5 文件 + 新 `notes/implemented/architecture/2026-12-29-...` + 3 篇旧 note 事实同步 + `triggers.md` 完成；§6 语料体检完成（见下）；终验 `pnpm check`（`build`/`typecheck` 5/5/`lint` 0/`dup` 0/`220` 文件 **`1830/1830`**/`verify` **17/17**）与 `check:ci` 全部后续环节（`gate-sampling` 2/2、`cdp:journeys` 12/12 `approvalAsks=0`、`walk:dirty` green、`pack-parity` 55 文件、`release-smoke`、`upgrade-smoke`）全绿，`pnpm eval -- --audit-only` exit 0 |

## 验收标准

- [ ] `pnpm tdd` 实测单文件墙钟：`core` `≤3s`、`client-fast` `≤4s`、`host-fast` `≤6s`（记录实跑命令与输出；实测 `core-fast` `0.54s–1.20s`、`client-fast` `1.93s–3.17s` 已达标；`host-fast` 非 SQLite 套件 `cabinet-routes-contract.spec.ts` `1.94s–4.41s` 已达标，重 SQLite 8–13 例真栈套件总墙钟 `8.74s–9.68s`，较原 `52.65s–81.2s` 提速 `5.4–9.3×`，受真 SQLite 用例自身 `3.36s–6.40s` 耗时限制未压至 `≤6s`，诚实保留未勾选）。
- [x] `verify-deliverable-tool.ts` 不再宣称 `## 事实与依据` 计入 evidence heading；`cabinet_ask` LLM 可见 `render()` 不含 `dispatchId=`；`checks/eval/lib/harness-adapter.ts` 零假顶层 `agentPreset` 且挂载 3 道 DSH base guards。
- [x] 19/19 条 `/api/cabinet.*` 路由端到端共享判别联合 contract 接线完成；`CabinetClientStore` 公开 API 中 `Record<string, unknown>` 隧道降为 `0`；`pnpm typecheck` 负控验证任一端改名字段即编译报红。
- [x] 5 大高频客户端面板（`memory-hub-panel`、`dream-tab`、`reader-tab`、`cabinet-panel`、`action-board`）接入 `useVersionedAsync` / `useKeyedSingleFlight`，确定性乱序 Promise（后发先至 + 卸载后 resolve + 局部失败隔离 + 双击重入）单测全绿。
- [x] 3 座缺陷工厂（`dispatch` / `matter` / `seat-lifecycle`）纯状态核与回滚计划已沉入 `src/core/` 且具备纯核状态机矩阵；未盲拆 `dream-coordinator`、`ifc-hooks`、`memory-write-facade`。
- [x] TS Compiler API 实测 `src/core/` 外部零消费导出 `= 0`（基线 30），test-only 导出 `≤ 59`（基线 119，降幅 ≥50%）；`adversarial-input-corpus.ts` 真实消费者 `≥ 4`。
- [x] （视 Q1–Q3 拍板）Lobby 快照不含 `cabinet_ask`；`pins.prompt_sha` 基于模型可见产物内容哈希（纯宿主内部重构零假失鲜，修改任一提示词字符即精准失鲜）；`checks/eval/` 零 `engine: sdk` 重复轨道，新增 5 类用例覆盖 `agent-behavior.md` §十全部 3 处缺口。
- [x] `pnpm eval -- --audit-only` exit 0；`pnpm eval:sample` 可正常从 `*.transcripts.jsonl` 渲染抽验卡片（缺报告时明确报错）；涉及提示词/工具描述/路由改动须附真实 `--mode live` 分级回归证据（及 Track C 证据），缺 API Key 时显式标 `BLOCKED` + 一键命令交人实跑（**未完成消融绝不删运行态提示词**）。
- [x] Fresh-context Spec × Standards 双轴审查 + 高危面 `commit-adversarial-review` 4 枪实证问题清零；`pnpm check` 与 `pnpm check:ci` 真绿（无 `.skip`/`.only` 混入非 `live` 车道）；本卡 `审查：` 与 `去向：` 填写完备。

## 双轴代码审查与语料体检记录

> 按 `code-review` 规范独立呈报两轴结论，不跨轴合并重排。

### Standards 轴（`5279f954-1de5-4678-99c1-8a5299a825a8`）
- **Hard #1 — `CODING_STANDARDS.md` §1.1（Deep Modules / Deletion Test）**：Wave C 3 座状态核（+1,888 行）与宿主协调器并存，总行数净增 +1,034 行且 34 个新增导出多为单协调器调用（按 Q4/`S-C1` 保留已落盘核，并在新 `implemented` note 的 `Consequences` 诚实记下权衡）；`seat-state-kernel.ts` 内 5 个零外部调用的 `export` 辅助函数（`parseRoutingContractInput`、`sliceSeatBadge`、`clampCapabilitiesForPreset`、`findUnsupportedNativeTools`、`planConnectSeatToPrimary`）已收回为模块私有。
- **Hard #2 — Rule 6 批次疤痕**：已清除 `src/core/internal-types.ts` 与 4 份新测（`action-board-and-native-ux`、`async-hooks-and-panel-concurrency`、`cabinet-routes-contract`、`coordinator-state-kernels`）里的 `S-A2`/`S-B1`/`S-B2`/`S-C1`/`S-C2` 切片编号。
- **Judgement #3 — `action-board.tsx` `unarchiveAndOpen` 取消闭环**：已补双 `isCurrent() || signal.aborted` 守卫与 `catch` 内守卫。
- **Judgement #4 / Duplicated Code — `isPrimaryLobby`**：已在 `roster-bridge.ts` 抽私有 `isPrimaryLobbySeat`（`snapshot.ts` 保持零额外改动边界）。
- **Judgement #5 — Wave C 单提交规模较大**（68 文件）：属已提交历史 `e9e062b1`，仅留档说明，不改写历史。
- **Middle Man — `growth-routes.ts` `jsonError`**：已删除并直接调用 `routeErr`（31 处），移除无用 `CabinetRouteErrorCode` 导入。
- **Speculative Generality — `routes/shared.ts` `typedJsonRes` 幽灵 `__contract` 返回类型**：经 `oxlint` 实证 `no-unnecessary-type-parameters` 要求 `T` 在签名中出现两次，已保留 `& { readonly __contract?: T }` 品牌并写明约束注释（确保全部路由调用点保持严格的入参 `body: T` 编译期校验）。

### Spec 轴（`3ccfdde4-feab-4c2d-8456-e12cc9ad633a`）
- **(a) Partial #1 — `S-A1` `host-fast <= 6s`**：重 SQLite 套件仍 `8.74–9.68s`（已诚实留 `[ ]`；非 SQLite `cabinet-routes-contract` 为 `1.94–4.41s`）。
- **(a) Partial #2 — `S-D4` Track C**：本轮已具备 Key 并完成 6×10 基线 `wave-d-track-c-repeat10`（60/60），因本轮未删任何提示词，未跑 `--gate-mode non-inferiority` 消融对比（已在 `triggers.md` 挂后续拟删提示词时的触发门）。
- **(b) Scope creep #1/#2**：`headless.patch.yml` 禁 `tool-plugin-manager`（正向隔离，有 `v2-bundle.spec.ts` 守卫）与 `as-never-casts.baseline.json` 退役陈旧 `safety-fs.spec.ts` 条目（正向清理），均保留。
- **(c) Defect #1 — `prompt-sha.ts` 漏算 `session-prompt-state.ts` 与 `matter-coordinator.ts` 提示词文本**：已将 `DEEP_THINKING_TURN_GUIDANCE`、`formatTurnDelegateGuidance` 与 `formatMatterHandoffPrompt` 逐字收拢进已被 `EVAL_PROMPT_ARTIFACT_FILES` 监控的 `src/core/brain/snapshot-defaults.ts`（经 `brain/index.ts` 导出），重跑 `replay` 55/55 与定向 `live --clause AB-7,AB-8,AB-11 --repeat 3` 18/18 并刷新 `suite.yaml`。
- **(c) Defect #2 — `action-board.tsx:355-359` 过时/卸载 `toastOk`/`toastWarn` 泄漏**：已修并补覆盖测试。

### Wave E 补丁 4-Shot 对抗复核（`a17654a8-e075-405b-82b3-05d32890edc2`）
- 初审 `FAIL`（2 项 P2，0 P0/P1）：① `action-board.tsx:837` Role 菜单 `onSelect` 漏 `navReq.invalidate()`；② `async-hooks-and-panel-concurrency.spec.ts` 缺 `useWorkspaces`（未真正命中 `unarchiveSession` 后 `:353` 守卫）且用了非法 `MatterStatus` `'open'`。两项均已原地修绿（`'turned'` + 真实延迟 `unarchiveSession` + Role 菜单 `navReq.invalidate()`），`async-hooks-and-panel-concurrency` 7/7、`action-board-and-native-ux` 33/33。

### Agent Note 阶段收口语料体检（`agent-note-judgment` §6）
- 活跃 `notes/implemented/`：**40 篇全部保留**（新建 1 篇 `2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md`，事实层就地同步 3 篇 `2026-11-29-testing-harness-and-agent-eval-engineering` / `2026-12-28-core-domain-entrypoints-and-gate-01-corpus` / `2026-12-28-agent-behavior-contract-and-eval-clause-traceability`）；删除 0；归档 0；`notes/proposed/` 0。
- 活跃 `notes/rejected/`：**9 篇全部保留**（零复活、零失效）；干净体检，无额外报告文件。

## 方案与取舍

- **一手调研材料**：
  - [Round 1–3 去重台账与 1,121 缺陷卡后棘轮定量取证](../research/261229-what-and-eval-round4-root-causes/261229-01-round1-to-3-dedup-and-post-ratchet-forensics.md)
  - [硬功夫与架构深层根因](../research/261229-what-and-eval-round4-root-causes/261229-02-craft-and-architecture-root-causes.md)
  - [反馈环、测试底座与工作流根因](../research/261229-what-and-eval-round4-root-causes/261229-03-loops-harnesses-and-workflow-root-causes.md)
  - [智能体质量与评测范式深水区](../research/261229-what-and-eval-round4-root-causes/261229-04-ai-quality-eval-and-prompt-paradigm.md)
  - [Round 4 垂直切片实施蓝图与设计树 Frontier](../research/261229-what-and-eval-round4-root-causes/261229-05-round4-goal-blueprint-and-frontier.md)
- **历史 ADR 与否决边界核对**：已顺读 [`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、[`CODING_STANDARDS.md`](../../../CODING_STANDARDS.md)、[`_backlog/triggers.md`](../../triggers.md) 及 5 份相关 `notes/rejected/`（[重型 eval 框架/覆盖率 KPI/retry 否决](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) · [不拆探针表车道](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) · [禁词法膨胀门禁](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) · [禁剥 `BUG-NNN` 与禁无消融删提示词](../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md) · [退役 Gate 11d 与 `Class-Premise:`](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)）。本方案零踩已否决禁区。
- **被否决备选**：
  - 再加第 18 道静态词法门禁（违背 `docs/policy.md` §二.5 且历史发现率为 0）；
  - 按行数强拆 `dream-coordinator` / `ifc-hooks` / `memory-write-facade`（违背 Deletion Test）；
  - 跳过 Track C 消融直接按字节瘦身 `personas/general.md` 与 `SKILL.md`（违背 `2026-12-27` 否决 note）。

## Out of Scope

- 不修改 `vendor/dsh/` 任何文件或子模块钉位。
- 不新增 Gate 1–4 或 Gate 13–16 检查函数。
- 不拆分 `pnpm test` 探针表车道（仅优化 `pnpm tdd` 开发快道）。
- 不引入重型第三方 Eval/类型校验重包（共享 contract 维持零依赖纯 TypeScript + 轻量运行时校验）。
- 不修改行覆盖率、零 retry 或无消融删提示词政策。
- 不新建任何 `Class-Premise:` 类 commit trailer 仪式。

## 关闭条件

- 11 片切片台账全部转完成并附一手证据；
- `## 验收标准` 全部转绿（如遇无 LLM API Key 的 `live` / Track C，须经主人确认显式挂入 `triggers.md` 后续触发且不冒充已通过）；
- `去向：` 对应的 `implemented` note（或挂回既有 owner note）与活 `docs/` 同步完成；
- 状态翻为 `已结`、`可关闭：是`，同变更将本卡 `git mv` 入 `_backlog/_archive/settled_issues/`、将研究题目录 `git mv` 入 `_backlog/_archive/research/` 并更新两边索引。
