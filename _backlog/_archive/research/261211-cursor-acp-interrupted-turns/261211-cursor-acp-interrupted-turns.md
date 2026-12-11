---
topic: cursor-acp provider 每回合 CURSOR_ABORTED 的根因取证——二进制槽位被 Grok Build 占用
intent: 用可复现的证据把「谁取消了回合」钉死，并给出改配置即可验证的修复路径与复核口径
---

# Cursor ACP 回合被取消：根因取证

> **后续更正（同日，已证伪部分见下）**：§1 的证据（1.1–1.6）仍然成立——它们证明「驱动的是 Grok Build、取消来自 agent 端」。
> 但本篇**据此推出的病因与修法是错的**，真因见 [`../261211-grok-build-acp-permission-shape/`](../261211-grok-build-acp-permission-shape/README.md)：`session/request_permission` 载荷形状变化。
> 逐条作废清单（正文保留原话，加删除线或标注，不擦历史）：
> 1. 「槽位被 grok 占用 = 病因」→ 错。Grok Build 是 Cursor 订阅用户的正路；
> 2. §1.7 末句「问题不在 bundle 的协议实现」→ 错。问题恰在 bundle 的权限匹配器；
> 3. §2「五步修法」→ 降级为**可选回退**；其中「重启 DSH」不需要；
> 4. §3 第一条「结构性隐患 = 两个同名 CLI」→ 只剩「先看 `/api/status`」这条诊断习惯成立；
> 5. §5「无论如何都不该让它接管 Cursor 的槽位」→ 错。

## 0. 现象

DSH 会话里选 `cursor-acp/<任何模型>`，每个 turn 的表现都是：先吐出一点思考或文本，随即整回合终止，会话日志写

```json
{"type":"turn/end","data":{"turn":1,"reason":{"kind":"error","error":{"message":"Cursor ACP 回合已取消","code":"CURSOR_ABORTED"}}}}
```

用户侧感受就是「怎么做都有问题」：换模型、加 Continue、重开都无效。

## 1. 证据链（按强度排序，逐条可复核）

### 1.1 DSH 会话日志：10/10 turn 同一种死法

会话 `~/.dsh/sessions/--Users-bowhead-ai_dsh_assitant--/session-358a97cf-.../session.v4.jsonl.zstd`（`zstd -dc` 后可读）：

- turn 1（`cursor-acp/claude-opus-5-5`）：reasoning → text → `finish: aborted`；
- turn 4（`gemini-4-neon`）、turn 7（`gpt-6.2-astra`）、turn 9/10（`muse-wonder-1.0`）同构；
- turn 8：0 输出直接 `finish: aborted`。

**共同点**：中止都发生在模型「已经把话说清楚、下一步要发工具调用」的瞬间。所有被中止的 turn 都**没有**任何 `tool-call` 块落地——说明工具桥还没收到 `tools/call` 就被掐了。

### 1.2 这段文案只有一个来源

`dsh-bundle-cursor-acp@0.1.1` 的 `dist/session/turn-runner.js:183`：

```js
if (stopReason === 'cancelled') {
    this.#aborted = true;
    this.#failure ??= { code: CURSOR_TURN_ERROR.ABORTED, message: 'Cursor ACP 回合已取消' };
}
```

而 bundle **自己**发 cancel 时走的是 `abort(reason)` → `#fail({code, message: reason})`，文案会是调用方的 reason（DSH 侧取消时是 `'请求已取消'` 或信号原因）。所以：**这句文案只可能来自 agent 端的 `stopReason: "cancelled"`，不是 DSH 先掐的**。

### 1.3 活体接口自证：它跑的是 grok

`GET http://127.0.0.1:3080/plugins/dsh-cursor-acp/api/status`：

```json
{"providerId":"cursor-acp","cliInstalled":true,
 "cliVersion":"grok 2.0.15 (f5c6f2a85b5a, public 1.0.106) [unified]",
 "cliPath":"/Users/bowhead/.local/bin/agent","ready":true,"catalogCount":57,
 "agentMode":"agent"}
```

`cliVersion` 直接写着 **grok**。

### 1.4 槽位被占：`agent` 软链

```text
~/.local/bin/agent        -> /Users/bowhead/.grok/bin/agent          # grok 2.0.15
~/.local/bin/cursor-agent -> ~/.local/share/cursor-agent/versions/2026.12.10-878bda3/cursor-agent
```

bundle 的 CLI 解析顺序（`dist/runtime/binary.js:133`）：

```js
const names = platform === 'win32' ? ['agent.exe','cursor-agent.exe'] : ['agent','cursor-agent'];
```

同名优先 → 只要 `~/.local/bin` 在 PATH 里、里面有个叫 `agent` 的可执行文件，Cursor 就永远轮不到。

优先级顺序（同文件 `resolveCursorCli`）：`settings.cliPath` → `CURSOR_CLI_BIN` → PATH 扫描 → 官方默认安装路径。本机 `~/.dsh/cache/cursor-acp/settings.json` 里 `cliPath: ""`，所以走的是 PATH 扫描。

### 1.5 模型名对不上：名册是 grok 的

bundle 的名册 `~/.dsh/cache/cursor-acp/catalog.json`（57 个）里有 `muse-wonder-1.0`、`gemini-4-neon`、`claude-opus-5-5`、`grok-4.7`、`composer-2.5`…

而真 Cursor CLI 给出的是另一套 variant id：

```text
$ cursor-agent models
auto - Auto (current, default)
gpt-5.3-codex-low - Codex 5.3 Low
claude-opus-5-thinking-high - Claude Opus 5 1M Thinking
claude-fable-5-thinking-high - Claude Fable 5 1M Thinking (NO ZDR)
...
```

`cursor-agent models` 里没有 `muse-wonder-1.0`，也没有 `gemini-4-neon`。本会话用的是 `cursor-acp/muse-wonder-1.0` —— 这个模型只存在于 grok 名册里。

### 1.6 Grok 自己的日志给了判词

`~/.grok/logs/unified.jsonl`（`src: grok-pager`, `ver: 2.0.15`），失败窗口里每一条都是同一句：

```json
{"msg":"agent-host live turn settled","ctx":{"turn_id":"f3e67cab-...","prompt_id":"Some(\"8a70189d-...\")","outcome":"Interrupted","failure":"None"}}
```

`outcome: "Interrupted"` → ACP 层 `stopReason: "cancelled"`。10 次失败 = 10 条 Interrupted，一一对齐。

同目录 `~/.grok/sessions/%2Fvar%2Ffolders%2F...%2Fcursor-acp-run-25799-1796963153398-czkngt%2Fempty-workspace/prompt_history.jsonl` ——**grok 把 bundle 的临时工作目录 `cursor-acp-run-25799-<ts>/empty-workspace` 当自己的会话目录记了下来**，且里面存的就是 bundle 注入的 `<dsh-tool-policy>` / `<dsh-tool-signatures>` 提示词。这是「bundle 真的在跟 grok 说话」最硬的物证。

### 1.7 对照组：真 Cursor CLI 全绿

用最小 stdio ACP 探针（脚本见 §4）打真 `cursor-agent`：

| 场景 | 结果 |
|---|---|
| initialize → `session/new` → `session/prompt`（「Reply with exactly: OK」） | `{"stopReason":"end_turn"}` |
| 同进程两个 session 并发各发一条 prompt | 两条都 `{"stopReason":"end_turn"}` |
| `session/new` 带 loopback StreamableHTTP MCP（`dsh-tools_probe`）+ 要求调用 echo 工具 | 收到 `session/request_permission`，`toolCall.title = "dsh-tools_probe-echo: echo"`、`options` 含 `allow-once/allow-always/reject-once`；回 `allow_once` 后立刻 `tools/call` → 回填 → `{"stopReason":"end_turn"}` |

也就是说：**协议握手、模型名册、MCP 工具桥、权限交接格式、`allow_once` 放行**在真 Cursor 上全部正常。~~问题不在 bundle 的协议实现，而在「它被指向了另一个 agent」。~~ **【已证伪】** 这只说明 bundle 与 *Cursor 时代* 的载荷对得上；它与 *Grok Build* 的载荷对不上（匹配器只认四种 Cursor 时代形状），这才是病因。

> 附带发现（暂未触发，但值得记）：Cursor CLI 2026.12.10 下 `toolCall.toolCallId` 里含**字面换行**：
> `"call-17e8b960-...-1\nfc_5bf393a0-...-0"`。bundle 的 `docs/claims.md` 只对 `title` 格式立过断言（第 4 条，基线 2026.12.02），没记这条；若将来 DSH 侧按 callId 对账，换行可能是个坑。

## 2. 修法（五步，都是配置层，不动代码）——【已降级为可选回退，不再是首选；首选见新题】

1. **把 CLI 指回 Cursor**：设置 → Cursor ACP → CLI 路径填 `/Users/bowhead/.local/bin/cursor-agent`（落盘为 `~/.dsh/cache/cursor-acp/settings.json` 的 `cliPath`）。
   替代方案：启动 DSH 的环境里设 `CURSOR_CLI_BIN=/Users/bowhead/.local/bin/cursor-agent`。
   **不要**为了这个去删 `~/.local/bin/agent` 软链——grok / agy 相关工具链可能靠它。
2. ~~**重启 DSH**：bundle 的进程池里现在全是 grok 子进程，改配置不会热替换已经起来的进程。~~ **【已证伪】** `AcpRuntimePool.acquire()` 每次都比对 `cliKey`，不等就退役旧进程重拉；改 `cliPath` 后下一条请求即生效，无需重启（线上验证见新题 §8）。
3. **清一次会话映射**：`~/.dsh/cache/cursor-acp/sessions.json` 里 `::chat` / `::session-title` 存的 `sessionId` 都是 grok 的会话 id。不清也能跑（`session/load` 失败会降级为冷重放，`dist/session/adapter.js` 的 `#tryLoadSession` 有 catch），但会白等一次失败往返。
4. **从真名册重选模型**：切到 `claude-opus-5-thinking-high` 这类 Cursor variant id；`muse-wonder-1.0` 在 Cursor 里不存在。
5. **复核口径**（三步都过才算修好）：
   - `GET /plugins/dsh-cursor-acp/api/status` → `cliVersion` 变成 `2026.12.10-...`（不再是 `grok 2.0.15`），`cliPath` 是 `cursor-agent`；
   - `GET /plugins/dsh-cursor-acp/api/models`（或设置面板名册）→ 出现 `-thinking-high` 这类 Cursor variant，`grok-4.7`/`muse-wonder` 消失；
   - 发一个「读一个文件」的请求 → 会话日志出现 `tool-call` 块并正常继续到 `turn/end`（`reason.kind` 不是 error），`~/.grok/logs/unified.jsonl` 不再新增 `Interrupted`。

## 3. 为什么这条值得留档（负知识）

- **「装了两个名字一样的 CLI」**（仅作诊断习惯保留；**不再视为病因**，见顶部更正）：Cursor 官方 CLI 与 Grok Build 都把入口叫 `agent`，而第三方 ACP provider 普遍按 `agent` 优先探测。任何「ACP provider 行为诡异、模型名对不上、turn 被莫名取消」的症状，第一件事应该是 `GET /api/status` 看 `cliPath`/`cliVersion`，而不是怀疑 prompt 或工具桥。
- **症状与病因方向相反**（对其一半）：「回合在工具调用前被取消」看起来像权限/桥的问题，实际是 agent 端自己在 settle；bundle 的文案（`Cursor ACP 回合已取消`）诚实地指向 agent 端，这一条当时被忽略了。
- **别用改 bundle 源码的方式绕**：bundle 是 `~/.dsh/profiles/web/node_modules` 里的第三方 dist，打补丁 = 下次升级静默丢失，且会污染「是不是环境问题」的判断。

## 4. 证据脚本（本仓 `runtime/tmp/`，非交付物）

`runtime/tmp/scratch/cursor-acp-probe/`：

| 脚本 | 作用 |
|---|---|
| `probe.mjs` | 最小 ACP 客户端：initialize → session/new → session/prompt，打印全部通知与 `stopReason` |
| `probe2.mjs` | 同进程两个 session、两条重叠 prompt（并发取消假设的对照） |
| `probe3.mjs` | 自带 loopback StreamableHTTP MCP（`echo` 工具）+ 抓 `session/request_permission` 原始载荷；`MODE=allow\|cancel` 对比放行/拒绝 |
| `probe4.mjs` | 同 probe3 但 `MODE=hold`：挂住 `tools/call` 不回，观察 agent 端是否自行取消（60s 内未取消） |
| `probe-grok.mjs` | 同 probe 但 `BIN=~/.local/bin/agent`，用来直连 grok 的 ACP（受 DSH 文件沙箱限制，`session/new` 会因 grok 后台服务 socket 目录不在可写区而失败，故 grok 侧结论以它自己的 `unified.jsonl` 为准） |

## 5. 本次未做 / 边界

- **没有改用户环境**（写本篇时；后续已按新题 §6 改动并留备份）：`~/.dsh/cache/cursor-acp/settings.json`、`sessions.json`、`~/.local/bin/*` 全部只读；修复动作留给用户或后续授权。
- **没有复现 grok 的 Interrupted 细节**：probe-grok 被文件沙箱挡住（grok 要建后台服务 socket），所以「grok 为什么 interrupt」只到「它自己记了 Interrupted」这一层，没有再往里挖。~~（对结论无影响：无论如何都不该让它接管 Cursor 的槽位）~~ **【已证伪】** 恰恰是这一层没挖，才漏掉了真因——后续在新题里用 `GROK_HOME` 隔离绕开了该沙箱限制并抓到了 Grok 的权限载荷。
- **没有升级/降级任何组件**：bundle 仍是 0.1.1，Cursor CLI 仍是 2026.12.10，DSH 仍是 0.2.2-rc.5。bundle 的 `docs/claims.md` 基线是 Cursor CLI 2026.12.02，存在 8 天漂移——修复后若又出怪象，先看这个漂移。
