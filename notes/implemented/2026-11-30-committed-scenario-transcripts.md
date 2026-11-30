# 提交的多轮会话转录场景：把 vendor `snapshots/` 的归一化不动点搬进本仓

日期：2026-11-30 · 状态：**implemented** · 收口卡：[261130-committed-scenario-transcripts.md](../../_backlog/_archive/settled_issues/261130-committed-scenario-transcripts.md)

## 问题与动机

`vendor/dsh/snapshots/`（250 场景 / 14MB）的安排核心是一句话：**每个场景提交一份 `session.vN.jsonl`，它既是 `dsh-llm-replay` 的假 LLM 输入，又是真循环跑完后规范化比对的期望输出**——"normalization fixed point"。多代共存不是冗余而是迁移语料（`session-snapshot-corpus-policy.ts` 强制 V3 基线 + V4 当前占多数），`recording: authored` 占七成且 `record` 模式会跳过它（手写 JSONL 是一等公民），`workspace.expected/` 是独立于模型散文的文件系统预言机。

本仓台阶 5 原本只有单轮 "ok" 金样（`prompt-and-schema-snapshot`），证明的是 prompt/schema 组装；产品的真实多轮行为（`cabinet_open_matter` → `cabinet_ask` → sealed 子代理真跑 `cabinet_calc`）只以代码内手写 `StreamChunk[]` 住在 chaos spec，PR diff 不可读、不能 refresh、浏览器旅程还得再抄一遍。本片把这条旅程落成提交场景，并顺手消灭了 chaos spec 的手写 chunk。

## 已落地决定

**形态**（[`tests/fixtures/scenarios/open-matter-ask-sealed/`](../../tests/fixtures/scenarios/open-matter-ask-sealed/)）：`snapshot.yml` + `session.v4.jsonl`（Lobby）+ `session.1.v4.jsonl`（Matter）+ `session.2.v4.jsonl`（sealed 财务席）。一次 `harness.installScenarioReplay(dir)`，llm-replay 按首次模型调用顺序绑定三份脚本，各光标跨两个用户轮次推进。由 [`scenario-transcript.spec.ts`](../../tests/host/scenario-transcript.spec.ts) 驱动：`replay`（CI）逐字节比对，`refresh` 写回，每个 diff 人工过目。

**管线**（[`helpers/scenario-transcript.ts`](../../tests/host/helpers/scenario-transcript.ts)）：写回与比较共用一条——逐角色 `normalizeSessionSnapshot`（保留 header `version`、剥 `seq`/`time`、脱 prompt/tool-schema）→ 跨日志 `redactSessionSnapshotIds`（`{{session:N}}` / `{{message:N}}`）→ 本仓 `tokenizeDomainIds`（`{{mtr:N}}` / `{{dsp:N}}` / `{{mp:N}}` / `{{pin:N}}`）→ `stabilizeTranscript`（`{{dshHome}}` / `{{tempRoot}}` / `{{sourceRoot}}` / `{{timestamp}}`）。

**合同落点**：`docs/testing.md` §二车道表新行、§五台阶 5 扩写、§六 `cabinet-host` 行、§七金样三模式补不动点与管线约束；`tests/README.md` 加 `fixtures/` 行；ladder skill 台阶 5 行与 Rung 5 pattern 补"一致改输入输出会假绿、要用真工具回答不同的改动证金样、并配世界断言"。

## 真实比较过的选择

- **一场景三角色 vs 两场景**：选一场景。Matter 会话是 Phase 1 的子会话且已消费 greeting，单独成场景会让回放光标先吐 greeting。代价是子会话排序在 `createdAt` 全归零后靠 `{{session:N}}` 字典序（10+ 子会话会破，需要时接 `reconcileCatalogCreationTimes`）。
- **写回用单数形 + 跨日志脱敏 vs 复数形 `normalizeSessionSnapshots`**：选前者。复数形为 v3/v4 可比故意剥 `version`，bootstrap 首跑即撞 `Session format version must be a non-negative safe integer`，不可回放。
- **领域 ID 自管 token vs 测试钩子钉死生成器**：选前者。后者是生产代码里的 test hook，违反"hook 不是 configurability"；前者是 vendor 明文许可的"typed relationship-preserving tokens"，且只认已知前缀 + 精确 hex 形状。
- **bootstrap 走临时 `it` 还是永久 `replay.override.json` 分支**：选临时 `it`（用后移入 `runtime/tmp/` 不入库）。vendor 的 override 是给 throw/hang 这类不可重建失败模式的，当通用输入是误用；永久分支会是死代码。
- **迁出 chaos 首条 vs 并存**：选迁出。happy-path 转录不属于 "chaos recovery"，并存会让 chunk 有两个家。
- **不做的**：迁移语料（本仓不拥有 session 格式）、每场景走 CLI 子进程（ladder note 已定由 `release-smoke` + `cdp:journeys` 承担）、`*.snapshot.ts` 独立 vitest 配置（§八单配置更严）、`header.class` sidecar pin（字节同一性未验证，不假声明）。

## 意外收获：转录暴露潜伏假绿

原 chaos spec 的 `cabinet_calc` 参数形状一直是错的（`{ mode, expression }` vs 工具要的 `{ code }`），真工具返回 `isError: true`，但断言只查"被调用过"、最终数字是脚本的——宪法 §一.2 "模型散文不证明外部效果" 的实证。已修场景数据并在新 spec 加硬断言（`isError: false` 且 `CALC RESULT:\n` 开头）。教训写进 ladder skill：**多轮金样是不动点，输入和输出一致地改会按构造假绿；证金样要改真工具会回答不同的东西（如 `code` 里的数字），并配一条"工具成功了"的世界断言。**

## 验证（实跑）

- `npx tsc -p tsconfig.test.json --noEmit` 0 错；`node checks/test/run.mjs --lane spec`：21 文件 / 117 测试全绿。
- 不动点：3×replay + 2×refresh 五次 md5 全同；字面领域 ID 残留 0。
- 负控三条见红：(a') 改 `code` 的 `0.08→0.09` → `CALC RESULT:` 数值变、`session.1` 与 `session.2` 同时报漂、世界断言仍绿；(c) 改 title → `matter record: expected undefined to be defined`；(b) 删 `session.2.v4.jsonl` → 11ms `expected length of 3 but got 2`。
- 用户验收跳过：纯测试资产，无产品可见变化。
