---
status: 已结
opened: 2026-11-30
---

# 收口：把多轮 cabinet 旅程落成提交的会话转录场景（vendor `snapshots/` 不动点模式）

> 立卡：2026-11-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — 机械 `pnpm check` 全绿 + 语义自审（跨面：harness / spec / fixtures / 文档合同）；用户验收：跳过（纯测试资产，无产品可见变化） ｜ 可关闭：是
>
> 授权来源：本轮用户在对话中批准 P1 全量方案（harness + 场景 + 新 spec + 迁出 chaos 首条 + 文档/卡/note）。状态史：推敲中 → 待落地 → 已结（同改动归档）。

**问题与期望结果：** 台阶 5 原本只有单轮 "ok" 金样，只证明 prompt/schema 组装对了；产品的真实行为——`cabinet_open_matter` → `cabinet_ask` → sealed 子代理真跑 `cabinet_calc`——只以代码内手写 `StreamChunk[]` 的形式住在 chaos spec 里，PR diff 不可读、不能 refresh、浏览器旅程还得再抄一遍。期望：整条旅程的父子会话日志作为**文件**提交，同一文件既是 `dsh-llm-replay` 输入又是期望输出（照 `vendor/dsh/snapshots/AGENTS.md` 的归一化不动点），`replay` 逐字节比对、`refresh` 写回。

**当前情况：** 已落地。见 [`notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md`](../../../notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md)。

## 外部结果三要素

- **触发**：任何改动模型可见面、工具结果、会话事件布局或 `cabinet_calc` 沙箱行为的 PR。
- **用户得到**：`pnpm test:spec` 在无 Key 下回放整条旅程，三份日志逐字节比对；漂移时 `expect.soft` 同时报出每个漂移角色各自的 diff。
- **完成条件**：提交文件是合法回放输入；`refresh` 连跑两次零 diff；三条负控见红。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | 提交的 `session.v4.jsonl` / `session.1.v4.jsonl` / `session.2.v4.jsonl` 带 header `version: 4`，可被 `dsh-llm-replay` 严格 catalog 读入 | bootstrap 后 `head -1` 三份均含 `"version":4`；`installScenarioReplay` 走 `file` 路径无 override |
| AC-2 | 不动点：`refresh` 写回后 `replay` 逐字节相等，且再次 `refresh` 校验和不变 | 3×replay + 2×refresh 五次 md5 全同：`503cef56…` / `fa8ea902…` / `c974edc7…` |
| AC-3 | 类型化 token 覆盖全部易变身份，零字面残留 | `{{session:N}}`×37、`{{dsp:N}}`×4、`{{mtr:N}}`×1；`grep -c '\b(mtr\|dsp\|mp\|pin)-[0-9a-f]{8}'` 三份均 0 |
| AC-4 | 负控 (a') 一致改 `cabinet_calc` code 的 `0.08→0.09` → 金样红、`CALC RESULT:` 数值变、世界断言仍绿 | `1259.7120000000004` → `1295.0290000000005`；`session.1` 与 `session.2` 同时报漂 |
| AC-5 | 负控 (c) 改 `session.v4.jsonl` 的 title 一字 → 世界断言红 | `cabinet_open_matter persisted the matter record: expected undefined to be defined` |
| AC-6 | 负控 (b) 删 `session.2.v4.jsonl` → fail loud | 11ms：`expected length of 3 but got 2` |
| AC-7 | chaos spec 首条 `it` 迁出后无死导入、其余 5 条仍绿 | `SessionId` / `loadMatters` 导入清理；`real-loop-replay` 5/5 |
| AC-8 | 全 lane 绿 | `node checks/test/run.mjs --lane spec`：21 文件 / 117 测试 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 harness：`installScenarioReplay(dir)` + `readPersistedSessionJsonl(id)` + `scenarioFixturePaths` | 完成 | [real-cabinet-harness.ts](../../tests/host/helpers/real-cabinet-harness.ts)；vendor `sessionFixtureFiles` 选最高代、子 ordinal 连续性守卫 |
| S2 helper：`normalizeTranscript` / `tokenizeDomainIds` / `userMessages` / `loadScenarioDirectory` | 完成 | [scenario-transcript.ts](../../tests/host/helpers/scenario-transcript.ts) |
| S3 bootstrap：一次性临时 `it` 从 chaos chunk 生成 4 份 JSONL，用后移入 `runtime/tmp/` 不入库 | 完成 | 三份 22/32/24 行 |
| S4 新 spec + 不动点实证 | 完成 | [scenario-transcript.spec.ts](../../tests/host/scenario-transcript.spec.ts)；AC-2 |
| S5 迁出 chaos spec 首条 `it` | 完成 | 478 → 374 行 |
| S6 负控三连 | 完成 | AC-4/5/6 |
| S7 文档合同：`docs/testing.md` §二/§五/§六/§七、`tests/README.md`、ladder skill 台阶 5 | 完成 | 同 diff |
| S8 卡 + note | 完成 | 本卡 + note |

## 方案与取舍

- **一场景三角色，不是两场景**：Phase 2 的 `cabinet_ask` 住在 Phase 1 产生的 Matter 会话里，该会话已消费 Phase 1 的 greeting；若 `ask-sealed-calc` 单独成场景，其主会话 JSONL 含 Phase 1 的 assistant 消息，回放光标从 0 起会先吐 greeting 而非 `cabinet_ask`。按 vendor 嵌套模型映射为一个主会话 + 两个连续子会话，一次 `installScenarioReplay`，llm-replay 按首次调用顺序绑定。
- **写回用单数形 `normalizeSessionSnapshot` + 跨日志 `redactSessionSnapshotIds`，不用复数形 `normalizeSessionSnapshots`**：复数形为 v3/v4 可比故意剥掉 header `version`，故不可回放（bootstrap 首跑即撞 `Session format version must be a non-negative safe integer`）。写回与比较共用同一管线，不动点定义才明确。
- **领域身份由本仓自管 token**：`mtr-` / `dsp-` / `mp-` / `pin-` 是 `randomUUID()` 切片，vendor 脱敏器只认 UUID / job-id；按 vendor "typed relationship-preserving tokens" 规矩加 `tokenizeDomainIds`，前缀 + 精确 hex 形状，不触碰正文。
- **迁出而非并存**：happy-path 转录本就不属于 "chaos recovery"；并存会让同一份 chunk 有两个家。
- **`header.class` sidecar pin 延后**：未验证 Lobby 请求头与 `cabinet-general` 面金样字节相同，`snapshot.yml` 只记 class 名并注明延后，不做假声明。

## 仍未取

- `snapshot.yml` 的 `header.class: cabinet-general` 与 `tests/fixtures/prompt-snapshots/cabinet-general.*.expected.*` 的字节同一性未验证；验证后可让场景借用该 sidecar（vendor `systemPromptSource`）。
- 多子会话场景的 `createdAt` 并列依赖 `{{session:N}}` 字典序（10+ 子会话会破），需要时接 vendor `reconcileCatalogCreationTimes`。
- `cdp:journeys` 的 `emitProjectedJsonl` 仍独立手写；让它读本场景目录是 P1 的自然延伸，另开卡。
- P2（`workspace.expected/` 独立预言机）与 P3（`parseSnapshotManifest` 校验）本轮未选。

## 意外收获：转换本暴露了一个潜伏假绿

原 chaos spec 手写的 `cabinet_calc` 参数是 `{ mode: 'expression', expression: '…' }`，而工具要的是 `{ code: 'return …' }`。真工具一直返回 `Error: invalid arguments: missing required property "code"`、`isError: true`，但原断言只查"`cabinet_calc` 被调用过"，最终文本 "1259.712" 是脚本的。提交转录第一次就把这个 `isError: true` 钉在了金样里。已修场景数据为正确形态，并在新 spec 加断言：`cabinet_calc` 结果必须 `isError: false` 且以 `CALC RESULT:\n` 开头。这是宪法 §一.2 "模型散文不证明外部效果" 的一次实证。
