---
topic: 跨并行开发插件的「开发对话 Tab ↔ 运行态插件 Tab」通用约定与工具先行蓝图
intent: 把单仓排障需求升维为适合 4 个并行 DSH 插件的统一约定与可优先落地的通用定位工具
---

# 跨并行插件的「开发对话 ↔ 运行态插件」通用约定与工具先行蓝图

> 核心判断：机器上并行开发 **4 个 DSH 插件**（从 `lsof` 可实证同机多个仓各自持有隔离 `runtime/harness-home` 与独立端口，而日常 `:3080` 宿主里同时开着 4 个开发对话 Tab）。因此，正确的解法不是在本仓写死一次性调试脚本，而是**先定义一套跨插件仓通用的轻量约定，并做出通用定位工具；再拿这套工具回到今天这起 `session.lock` 故障现场把问题彻底收掉。**

---

## 一、双端拓扑：为什么必须靠「约定」而不是猜

并行开发 4 个插件时，真实运行拓扑天然分成两半：

| 端 | 物理载体 | 特点与痛点 |
|---|---|---|
| **开发对话端（左 Tab）** | 日用宿主（如 `127.0.0.1:3080`，`~/.dsh`）里打开的 4 个 Agent 会话 | 每个 Agent 只能看见自己工作区（`repoRoot`），看不见用户手头另一个浏览器 Tab 的内存态与报错弹窗 |
| **运行态插件端（右 Tab）** | 各插件仓通过 `pnpm start` 起的独立 `dsh web`（`--port 0` 随机端口 + `<repo>/runtime/harness-home`） | 4 个插件同时跑着 4+ 个进程和 4+ 个本地 Tab，端口随机、标题相似（`… — DSH 本地构建`），一旦发生未落盘报错（锁冲突、前端 Toast、RPC 拒绝、白屏），用户切回左 Tab 一问，Agent 根本不知道先查哪一个、更看不到右 Tab 刚发生了什么 |

---

## 二、先做出来的通用约定与工具（三件套，零改动 `vendor/dsh`）

这套约定完全立在「各插件仓自己的 `tools/dev/` + 一个可跨仓复用的轻量 dev-only 侧挂插件/脚本」之上，不碰只读 `vendor/dsh`：

### 约定 1 · 工作区锚定的实例账本（Instance Identity Contract）

每个插件仓把「当前工作区启动的运行态实例」以统一 JSON Schema 落到固定相对路径（例如 `<repo>/runtime/state/dev-instances.json` 或保留现有 `runtime/state/start/instance-<profile>-<tag>.json` 并统一必备字段）：

- 必填身份字段：`repoRoot`、`pluginName`、`profile`、`dshHome`、`pid`、`port`、`url`（含 token，只由本机工具读、对外输出脱敏）、`startedAt`。
- **沙箱安全判活铁律**：绝不单靠 `/bin/ps`（受限沙箱会 `EPERM` 假阴性）；必须用「`process.kill(pid, 0)` + 轻量 HTTP 探活 / `lsof` 打开工作区句柄校验」，并在每次启动新实例前清理同 `dshHome` 的残留持锁进程。
- **收益**：在哪个插件仓的对话里，Agent 默认只认当前 `repoRoot` 下的运行态实例，**绝不和另外 3 个并行开发的插件串台**。

### 约定 2 · 通用开发态「黑匣子」侧挂契约（Dev Runtime Blackbox Contract）

因为 4 个插件都跑在同一个 Cordis + `dsh web` 底座上，可以做成一个**独立、零业务依赖、4 仓共用的 dev-only 侧挂小包 / overlay**（只在 `pnpm start` 开发态通过 `--patch` 挂载，绝不进各插件发布包）：

1. **Client 侧轻量探针（Browser Tab → Host）**：
   - 自动捕获：`window.error`、`unhandledrejection`、非 2xx `fetch`（含 `/api/*` 与 插件路由）、以及原生/插件 Toast 与 `role="alert"` 弹窗文本变化（通过极薄 `MutationObserver` 捕获诸如 `"当前会话已被占用"` 这类 `vendor/dsh` 原生弹框，无需改上游代码）；
   - 记录当前浏览器焦点上下文：当前 `location.pathname` / URL 里的 `sessionId`、页面标题、时间戳；
   - 通过 `sendBeacon` / `fetch('/api/dev-diag/event')` 异步推给当前端口的宿主，静默容错。
2. **Host 侧黑匣子环形缓冲 + 落盘（`<DSH_HOME>/logs/dev-blackbox.jsonl`）**：
   - 汇聚三路信号：① 上述浏览器上报事件；② Cordis logger 的 `WARN`/`ERROR`（dev 模式下不再把非插件前缀的核心错误全过滤掉）；③ 运行期常见 RPC/锁异常痕迹；
   - 暴露一个纯本地鉴权只读端点 `GET /api/dev-diag/snapshot`（返回：当前进程 PID/端口/启动时间、当前打开的活跃 Session ID 列表、最近 N 条客户端/服务端事件）。
3. **Tab 身份可视约定（Dev Tab Badge / Title Tag）**：
   - dev 侧挂脚本在浏览器 `document.title` 前或角落加上极轻的 `[<pluginName> :<port>]` 标记（例：`[assistant :65532] 私人主理人`），人和截图一眼能辨识「这是哪一个插件的哪一个实例」。

### 约定 3 · 跨仓通用的「现场一瞬查」CLI 工具与 Agent Skill（`dev-tab-probe`）

把探测端做成一个**与具体插件业务解耦的通用 CLI**（先在本仓跑通，再抽成 4 仓共用的小工具 + 一个全局/共享 Agent Skill，例如 `inspect-running-plugin`）：

执行一条命令（如 `pnpm dev:inspect` 或 `node <shared-tool>/inspect.mjs --repo . [--json]`），1 秒内完成 5 件事并输出结构化现场报告：

1. **活实例与幽灵进程对照**：列出所有打开了本仓 `dshHome` 的 `node` 进程（PID、监听端口、启动时间），并与实例账本对比——**有未登记活进程立刻标红预警**。
2. **会话锁（`session.lock`）实时归属表**：对 `dshHome/sessions/**/session.lock` 查持锁 PID，并连同 `projcache` 里的会话标题、`mtime` 一起列出来；如果持锁 PID ≠ 当前账本 PID，直接标出 **`LOCK CONTENTION`**。
3. **活体黑匣子快照**：用账本里的 URL + token 拉一次 `GET /api/dev-diag/snapshot`（拉不到时自动读 `<DSH_HOME>/logs/dev-blackbox.jsonl` 与 `server.log` 尾部），直接看见用户在右 Tab 刚才点进了哪个 `sessionId`、触发了什么弹窗/报错、几秒前发过什么请求。
4. **近期会话摘要解码**：对最近 N 分钟活跃的 `session.*.jsonl.zstd` 解出最后几轮标题、用户发言与末尾事件（含是否 0 轮 / 是否断尾）。
5. **可选的插件语义插件钩子（Adapter Hook）**：如果目标仓库提供了可选映射脚本（如本仓把 `sessionId` 翻译成 `chief / 私人主理人` 或 `matter: 太太的 BBQ Party`），工具自动附加上业务标签；没有也能 100% 通用工作。

---

## 三、先做工具，再回到现在这起故障现场的闭环路径

按用户要求「先做出通用工具，再具体回到当前故障现场」，推荐的实施次序非常清晰：

### 第一步：先做出最小可用的通用现场定位工具（MVP，零入侵任何插件核心）

1. **先做「外部观测 + 沙箱活态探测」核心**（不依赖先改 4 个插件的源码就能立刻用）：
   - 通用 `dev-inspect` CLI：扫描当前仓 `dshHome` 活进程、监听端口、实例账本偏差、`session.lock` 持锁 PID、最近会话与日志尾部；
   - 修复 `tools/dev/instance.mjs` + `start.sh` 在沙箱 `/bin/ps` `EPERM` 下的失明问题，把这套沙箱安全探测逻辑直接沉淀进通用发现协议。
2. **再做通用的 dev-only 黑匣子侧挂模块**（`debug.overlay` / `dev-diag` 插件）：
   - 挂上后无需改动业务插件代码，即可让右 Tab 的 Toast/弹窗、JS 报错、失败请求、当前 `sessionId` 与 `[plugin :port]` 标题自动可读；
   - 4 个并行插件仓只需各自在 `tools/dev/` 挂载同一份 dev overlay 与 `dev-inspect` 脚本即可全部对齐。

### 第二步：回到当前故障现场（验证与彻底收口）

用刚做出的通用工具直接跑一遍当前现场，应当能一行不差地自动给出以下结论并完成清理/验证：

1. **验证当前现场**：工具一键报告——本仓 `runtime/harness-home` 上同时活着 **PID `85389`（`:56997`，账本外幽灵）** 与 **PID `8869`（`:65532`，当前账本实例）**；`85389` 占着主理人会话 `session-05ca59d4` 的 `session.lock`；因此用户在 `:65532` 右 Tab 点进「私人主理人」发送消息时，请求在写盘前被 `session/writer-held` 拒绝，草稿留在前端、弹窗不落盘、会话文件停在 0 轮 490B。
2. **修好本仓启停与清理现场**：修复 `instance.mjs` / `start.sh` 锁清理后，收掉双旧进程并重新 `pnpm start` 起出干净单实例；再用黑匣子验证一旦人为制造 `session/writer-held` 或前端 Toast，在左 Tab 的 Agent 能否一条命令 1 秒钟内直接读到右 Tab 的现场与报错原文。
