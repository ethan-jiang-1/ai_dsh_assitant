---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-145：Lite-IFC 会话污点仅存内存，服务重启或插件重载后全部清零，长寿命席位会话即刻绕过审批与记忆防投毒闸门

> 严重级别：P1（重启/重载后长寿命会话安全状态静默丢失）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
本架构采用「1 席 = 1 长期原生根会话」模型，DSH 重启或插件热重载后，历史机密内容与不可信外部网页摘录仍完整留在原会话的 LLM 上下文窗口中。但 `TaintTracker` 仅存在进程内存中，重启即全量归零，导致同一根会话继续发外联简报直接绕过 SHA-256 审批卡，调用 `remember_preference` 也直接绕过确认队列直写 `USER.md`/`shared/MEMORY.md`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-taint-and-memory.ts`（第 5 节）实测输出：

- 实例 `host1` 对 `sess-chief` 置位 `confidentialRead`：`host1 chief taint: true`；
- 模拟进程重启/插件重载，以同一 `dataDir`/`deskDir` 新建 `CabinetHostService`（`host2`）：
  `host2 (after restart) chief taint: { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] }`。

## 根因（读码确认）

1. [taint.ts:28-34](../../packages/cabinet-core/src/ifc/taint.ts#L28-L34) 与 [service.ts:102](../../packages/dsh-smart-assistant/src/host/service.ts#L102)：`TaintTracker` 纯以内存 `Map` 维护，既无持久化落盘，也无启动恢复逻辑。
2. [ifc-hooks.ts:421-452](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L421-L452)、[roster-bridge.ts:1042-1046](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1042-L1046) 与 [verify-tool.ts:416](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L416)：所有污点置位调用均未持久化到磁盘。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-taint-and-memory.ts`，观察第 5 节输出：`host1` 为 `true`，新建 `host2` 后归零为 `false`。
2. 在真实 Web 实例中，主理人会话读取 `shared/confidential/` 或接收 `cabinet-sealed` 结论后重启 `pnpm start`。
3. 在同一根会话中向 `cabinet-external` 发起 `cabinet_ask`，观察跳过 SHA-256 审批弹窗直接放行。

## 修复方案（选定：方案 A）

- **方案 A（推荐：宿主受控 sidecar `shared/session-taint.json` 持久化）**：在 `<cabinetHome>/shared/session-taint.json` 经原子写持久化 `sessionId -> { untrustedInput, confidentialRead, untrustedSources, confidentialSources, updatedAt }`（按最近活跃有界裁剪，例如 200 条，随会话轮转清理），在 `CabinetHostService` 启动时载入并在首次置位（`false -> true`）时同步落盘（同时受 BUG-143 的控制面只读守卫保护）。优点：完全符合 Gate 2 禁依赖 session JSONL 存业务状态的铁律，重启与 HMR 均零丢失；代价：每会话首次变脏增加一次轻量原子写。
- **方案 B（首次 `observeAgent` 时回扫会话事件流恢复污点）**：优点：无需新增 sidecar 文件；缺点：违反 [security.md](../../docs/contracts/security.md) §二.4（`ignorable` 插件记录不得作为业务/安全真源），且受 compaction 截断影响会漏检早期污点。

## 修好定义

1. `TaintTracker` 支持显式 sidecar 路径（`{ path, maxSessions? }`）：构造时同步载入，任何**可观察**污点跃迁（`false -> true`、新增来源、`clear()`）都经 `atomicWriteFileSync`（唯一临时文件 + `fsync` + `rename`）同步落盘；`effective()` 仍只读内存，干净会话与重复同源标记不产生任何写盘。
2. `CabinetHostService` 在构造时以 `<cabinetHome>/shared/session-taint.json` 显式路径装配 tracker，重启或 HMR 重载后同一根会话 ID 的 `untrustedInput`/`confidentialRead` 与来源标签原样恢复（不依赖会话事件流回扫）。
3. 持久化有界（默认 200 条，按 `updatedAt` 新者优先）；损坏/被篡改/字段类型错误的 sidecar 逐项校验后尽力恢复，解析失败则按空表启动，绝不因此抛错阻塞宿主启动。
4. 测试：构造 tracker → 置位 → 同路径重建 tracker → 断言仍为脏且来源保留；`clear()` 后重建不再复活；重复同源标记不重复写；超过 `maxSessions` 时最旧会话被裁剪；损坏 sidecar 不崩；真实 `CabinetHostService` 同一 `dataDir` 重建后仍脏。

## 验收证据

- 代码：
  - [taint.ts](../../packages/cabinet-core/src/ifc/taint.ts)：新增 `TAINT_STATE_RELATIVE_PATH = 'shared/session-taint.json'`、`TaintStoreOptions`、构造期 `hydrate()` 与 `snapshot()/persist()`；`markUntrusted`/`markConfidential` 合并到统一 `mark()`，仅在状态真实变化时更新时间戳并原子落盘；`clear()` 同步删除持久条目；sidecar 写入失败只吞掉异常，绝不回滚内存中的安全标记。
  - [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts)：`taint` 改为在 `dataDir` 解析后以显式 sidecar 路径构造，启动即载入。
- 测试：
  - `tests/core/ifc-and-calc.spec.ts`（新增 `BUG-145` describe）：显式路径落盘后可读、`readdirSync` 无 `.tmp` 残留、同路径重建 tracker 恢复 `confidentialRead`/`untrustedInput`/来源并按血缘继承、`clear()` 后重建不复活；干净 `effective()` 与重复同源标记零写盘（字节级相等）；`maxSessions: 3` 时按 `updatedAt` 裁剪最旧会话；截断 JSON 与类型错误字段 fail-open 且不崩；未传路径时纯内存、不写盘。
  - `tests/host/ifc-taint-hardening.spec.ts`（真实栈 `createRealCabinetHarness`）：真实 `read` 机密文件置位后 `<dataDir>/shared/session-taint.json` 立即存在且 `version: 1`、`sessions['bug145-restart'].confidentialRead === true`；以同一 `dataDir`/`deskDir` 新建 `CabinetHostService` 后 `effective('bug145-restart').confidentialRead === true` 且来源标签仍含 `board.txt`，未污染会话为 `false`。
- 命令：
  - `node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts` → 12 passed。
  - `node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts tests/core/safety-chaos.spec.ts tests/host/ifc-taint-hardening.spec.ts tests/host/cabinet-host-and-roster.spec.ts tests/host/real-loop-replay-and-chaos.spec.ts tests/host/observability.spec.ts tests/host/cabinet-host-hmr-safety.spec.ts tests/host/cabinet-routes.spec.ts tests/host/cabinet-service-contracts.spec.ts tests/host/matter-rehydrate.spec.ts tests/host/session-diagnose.spec.ts tests/host/cabinet-composition.spec.ts tests/host/prompt-and-schema-snapshot.spec.ts tests/host/scenario-transcript.spec.ts` → 14 files / 80 passed（含并行改动在 `cabinet-routes.spec.ts` 新增的 5 个用例）。
  - `pnpm --filter cabinet-core run typecheck`、`pnpm typecheck` → exit 0。
- 审查：agent — 语义自审（P1 安全面）：保留内存快路径；sidecar 位于 `shared/*.json`，受 BUG-143 控制面禁写守卫覆盖，模型无法用文件工具改写安全状态。
- 残余风险：持久化条目按时间裁剪（200 条）；极端场景下长期不活跃但仍被复用的会话可能被挤出 sidecar 后在重启时变干净；侧车写入失败时仅内存有效（下一次重启丢失该条），无告警通道。
