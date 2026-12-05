---
topic: 2026-12-05「当前会话已被占用」事故取证与开发态排障工具盲区盘点
intent: 基于真实进程、锁、会话日志与源码证据，说明为什么「用户在启动标签页报错后切回提问，Agent 却难以立刻定位」
---

# 事故现场还原与现有工具盲区盘点（2026-12-05）

> 历史 ADR 核对（三步找法）：已查 [run-ops.md](../../../../docs/guides/run-ops.md)、[policy.md](../../../../docs/policy.md)、[2026-11-29-native-runtime-observability-and-diagnostics.md](../../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)、[2026-12-03-runtime-layout-and-sweep-governance.md](../../../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md)、[`notes/rejected/`](../../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../../triggers.md)。严格遵守 `vendor/dsh` 绝对只读铁律与双 home 铁律（默认仅看 `runtime/harness-home`）。

---

## 一、刚才这起「当前会话已被占用」事故的完整因果链

对照用户截图、进程锁句柄（`lsof`）、实例账本与源码，这次报错不是偶然，而是一条**「启停工具沙箱失效 → 幽灵旧进程持锁 → 新进程被拒 → 零盘面留痕」**的完整链条：

### 1. 两个标签页与两个本地服务同时存活（现场实证）

1. **左标签页（用户正在与 Agent 对话的页面）**：`http://127.0.0.1:3080`（标题「启动插件查看效果 — DeepSeek Harness」），对应宿主机常驻进程 PID `53296`（使用日用 `~/.dsh`）。
2. **幽灵旧 dev 实例（未清理）**：本地还活着一个更早启动的 dev Web 进程 **PID `85389`**，监听 `localhost:56997`，挂载同一个 `DSH_HOME = runtime/harness-home`，且其进程 fd `19w` 打开着主理人（`chief` =「私人主理人」）会话的写锁：
   `runtime/harness-home/sessions/.../session-05ca59d4-bda2-4000-a663-0e6a703f732e/session.lock`（该文件创建于 10:37）。
3. **本轮新启动的 dev 实例（右标签页）**：15:06 执行 `pnpm start`（`tools/dev/start.sh`）时，新起了 **PID `8869`**，监听 `http://127.0.0.1:65532/?token=...`，同样挂载 `runtime/harness-home`，并将实例账本 `runtime/state/start/instance-dev-3bc7055f91.json` 覆写成 `pid: 8869`。
4. **为什么用户一进右标签页「私人主理人」说话/操作就弹窗报错？**
   - `runtime/harness-home/cabinet/cabinet.yaml` 里 `chief.currentSessionId` 指向 `session-05ca59d4-bda2-4000-a663-0e6a703f732e`。
   - 用户在右标签页（连着新进程 `8869`）点进「私人主理人」发送消息或切换模型时，`vendor/dsh/packages/api/session-controller/src/agent.ts` 调 `SessionWriteLease.acquire` 对 `session.lock` 发起非阻塞 `flock(2)`（`vendor/dsh/packages/session/session-persistence-jsonl/src/lease.ts`）。
   - 因为旧进程 `85389` 仍活着并占用着同一文件锁，内核返回 `EAGAIN`/`EWOULDBLOCK`，被映射为 `SessionAlreadyOwnedError` → `RemoteError('session/writer-held')`。
   - 前端 `InputBar.tsx:112`（以及 `ui-model-selection`）收到 `session/writer-held` 后，只在浏览器 React 状态里弹出 `error.sessionInUse` Toast（`当前会话已被占用，可能是其他正在运行的 DSH 导致的……`）。
   - 同时，由于写锁在**写入会话日志之前**就被拒绝，`session-05ca59d4.../session.v4.jsonl.zstd` 保持 490 字节、0 轮用户消息——用户刚才发出的内容**没有任何事件落盘**。

### 2. 为什么 `tools/dev/start.sh` 明确写了「防 `session.lock` 争抢」却还是起出了第二个实例？

`tools/dev/start.sh:94,107` 的确设计了「先查健康实例复用，走新起路径前先 `--stop` 旧实例」的逻辑，但存在两层脆弱点：

- **脆弱点 A（单点账本丢失/覆写就失明）**：`start.sh` 只会按 `runtime/state/start/instance-dev-*.json` 里记着的那一个 `pid` 去停旧实例；只要某次启停失败清掉了账本（如 `start.sh:171`）、或有人直接跑过 `pnpm dsh`、或账本被覆写，旧实例（如 `85389`）就成了账本之外的幽灵进程，`start.sh` 完全不知道它还握着 `runtime/harness-home` 的 `session.lock`。
- **脆弱点 B（`instance.mjs` 仅依赖 `/bin/ps` 的沙箱风险）**：[`tools/dev/instance.mjs`](../../../../tools/dev/instance.mjs) 的 `pidAlive(pid)` 原实现只调 `execSync('ps -p <pid> -o command=')` 并吞掉所有异常返回 `false`；虽然实测 `ps -p <pid>` 在当前沙箱有时可通过，但无参数 `ps` 已被 Seatbelt 拦截报 `Operation not permitted`（`EPERM`），一旦受限沙箱连 `ps -p` 也收紧，`pidAlive()` 就会把所有活实例误判为死。

---

## 二、现有技术手段盘点：我们现在有什么，为什么「在，但够不到这个现场」？

仓库已建有一套相当完整的观测与取证基础设施（见 [`docs/guides/run-ops.md`](../../../../docs/guides/run-ops.md) 与 [`probes/README.md`](../../../../probes/README.md)），但它们的覆盖面和这次场景之间存在错位：

| 现有能力 | 位置 | 实际能做什么 | 为什么解决不了「刚启动标签页出事立刻查」 |
|---|---|---|---|
| `/cabinet-diagnostics` | `packages/dsh-smart-assistant/src/host/diagnostics-command.ts` | 在会话内零 Token 查看席位、派单、IFC 污点、`cabinet-host.log` | ① 需人类在**已出事的标签页**手动敲斜杠命令再复制回来；② 当前会话写锁被占（`writer-held`）或前端卡死时连发命令都受阻；③ Agent 对话标签页无法直接调用另一个进程内存态 |
| `cabinet-host.log` | `packages/dsh-smart-assistant/src/host/observability.ts` | 常驻 Cordis exporter（`levels: { default: 2 }`），写 `<DSH_HOME>/logs/cabinet-host.log` | `isCabinetLoggerMessage()` **只放行 `cabinet*` 日志**，丢弃 DSH 核心（`session-controller` / `typert` / `llm`）事件；且本次 `session/writer-held` 连 DSH 核心自己都没有 `ctx.logger.warn` |
| `pnpm diagnose --cabinet` | `probes/diagnose/diagnose-probe.mjs` | 纯离线解码 `.jsonl.zstd`、重建多席/专事拓扑、检测 13 类反模式与日志时间窗 | **纯静态离线**：不查活进程、不查监听端口、不查 `session.lock` 持有者 PID、不查 `server.log`，且对「尚未落盘就失败」的请求完全无感 |
| `debug.overlay.yml` | `tools/dev/overlays/debug.overlay.yml` | 开启 `ui-trajectory`、`experimental-inspector`（`captureFetch: true`）、`session-inspector` | `pnpm start` **默认不挂载**；且它是浏览器端给人按 `Cmd+Shift+.` 看的 UI，**不向磁盘或 HTTP 导出可供 Agent 读取的最近报错/请求环形记录** |
| `probes/cdp/*` | `probes/cdp/cdp-driver.mjs` 等 | 自起无头 Chrome 跑 `preflight` / `shots` / `walk` / `cdp:journeys` | 只能开**全新的隔离 Chrome 实例**；出于浏览器安全边界，无法直接附着到用户手头已打开且未开远程调试端口的日常浏览器标签页 |
| `runtime/state/start/server.log` | `tools/dev/start.sh` | 记录启动期 stdout/stderr | 只有启动时 7 行输出；`app-boot` 结束后启动期 exporter 释放，运行期 HTTP/WS/RPC 拒绝与报错基本不入该日志 |

---

## 三、归因总结：导致「查现场又慢又断链」的 5 个真盲区

1. **沙箱进程探测失明（`instance.mjs` 依赖 `/bin/ps`）**：导致 `pnpm start` 在沙箱里自我破坏单实例保证，反复制造幽灵进程与 `session.lock` 冲突。此外 `tests/checks/dev-instance-cli.test.mjs` 的 `finally` 只清临时 home 目录、不清 `runtime/state/start/instance-dev-*.json`，导致目录堆积数十个过时 test ledger 文件，干扰人工与 Agent 排查。
2. **缺少「活态 dev 实例一键体检」入口**：`pnpm diagnose` 只能看磁盘静态日志，不能一步给出「当前有哪些 node 在跑 `runtime/harness-home`、各自端口与 PID、账本记录是谁、哪些 `session.lock` 正被哪个 PID 占用（以及它对应哪个席位/专事）、最近宿主/服务日志尾部」。刚才 Agent 被迫连续拼了多条 `lsof`/`ls`/`zstd` 临时命令才拼出真相。
3. **浏览器客户端「黑盒」——Toast / 未捕获异常 / API 失败不回传宿主**：当用户在浏览器里遇到弹窗（例如前端 `showCabinetToast`、`CabinetApiError`、React ErrorBoundary、`window.onerror` / `unhandledrejection`，以及 DSH 原生 `InputBar` / `ui-model-selection` 弹窗），这些错误只活在浏览器瞬时状态里。用户切回另一个标签页说「有个弹框报错」时，磁盘和后端没有任何记录。
4. **DSH 核心与插件的运行期报错没有统一黑匣子导出给 Agent**：`cabinet-host.log` 只记 `cabinet:*`；而 DSH 核心 `session/writer-held` 等 RPC 错误既不进 `cabinet-host.log`，也没进入任何可由 HTTP 或文件读取的「最近 N 条运行期异常环形缓冲」。
5. **多标签页/多实例身份不可见**：两个浏览器的标签页标题里（如「私人主理人 — DSH 本地构建」）看不出端口、PID 或实例指纹；旧实例遗留的标签页与新实例标签页在外观上完全一致，人类与 Agent 很容易「你说的是哪个 Tab / 哪个进程」鸡同鸭讲。
