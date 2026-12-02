---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-145：Lite-IFC 会话污点仅存内存，服务重启或插件重载后全部清零，长寿命席位会话即刻绕过审批与记忆防投毒闸门

> 严重级别：P1（重启/重载后长寿命会话安全状态静默丢失）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A（推荐：宿主受控 sidecar `shared/session-taint.json` 持久化）**：在 `<cabinetHome>/shared/session-taint.json` 经原子写持久化 `sessionId -> { untrustedInput, confidentialRead, untrustedSources, confidentialSources, updatedAt }`（按最近活跃有界裁剪，例如 200 条，随会话轮转清理），在 `CabinetHostService` 启动时载入并在首次置位（`false -> true`）时同步落盘（同时受 BUG-143 的控制面只读守卫保护）。优点：完全符合 Gate 2 禁依赖 session JSONL 存业务状态的铁律，重启与 HMR 均零丢失；代价：每会话首次变脏增加一次轻量原子写。
- **方案 B（首次 `observeAgent` 时回扫会话事件流恢复污点）**：优点：无需新增 sidecar 文件；缺点：违反 [security.md](../../docs/contracts/security.md) §二.4（`ignorable` 插件记录不得作为业务/安全真源），且受 compaction 截断影响会漏检早期污点。
