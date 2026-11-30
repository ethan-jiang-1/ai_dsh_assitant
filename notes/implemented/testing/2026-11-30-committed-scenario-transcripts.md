# Agent Note: 提交的多轮会话转录——把 vendor `snapshots/` 的归一化不动点搬进本仓

Status: implemented

## Problem

`vendor/dsh/snapshots/` 的安排核心是一句话：**每个场景提交一份 `session.vN.jsonl`，它既是 `dsh-llm-replay` 的假 LLM 输入，又是真循环跑完后规范化比对的期望输出**——normalization fixed point。多代共存不是冗余而是迁移语料，`recording: authored` 占多数且 `record` 模式会跳过它（手写 JSONL 是一等公民），`workspace.expected/` 是独立于模型散文的文件系统预言机。

本仓的插件测试台阶 5 原本只有单轮 "ok" 金样，证明的是 prompt/schema 组装；产品的真实多轮行为（`cabinet_open_matter` → `cabinet_ask` → sealed 子代理真跑 `cabinet_calc`）只以代码内手写 `StreamChunk[]` 住在 chaos spec 里：PR diff 不可读、不能 refresh、浏览器旅程还得再抄一遍。本决定把这条旅程落成提交场景，并顺带消灭 chaos spec 的手写 chunk。

## Decision

**形态。** [`tests/fixtures/scenarios/open-matter-ask-sealed/`](../../../tests/fixtures/scenarios/open-matter-ask-sealed/) 持有 `snapshot.yml` + `session.v4.jsonl`（客厅）+ `session.1.v4.jsonl`（事项）+ `session.2.v4.jsonl`（断网财务席）。一次 `harness.installScenarioReplay(dir)` 后，llm-replay 按首次模型调用顺序绑定三份脚本，各光标跨两个用户轮次推进。由 [`scenario-transcript.spec.ts`](../../../tests/host/scenario-transcript.spec.ts) 驱动：`replay`（CI）逐字节比对，`refresh` 写回，每个 diff 人工过目。

**管线。** [`helpers/scenario-transcript.ts`](../../../tests/host/helpers/scenario-transcript.ts) 让写回与比较共用一条路径：逐角色 `normalizeSessionSnapshot`（保留 header `version`、剥 `seq`/`time`、脱 prompt/tool-schema）→ 跨日志 `redactSessionSnapshotIds`（`{{session:N}}` / `{{message:N}}`）→ 本仓 `tokenizeDomainIds`（`{{mtr:N}}` / `{{dsp:N}}` / `{{mp:N}}` / `{{pin:N}}`）→ `stabilizeTranscript`（`{{dshHome}}` / `{{tempRoot}}` / `{{sourceRoot}}` / `{{timestamp}}`）。

**合同落点。** [`docs/testing.md`](../../../docs/testing.md) 的五级台阶与金样模式、[`tests/README.md`](../../../tests/README.md) 的 `fixtures/` 行、以及 [`test-asset-ladder`](../../../.agents/skills/test-asset-ladder/SKILL.md) 的台阶 5 与 Rung 5 pattern 同步承载同一条规则：金样是不动点，输入与输出一致地改会按构造假绿。

## Alternatives considered

**一场景三角色 vs 两场景**——选一场景。Matter 会话是 Phase 1 的子会话且已消费 greeting，单独成场景会让回放光标先吐 greeting。代价是子会话排序在 `createdAt` 全归零后靠 `{{session:N}}` 字典序，子会话超过 10 个会破，需要时再接 `reconcileCatalogCreationTimes`。

**写回用单数形 + 跨日志脱敏 vs 复数形 `normalizeSessionSnapshots`**——选前者。复数形为 v3/v4 可比故意剥 `version`，bootstrap 首跑即撞 `Session format version must be a non-negative safe integer`，不可回放。

**领域 ID 自管 token vs 测试钩子钉死生成器**——选前者。后者是生产代码里的 test hook，违反「hook 不是 configurability」；前者是上游明文许可的 typed relationship-preserving tokens，且只认已知前缀 + 精确 hex 形状。

**bootstrap 走临时 `it` vs 永久 `replay.override.json` 分支**——选临时 `it`（用后移入 `runtime/tmp/` 不入库）。上游 override 是给 throw/hang 这类不可重建失败模式的，当通用输入是误用；永久分支会是死代码。

**迁出 chaos 首条 vs 并存**——选迁出。happy-path 转录不属于 chaos recovery，并存会让 chunk 有两个家。

**不做的**：迁移语料（本仓不拥有 session 格式）、每场景走 CLI 子进程（由 `release-smoke` 与 `cdp:journeys` 承担）、独立 vitest 配置（单配置更严）、`header.class` sidecar pin（字节同一性未验证，不假声明）。

## Consequences

多轮产品行为第一次有了可读、可 refresh、逐字节比对的提交物；chaos spec 的手写 chunk 消失，同一条旅程不再有第二个家。

代价是提交的 JSONL 与提示面、工具 schema 强耦合：任何模型可见改动都要重录并人工过目 diff，否则金样会以「一致地改」的方式骗过比对。

## Negative knowledge

**多轮金样是不动点，输入和输出一致地改会按构造假绿。** 原 chaos spec 的 `cabinet_calc` 参数形状一直是错的（`{ mode, expression }` vs 工具要的 `{ code }`），真工具返回 `isError: true`，但断言只查「被调用过」、最终数字来自脚本——这是「模型散文不证明外部效果」的实证。要证明金样，必须改真工具会回答不同的东西（如 `code` 里的数字），并配一条「工具成功了」的世界断言（`isError: false` 且结果以 `CALC RESULT:` 开头）。

## Testing

`tests/host/scenario-transcript.spec.ts` 是唯一驱动：`replay` 模式逐字节比对，`refresh` 模式写回。负控覆盖三类漂移——改 `code` 数值应让多个会话同时报漂而世界断言仍绿、改 title 应报 `matter record` 缺失、删一份日志应在毫秒级报长度不符。
