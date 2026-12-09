---
status: 已修
severity: P2
opened: 2026-12-09
---

# BUG-613：`cabinet_ask` 派出的专席子会话标题成了 `[[CABINET_CONSULT:dsp-…]] Fro`

> 严重级别：P2（呈现层，内部协议标记泄进用户可见标题）｜发现：2026-12-09（财务官子会话 `833e91e2-…`）｜状态：已修 ｜ 审查：agent — 定向 spec 红→绿 + 隔离 home 实机派单取证 + `pnpm check`（625/625 tests、17/17 gates）；跨面语义自审：只触派单后的子会话命名与测试桩 ｜ 去向：none

## 现象与现场证据

- 子会话日志里 `session/title` 记录：`{"title":"[[CABINET_CONSULT:dsp-59d8a5ec-3d3]] Fro","source":{"kind":"fallback"}}`（约 40 字符截断）。
- 同一子会话的 `subagent/descriptor` 已有好标签 `财务与数据官 · 研发四包合并为一份投资主账`；主理人会话 `session-a8bf…` 的标题则正常（`source.kind: user`）。
- 调研官子会话 `07efc854-…` 同样：`session/title` = `[[CABINET_CONSULT:dsp-1b80b3c9-c7b]] Fro`，`source.kind: fallback`（2026-12-09 20:57 复核解压后的会话文件）。两个独立专席会话都复现，不是个例。

## 复现

1. 主理人 `cabinet_ask` 派单给任一专席（不带标题以外的设置）。
2. 解压该子会话 `session.v4.jsonl.zstd`，查 `session/title`：修复前标题带 `[[CABINET_CONSULT:`、`source.kind` 为 `fallback`。

## 根因（读码确认）

- 派单信封首行固定为 `[[CABINET_CONSULT:<id>]]`（[`dispatch-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) 的 `execute` 组信封处）。宿主的内建 fallback 标题取首条 eligible user 消息的前几个词（`vendor/dsh/packages/session/session-title/src/normalize.ts` 的 `fallbackSessionTitle`）；子会话首条消息正是信封，于是标题带出标记。`vendor/dsh` 只读，修法只能在本仓适配层。
- **平台事实（第一版修法被实机证伪后补读）**：`sessionController.rename` 先走 `resolveAgent`，而 `ApiSessionAgentController.resolve` 对 `header.origin === 'subagent'` 的会话直接返回 `session/agent-busy`（「owned by subagent routing」，`vendor/dsh/packages/api/session-controller/src/agent.ts` 的 `hasApiSessionSubagentOwner` / `apiSessionSubagentOwnershipError`）。普通会话路由不受理子代理会话；标题服务本身（`SessionTitleService.rename`）只要求传入的是 store 里那个活的 Session。

## 修复方案（已选）

- **选定（第二版，实机验证通过）：经 `sessionTitle` 服务给活的子会话命名**——`dispatch-coordinator.ts` 的 `titleSpecialistSession` 在 `startActivation` 成功后取 `ctx.agents.get(childId)?.session`，用 `ctx.get('sessionTitle')` 的 `rename(session, title)` 写入，标题 = `<专席显示名> · <taskTitle>`（≤64 字符，与 `subagent/descriptor` 的 label 一致）。失败只 `warn`，派单照常。`session-title` 包不是本包依赖，所以用结构化收窄（`sessionTitleRenamer`）而不是新增依赖。
- **第一版（已证伪，保留在卡上）**：`ctx.sessionController.rename({ sessionId, title })`。读码时只看到 `rename` 会写 `source.kind: 'user'`，漏看了它前一步的子代理会话拒绝；单元测试是绿的，实机派单后标题没变，服务端日志为 `could not title specialist session …: session "…" is owned by subagent routing`。
- 未选：方案 B（挪动标记行）——`[[CABINET_CONSULT:` 被多处消费，改动面更大。

## 修好定义

1. 异步 `cabinet_ask` 派单后，子会话被命名一次，标题 = `<专席显示名> · <taskTitle>`（`tests/host` 的真 harness spec，不含标记）。
2. 命名抛错时派单仍返回 `dispatched`，且有 warn 日志（fault-injection spec）。
3. 同步等待路径（`wait: true`）同样重命名。
4. 实机证据：新实例里真跑一次派单，解压子会话日志，`session/title` 的 `source.kind` 为 `user` 且标题不含 `[[CABINET_CONSULT`（若无可用模型 Key，则如实记为未跑）。

## 修复落地

- 改动：
  - [`dispatch-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts)：新增 `titleSpecialistSession` 与结构化收窄 `sessionTitleRenamer`，在 `startActivation` 成功后、`wait` 分支之前调用（同步/异步两条路径都经过）。
  - [`tests/host/helpers/real-cabinet-harness.ts`](../../../tests/host/helpers/real-cabinet-harness.ts)：`sessionController.rename` 桩补上与真实控制器一致的拒绝——子代理会话一律抛「owned by subagent routing」。这是第一版测试盲的根因：旧桩来者不拒。
  - [`tests/host/coordinator-failure-matrix.spec.ts`](../../../tests/host/coordinator-failure-matrix.spec.ts)：BUG-613 用例改为提供带活性契约的 `sessionTitle` 桩，并由 spawn 桩创建真实的 `origin: subagent` 子会话。
- 红→绿（`npx vitest run tests/host/coordinator-failure-matrix.spec.ts -t "BUG-613"`）：把第一版的 `sessionController.rename` 临时放回去跑，红（`expected [] to deeply equal [ … ]`）；换回第二版，绿。
- 修好定义逐条：
  1. ✓ 异步派单后 `rename` 恰好一次，标题 = `调研与情报官 · 舆情追踪`，不含 `CABINET_CONSULT`。
  2. ✓ 注入 `injected_title_failure` 后派单仍 `dispatched`；`logs/cabinet-host.log` 里出现带该错误的 `could not title specialist session` 警告；成功路径没有该警告。
  3. ✓ `wait: true` 派单返回 `completed`，且 `rename` 一次，标题 = `财务与数据官 · 同步复核`。
  4. ✓ 见下方实机取证。
- 实机取证（隔离 home，不碰日用数据）：`ASSISTANT_DSH_HOME=runtime/tmp/scratch/bug613-live/home` 下 `bash tools/dev/setup.sh` + `pnpm start --fresh`（preflight 绿），凭据经 `stageIsolatedCredentials` 投影一份 0600 最小副本（取证后已删除）。用 CDP 驱动无头 Chrome 让主理人（真实模型）开专事并 `cabinet_ask(to=research, wait:false)`，解压子会话日志：
  - 第一版构建：子会话 `0911e8e0…` 标题 `[[CABINET_CONSULT:dsp-2617089a-027]] Fro`、`fallback`；服务端警告 `… is owned by subagent routing`。
  - 第二版构建（同一脚本重跑）：子会话 `10df0fc4…` 标题 `调研与情报官 · 核对一句话结论（重派）`、`user`；模型自行追加的子会话 `2bdfb60f…` 标题 `调研与情报官 · 核对一句话结论`、`user`；该次启动无 `could not title` 警告；`consoleProblems=0`、`exceptions=0`。
  - 脚本与证据：`runtime/tmp/scratch/bug613-live/`（`dispatch-probe.ts`、`evidence.json`、`child-*.jsonl`），scratch 不入库。
- 去向 `none` 的理由：没有现成 note 拥有这条决定；缺陷的 why 住本卡 `## 根因`，防复犯靠机械面——回归用例 + 测试桩对子代理会话的一致拒绝，后续任何经 `sessionController` 给子会话改名的代码都会在测试里变红。
- 残余：命名发生在 `startActivation` 返回之后、依赖子会话此时已在 agent store；若 spawn provider 改为更晚注册，会落到「not live」警告分支（只影响标题，不影响派单）。当前实机同步、异步两条路径都命中。

### 审查记录

- 机械：`pnpm check` 全绿——625/625 tests（74 个文件）、17/17 gates（2026-12-09）。
- 语义自审（跨面：宿主派单 + 测试桩）：改动只在 `startActivation` 成功后多一次命名，派单判定、回传与回滚路径未动；测试桩新增的拒绝只作用于 `origin: subagent` 的会话，席位轮转与专事的改名走根会话，不受影响（全量 spec 为证）。
- 用户验收：跳过——呈现层缺陷，无业务取舍。

<details><summary>原候选方案（保留）</summary>

- 方案 A：派发时在本仓适配层显式设置子会话标题（用 `taskTitle`，与 descriptor 标签一致）。代价：需确认 DSH 暴露的标题写入口，读 `vendor/dsh` 对应符号。
- 方案 B：把标记行挪出首行（置于信封末尾或 metadata）。代价：`[[CABINET_CONSULT:` 可能被别处解析，需 `git grep` 全部消费方并改测试。

</details>
