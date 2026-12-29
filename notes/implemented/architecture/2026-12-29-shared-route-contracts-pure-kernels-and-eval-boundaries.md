# Agent Note: 端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界

Status: implemented

## Problem

在基础合同、`src/core/` 8 域入口、`KeyedSerialQueue` + `writeJsonCas` 与行为契约 `docs/contracts/agent-behavior.md` 落地之后，仓库仍存在四组跨层结构摩擦与逆向激励：

1. **端到端契约与客户端并发缺失**：19 条 `/api/cabinet.*` HTTP 端点中 18 条缺少共享判别联合类型，`CabinetClientStore` 公开面保留 `Record<string, unknown>` 隧道；客户端多处异步面板缺少统一的版本化取消与单飞防重原语，易出现乱序覆盖、卸载写状态与局部错误外溢。
2. **宿主高频协调器与测试环偏慢**：`dispatch-coordinator`、`matter-coordinator`、`seat-lifecycle` 三座高频缺陷工厂将状态转移/回滚逻辑与 DSH I/O 混写；`src/core/` 导出面达 526 个（30 个外部零消费、119 个仅测试消费）；`pnpm tdd` 缺 `client-fast` 与 `host-fast` 快道，`host` 单文件反馈高达数十秒。
3. **主理人客厅工具面与 LLM 文本耦合内部 ID**：`role === 'bound-seat'` 的主理人客厅仍暴露 `cabinet_ask`，把 `AB-7`「客厅不直接派单」仅寄托在提示词约束上；`cabinet_ask` 的 `render()` 把仅给 UI/审计用的 `dispatchId=` 直接塞进 LLM 可见文本。
4. **评测尺子假失鲜与重复轨道**：`pins.prompt_sha` 绑定 48 个路径的 git 提交 SHA，导致纯宿主重构也触发失鲜并诱发「保留坏提示词以免重跑」的逆向激励；10 条用例滞留于维护影子表的 `engine: sdk` 重复轨；缺乏只读 `*.transcripts.jsonl` 人工抽验工具；`checks/eval/lib/harness-adapter.ts` 残留与上游契约不符的假顶层 `agentPreset`。

## Decision

本仓确立以下现行架构与评测边界（不新增 Gate 1–4 或 Gate 13–16 词法门禁，不触碰 `vendor/dsh/`）：

1. **零依赖共享路由契约与客户端并发原语**：
   - 19/19 条 `/api/cabinet.*` 路由统一由 browser-safe 的 `packages/dsh-smart-assistant/src/shared/cabinet-routes-contract.ts` 定义判别联合请求/响应/错误码，宿主 `cabinet-routes.ts` 以 `routeMap` exhaustive 对账、`CabinetClientStore` 公开面清零 `Record<string, unknown>` / `any` 隧道。
   - `packages/dsh-smart-assistant/src/client/contract/hooks.ts` 提供 `useVersionedAsync`（同步启动、单调 `seq`、`AbortController`、unmount guard 与局部错误槽）和 `useKeyedSingleFlight`，迁清 `dream-tab`、`memory-hub-panel`、`reader-tab`、`cabinet-panel` 与 `action-board` 五大高频面板。
2. **三座缺陷工厂纯状态核与 `core` 导出收缩**：
   - 按 Deletion Test 严格限定范围：仅将 `dispatch-coordinator`、`matter-coordinator`、`seat-lifecycle` 的纯状态转移与事务回滚计划抽至 `packages/dsh-smart-assistant/src/core/roster/dispatch-state-kernel.ts`、`matter-state-kernel.ts` 与 `seat-state-kernel.ts`，保持高内聚深模块 `dream-coordinator`、`ifc-hooks`、`memory-write-facade` 原状不动。
   - 新增 `packages/dsh-smart-assistant/src/core/internal-types.ts` 收容 16 个核心内部类型，使 `src/core/` 外部零消费导出从 30 降至 0，test-only 导出从 119 压降至 54（降幅 54.6%），总导出从 526 收缩至 454（含后续收拢至 `src/core/brain/snapshot-defaults.ts` 并经 `brain/index.ts` 导出的 3 项运行态提示词模板后为 457）；`adversarial-input-corpus.ts` 扩展至 5 个真实消费者。
3. **开发快道与真契约测试桩同源**：
   - `pnpm tdd`（`checks/test/tdd.ts`）提供 `core-fast`、`client-fast`、`host-fast` 三档轻量配置，复用 `tools/dev/vendor-stamp.ts` 校验已构建 `vendor/dsh` `lib/` 产物（缺失或过期显式报错或支持 `--from-source` 回退），不拆分 `pnpm test` 默认车道。
   - `checks/test/session-controller-stub.ts` 同源供给 `real-cabinet-harness.ts` 与 `checks/eval/lib/harness-adapter.ts`，清除假顶层 `agentPreset`。
4. **主理人客厅物理隐藏 `cabinet_ask` 与 `presentationMeta` 分离（Q1）**：
   - `packages/dsh-smart-assistant/src/host/roster-bridge.ts` 对 `isPrimarySeatId(seat.id) && role === 'bound-seat'` 物理隐藏 `cabinet_ask`（经私有 `isPrimaryLobbySeat` 统一判定），保留于 `primary-topic`、`matter` 与非主理人 `canDispatch: true` 席位；`cabinet_ask` 经 `output.presentationMeta` 向 UI 传递 `dispatchId`，LLM 可见 `render()` 不再携带 `dispatchId=`。
   - 同步更新 `packages/dsh-smart-assistant/src/core/brain/snapshot.ts`、`tool-catalog.ts`、`docs/contracts/presets.md` 与黄金快照；将 `session-prompt-state.ts` 与 `matter-coordinator.ts` 中的模型可见提示词常量/构造器收拢进 `packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts`。
5. **模型可见内容哈希 `prompt_sha`、分级 `--clause` 与单轨 `cabinet-host` 评测（Q2 / Q3）**：
   - `checks/eval/lib/prompt-sha.ts` 对模型可见目录（`personas/`、`presets/`、`packs/executive-cabinet/`、`patches/`）、`headless.patch.yml`、纯提示词模块（含 `snapshot-defaults.ts`）、`packages/dsh-smart-assistant/src/host/tools/shared.ts`、全部 9 个工具注册文件的 `defineTool` 可见字段 AST（含嵌套 `output.{schema,render}`、1-hop 本地 helper 与别名导入）及 golden prompt snapshots 计算确定性 64 位 SHA-256，取代原 48 文件 git-SHA 手工监控表；`checks/eval/run.ts` 支持 `--clause` 分级 live 回归。
   - 退役 `checks/eval/` 的 `engine: sdk` 重复轨道，10 条用例统一迁至真实 `cabinet-host` 栈（SDK 三档隔离由 `tests/composition/v2-bundle.spec.ts` 确定性守卫承担）；补齐 5 类用例至 55 条，清零 `docs/contracts/agent-behavior.md` 已知覆盖缺口。
   - 新增只读 `checks/eval/sample.ts`（`pnpm eval:sample`），复用 `blind-pairs.ts` 的 `mulberry32` 从 `*.transcripts.jsonl` 渲染 5 分钟人工抽验卡片；缺文件或空文件直接以 exit 1 报错。

## Alternatives considered

- **继续依赖提示词劝阻客厅调用 `cabinet_ask`**：提示词属于概率性引导，无法像 `matter` 隐藏 `cabinet_open_matter` 一样形成 L1 硬不变量；物理隐藏直接消灭该类越界路径。
- **保留 48 文件 git-SHA 手工表监控 `prompt_sha`**：纯宿主内部重构持续制造假失鲜与橡皮图章刷 pin 诱因；整文件哈希 `matter-coordinator.ts` 或 `session-prompt-state.ts` 亦会复现同样问题，故将模型可见模板收拢进 `snapshot-defaults.ts` 并做 AST 字段级提取。
- **维持 `engine: sdk` 评测双轨**：需要长期维护影子禁用列表，且与实际桌面栈的 `cabinet-host` 行为脱节；统一至 `cabinet-host` 并将组合隔离留给 `tests/composition/v2-bundle.spec.ts` 更低成本且更贴近真实运行态。
- **按行数盲拆 `dream-coordinator`、`ifc-hooks` 与 `memory-write-facade`**：三者均为高内聚窄接口深模块，拆分只会增加跨文件胶水而不降低复杂度，违背 Deletion Test；因此仅针对三座高 churn 缺陷工厂抽取纯状态核。
- **为加快宿主单测拆分 `pnpm test` 默认车道，或跳过 Track C 消融直接瘦身提示词**：前者已在既有否决 note 中证伪并会削弱本地默认地板；后者违背「未完成消融绝不删运行态提示词」的约束。

## Consequences

- **收益**：跨端路由与面板并发问题在编译期与确定性测试环内显式暴露；三座协调器状态转移可脱离 SQLite/DSH 毫秒级穷举边界；纯代码重构零触发 `prompt_sha` 假失鲜，模型行为评测统一至单轨 `cabinet-host` 并具备 5 分钟人工抽验入口；`core` 导出面收紧且无零消费公开项。
- **代价与权衡**：纯状态核与协调器适配壳并存导致三对文件的物理总行数有所增加（每个核导出项当前主要对应单一协调器，后续演进应严守「先扩核不扩宽 barrel」并在新接口出现前不继续机械拆文件）；`prompt_sha` 新增覆盖的提示词模板必须集中维护在 `EVAL_PROMPT_ARTIFACT_FILES` 或 AST 扫描范围内；任何删除运行态提示词的变更仍须先经 Track C `--repeat 10 --gate-mode non-inferiority` 消融门禁。

## Testing

- 确定性契约与并发：`tests/host/cabinet-routes-contract.spec.ts`、`tests/client/async-hooks-and-panel-concurrency.spec.ts`、`tests/core/coordinator-state-kernels.spec.ts`、`tests/composition/v2-bundle.spec.ts`、`tests/host/prompt-and-schema-snapshot.spec.ts` 与 `tests/checks/eval-harness.test.ts`（含磁盘 `suite.yaml` pin 相等硬校与动态 `defineTool` 文件发现）。
- 评测尺子：`pnpm eval -- --mode replay` 55/55、`noop` 0/55；`pnpm eval -- --audit-only`（不带 `--allow-stale-pins`）与 `pnpm eval:sample` 均覆盖正反路径。
- 全量门禁：`pnpm check`、`pnpm check:ci` 与 `pnpm verify`（含 Gate 13–16 链接、目录与 Note 入链校验）。
