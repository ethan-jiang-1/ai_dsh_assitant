---
topic: Grok Build（原 Cursor CLI）在 DSH 里 turn 被 cancelled 的协议层根因与可落地修法
intent: 给出可复现的形状对照（Cursor 时代 vs Grok Build）、三条修法的取舍、以及「修好了怎么看出来」的复核口径
---

# Grok Build ACP 权限形状 vs Cursor 时代匹配器

## 0. 背景事实（外部来源）

- Cursor 于 2026-08 被收购、2026-11-30 更名 Grok Build，桌面端与终端统一；老 Cursor 账号与订阅延续，终端 TUI 命令是 `grok`（[animaapp 说明](https://animaapp.com/blog/zh-tw/agentic-zh-tw/what-is-grok-build-zh-tw/)、[devhints cheatsheet](https://devhints.io/grok-build)）。
- Cursor CLI 迁移到统一 CLI 的官方动作就是 `cursor-agent update --channel grok`（[cheatsheet](https://devhints.io/grok-build)）。
- 计费上 Cursor 与 Grok 归到同一张 X Subscription 账单/共享池（[docs.x.ai](https://docs.x.ai/x-subscription/grok-bot)）。

也就是说：本机 `~/.local/bin/agent -> ~/.grok/bin/agent`（grok 2.0.15）**不是装错，是正确终点**；`cursor-agent`（2026.12.10）是仍在的旧入口。

## 1. 根因：同一个「问权限」，两家给的东西不一样

bundle 的判定入口是 `dist/session/permission.js` 的 `parseCursorPermissionHandoff()`，它只认四种形状：

| # | bundle 接受的形状 | 代码判据 |
|---|---|---|
| 1 | `title = "<server>-<tool>: <tool>"` | `title.startsWith(`${serverName}-`)` |
| 2 | `title = "<server>: <tool>"` | `title.startsWith(`${serverName}:`)` |
| 3 | `rawInput.providerIdentifier === serverName && rawInput.toolName ∈ tools` | 逐字段相等 |
| 4 | `_meta.mcp.server === serverName && _meta.mcp.tool ∈ tools` 或 `name` 以 `mcp_<server>_` 开头 | 逐字段相等 / 前缀 |
| 附 | `title` 命中 `<routerTool>`（`BRIDGE_ROUTER_TOOL_NAME`）时直接放行 | 路由工具专用 |

Grok Build 2026.12.10 实测（本机探针，`dsh-tools_probe` 作 server、`echo` 作工具）发来的是：

```json
{
  "sessionId": "1601feda-…",
  "toolCall": {
    "toolCallId": "call-6b17bcd0-…-1\nfc_6af2df2a-…_0",
    "kind": "other",
    "title": "dsh-tools_probe__echo",
    "rawInput": { "variant": "MCPTool", "tool_name": "dsh-tools_probe__echo", "tool_input": { "text": "ping" } },
    "_meta": {
      "x.ai/tool": { "version": 1, "name": "use_tool", "kind": "use_tool", "namespace": "grok_build", "label": "Use Tool", "read_only": false },
      "x.ai/requestingSessionId": "1601feda-…"
    }
  },
  "options": [
    { "optionId": "always-allow", "kind": "allow_always" },
    { "optionId": "allow-once", "kind": "allow_once" },
    { "optionId": "reject-once", "kind": "reject_once" }
  ],
  "_meta": { "approvalId": "3b4d15af-…:host:1" }
}
```

对照四条判据，**一条都不命中**：

- `title` 是 `<server>__<tool>`（**双下划线**），不是 `<server>-<tool>: <tool>`，也不是 `<server>: <tool>`；
- `rawInput` 用的是 `variant` / `tool_name` / `tool_input`，没有 `providerIdentifier`；
- `_meta` 是 `x.ai/tool`，没有 `mcp`；
- 载荷里根本没有 `toolCall.name` 字段，`mcp_<server>_<tool>` 前缀判据也无从命起。

于是 `parseCursorPermissionHandoff()` 返回 `undefined` → 走「原生工具」分支 → 挑 `reject_once` 回给 Grok。而 Grok 的设计是：**权限请求被拒 = 整回合 `cancelled`**（同症外部记录：[openagents#10092](https://github.com/OpenAgentsInc/openagents/issues/10092)，原话是 host 用 reject_once 回答后 turn 以 ACP `stop_reason:"cancelled"` 结束）。这就精确解释了「模型刚把话说完、正要调工具，整回合就死」的现象。

三条补充证据：

1. `~/.grok/logs/unified.jsonl` 每次失败都记 `agent-host live turn settled … "outcome":"Interrupted","failure":"None"` —— 是 agent 端自己收回合；
2. 探针把 `options` 里的 `allow-once` 回给 Grok 后，`tools/call` 立刻到达 MCP server，回填后 `end_turn` —— 说明桥、协议、工具路由全是好的，只差这一个判定；
3. Grok 的工具其实是**两级**：先 `search_tool`（`rawInput.variant: "SearchTool"`，不需要权限、直接执行），再 `use_tool`（`rawInput.variant: "MCPTool"`，**需要权限**）。DSH 每回合都死在第二级。

## 2. 三条修法

### 2.1 修法 A（推荐，纯配置）：`--always-approve` 包装器

Grok 官方对 SDK/自动化场景的建议就是「起会话就 always-approve」（[agent-mode 文档](https://github.com/xAI-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/15-agent-mode.md)：`grok agent --always-approve stdio`，或 `session/new` 带 `_meta: { yoloMode: true }`）。bundle 没有传 `_meta` 的口子，但它的 `cliPath` 可以是任意可执行文件，所以用一个包装器把 flag 塞进去：

```sh
#!/bin/sh
# 保存为可执行文件，例如 ~/.dsh/bin/grok-acp-dsh
exec "$HOME/.grok/bin/agent" --always-approve "$@"
```

然后在「设置 → Cursor ACP → CLI 路径」填这个包装器的绝对路径（落盘 `~/.dsh/cache/cursor-acp/settings.json` 的 `cliPath`）。

**本机已验证**：包装器 + 同一条 MCP 桥 prompt，探针日志里 `session/request_permission` **一条都没有**，`tools/call` 直达，最终 `{"stopReason":"end_turn"}`。

为什么这条在架构上也说得通：Grok 侧的审批本来就是冗余的——真正的审批发生在 DSH 侧（桥把 `tools/call` park 住，DSH 按自己的 approval policy 放行/拒绝，再 `settleCall` 回填）。把 Grok 侧的审批关掉，不会绕过 DSH 的任何一道闸门。

代价（必须知道）：Grok 自己的原生工具（Read/Write/Shell）也不再问了。缓解事实有三条：bundle 给 Grok 的是隔离的空 `cwd`、`initialize` 不声明客户端 `fs`/`terminal`、prompt 里带着 `<dsh-tool-policy>` 明令只用桥工具。要更严一点可以把 `agentMode` 调成 `ask`（只读），代价是 Grok 侧的可写原生工具彻底关闭。

### 2.2 修法 B（最精准，但要守升级）：给匹配器补一条形状

在 `dist/session/permission.js` 的 `matchCursorTitle()` 前面加一条：

```js
// Grok Build: `<serverName>__<toolName>`
const grokPrefix = `${serverName}__`;
if (trimmed.startsWith(grokPrefix)) {
  const tool = trimmed.slice(grokPrefix.length);
  if (hasAllowedTool(tool, tools)) return tool;
}
```

再在 `parseCursorPermissionHandoff()` 里补一条 `rawInput.tool_name` 前缀判据即可（`rawInput.tool_name === `${context.serverName}__${rawInput.variant === 'MCPTool' ? name : ''}`` 一类的等价写法）。

优点：审批闸门原样保留，只放行本会话桥工具；缺点：改的是 `~/.dsh/profiles/web/node_modules/` 里的第三方 dist，bundle 一升级就没了，必须配一个「升级后重打」的脚本。**不建议作为长期方案**。

### 2.3 修法 C（长期正解）：上游加 Grok Build 支持

`dsh-bundle-cursor-acp` 0.1.1 的 `docs/claims.md` 基线是 Cursor CLI `2026.12.02`，整份断言台账都是 Cursor 时代测的；Grok Build 统一化之后，至少有三处要跟：权限载荷形状（本篇）、`_meta.usage` 用量字段（见 §3.1）、以及模型名册的命名差异。提 issue/PR 时把本篇 §1 的原始载荷贴上去即可，作者只需要加一个形状分支。

## 3. 两个附带副作用（修好之后仍会看到的）

### 3.1 用量统计会缺

Grok 的 `session/prompt` 响应把用量藏在 `_meta` 里（`_meta.usage.inputTokens/outputTokens/cachedReadTokens/reasoningTokens/modelCalls/...`），而 bundle 的 `extractTokenUsage()` 只读顶层 `response.usage` → DSH 侧拿不到 token 统计，Statistics 里 Grok 模型的用量会显示为 0。不影响功能，但别拿它判断「有没有跑」。

### 3.2 `toolCallId` 里带字面换行

两家 CLI 都一样：`"call-6b17bcd0-…-1\nfc_6af2df2a-…_0"`。bundle 用同一个字符串双向对账（桥 `pending` / `settleCall`），所以目前不出事；但任何要把它写进单行文本、URL、日志键的下游都要小心。

## 4. 复核口径（三步全过才算跑顺）

1. **进程层**：`GET /plugins/dsh-cursor-acp/api/status` → `cliPath` 指向包装器、`cliVersion` 仍应是 grok 2.0.x（这是对的，别期待 `2026.12.10`）。
2. **回合层**：发一个「用工具读一个文件」的请求 → 会话日志出现 `tool-call` 块并继续到 `turn/end`，`reason.kind` 不是 `error`；`~/.grok/logs/unified.jsonl` 不再新增 `"outcome":"Interrupted"`。
3. **审批层**：DSH 侧仍会按 `approval policy` 询问/放行；Grok 侧不再出现权限请求（探针或 `unified.jsonl` 里的 `request_permission` 记录消失）。

## 5. 未做 / 边界

- **没有改用户环境**：包装器没有落盘（`~/.dsh`、`~/.local/bin` 都在本会话可写范围之外），`settings.json` 未动；本篇只交出可复制的命令与内容。
- **没有给 bundle 打补丁**：修法 B 只是备选，未实施。
- **没测 `session/new` 的 `_meta.yoloMode`**：bundle 不传该字段，除非改代码，否则走不到；包装器已经是等价且更省事的做法。
- **旧入口仍可用**：`cursor-agent`（2026.12.10）走同一账号，探针全绿；如果哪天更想用 Cursor 自带 variant 名册（`claude-opus-5-thinking-high` 一类）而不是 Grok 名册，把 `cliPath` 指回 `cursor-agent` 即可，但那是另一条产品线，不是「Cursor 订阅迁到 Grok Build」这条路。

## 6. 本机已实施的改动与回退（2026-12-11，修法 A）

### 6.1 改了什么（两处，都在 DSH 侧，不动 grok 安装）

| # | 位置 | 内容 | 作用域 |
|---|---|---|---|
| 1 | `~/.dsh/bin/grok-acp-dsh`（新建，`chmod +x`） | `exec "$HOME/.grok/bin/agent" --always-approve "$@"`；`~/.grok/bin/agent` 不可执行时兜底 `exec "$HOME/.local/bin/cursor-agent" "$@"` | 单个文件；被谁调用谁生效 |
| 2 | `~/.dsh/cache/cursor-acp/settings.json` 的 `cliPath` | 从 `""` 改为 `/Users/bowhead/.dsh/bin/grok-acp-dsh`；同目录留备份 `settings.json.bak-clipath` | 这个 DSH_HOME 下所有 profile（`cache/cursor-acp/` 由 DSH_HOME 决定，不随 profile 变） |
| 3 | `~/.zshenv` 尾部标记块 | `export CURSOR_CLI_BIN="$HOME/.dsh/bin/grok-acp-dsh"`；备份 `~/.zshenv.bak-20261211-125227` | 所有从 shell 启动、且 `cliPath` 为空的 DSH 实例（任意 home / 任意项目）——这是「全局」那一层 |

为什么两层都要：`settings.json` 是**这个 DSH home** 的事实源，读写即时生效（`overlayStoredConfig` 每次读字段都重新读文件）；`CURSOR_CLI_BIN` 是**进程环境**的事实源，优先于 PATH 扫描、但只在进程启动时读一次。两层叠加后：已跑的实例靠 #2 立即生效，以后任何实例（含新 profile、别的 home）靠 #3 生效。

### 6.2 为什么不用重启 DSH

`AcpRuntimePool.acquire()` 每次取链路都把 `cliKey`（= `config.cliPath.trim()`）与存活的 runtime 比对，不等就 `#retireRuntime` 并重新 `#launch`（`dist/runtime/acp-runtime.js:47-57`），`#launch` 里 `ensureCursorCli({cliPath: config.cliPath})`。所以**下一条请求到来时**旧 grok 进程被退役、新进程按包装器拉起，无需重启。

### 6.3 回退（任选一层，全部可逆）

```sh
# ① 只回退 provider 指向：回到「PATH 里的裸 agent、无 always-approve」= 今天上午的状态
cp ~/.dsh/cache/cursor-acp/settings.json.bak-clipath ~/.dsh/cache/cursor-acp/settings.json

# ② 回退全局环境变量
cp ~/.zshenv.bak-20261211-125227 ~/.zshenv        # 或手删 <<< DSH cursor-acp >>> 标记块

# ③ 彻底清掉包装器
rm -f ~/.dsh/bin/grok-acp-dsh
```

②之后要重开终端（或重启 DSH）才生效；①是即时的。三层互不依赖，可以只退一层。

### 6.4 风险清单（改之前就该想的）

| 风险 | 兜底 |
|---|---|
| 包装器写错 → provider 起不来 | 包装器自检 `grok --version` 通过；`/api/status` 的 `cliInstalled` 直接反映；`ensureCursorCli` 会抛「配置的 Cursor CLI 路径不可用」而不是静默 |
| `~/.grok/bin/agent` 不存在/被移除 | 包装器内已兜底到 `cursor-agent`（行为等同未修复前，可诊断不炸） |
| grok 侧审批被关闭 → 原生工具不问就执行 | 桥仍是唯一工具通道：`initialize` 不声明 `fs`/`terminal`、cwd 是隔离空目录、prompt 带 `<dsh-tool-policy>`；DSH 侧 approval policy 不变 |
| `settings.json` 被面板回写覆盖 | 面板保存是整体写回，`cliPath` 会被读出来再写回；万一被清空，`CURSOR_CLI_BIN` 兜住 |
| 以后 grok 改了权限形状（比如又换前缀） | 本修法与形状无关（根本不发权限请求），不受影响；受影响的是修法 B |
| 忘了自己改过什么 | 本节 + `~/.zshenv` 标记块注释 + `settings.json.bak-clipath` 三处自述 |

### 6.5 生效与复核

- **生效时机**：下一条 `cursor-acp` 请求（模型请求/标题生成）到达时。
- **复核三步**：`/api/status` 的 `cliPath` 已是包装器 → 会话日志里该轮出现 `tool-call` 且 `turn/end` 不是 error → `~/.grok/logs/unified.jsonl` 不再新增 `"outcome":"Interrupted"`。

## 7. 实验（2026-12-11，三臂对照，全部本机真机）

目的：把「拒绝权限 → cancelled」这条因果链在本机跑出来，并证明**已安装的包装器**能打断它。

| 臂 | 条件 | 结果 |
|---|---|---|
| A 反证 | `~/.grok/bin/agent acp`（无 flag）+ 私有 MCP 桥 + 对 `session/request_permission` 回 `reject-once` | 权限请求 `title = "dsh-tools_probe__echo"` → 回 `{"outcome":"selected","optionId":"reject-once"}` → `{"stopReason":"cancelled"}`，且 Grok 自己给出 `"cancellationCategory":"PermissionRejected"`、`"cancellationContext":{"tool_name":"mcp:dsh-tools_probe__echo","reason":"User rejected the execution"}` |
| B 修复 | `~/.dsh/bin/grok-acp-dsh`（**已安装的那个包装器**）+ 同一桥、同一 prompt | **没有任何 `session/request_permission`**；`use_tool` 直达 MCP `tools/call`，探针回填 `echo:{"text":"ping"}` 后 `{"stopReason":"end_turn"}` |
| C 匹配器 | 直接 import `dist/session/permission.js` 的 `parseCursorPermissionHandoff()`，喂两家的真实载荷 | Grok 载荷（`title:"<server>__<tool>"`、`rawInput.variant/tool_name`、`_meta["x.ai/tool"]`）→ `undefined`；Cursor 时代载荷（`title:"<server>-<tool>: <tool>"`）→ `{toolName:"echo"}` |

结论：A 臂拿到的 `stopReason:"cancelled"` 与线上会话日志里的 `CURSOR_ABORTED` 是同一事件的上下游；C 臂证明拒绝发生在 bundle 自己的判定里（不是桥、不是协议）；B 臂用的是**落到 `~/.dsh/bin/` 的那份包装器本体**，证明修复可用。

仍未由本实验覆盖的唯一环节：**正在运行的 DSH 实例把下一条请求派给新进程**。代码层已核（`AcpRuntimePool.acquire()` 比对 `cliKey` → `#retireRuntime` → `#launch` → `ensureCursorCli({cliPath})`），但需要一条真实的 `cursor-acp` 会话来落最后一步证据。

### 复跑方式

```sh
cd runtime/tmp/scratch/cursor-acp-probe
# A 反证
BIN="$HOME/.grok/bin/agent" GROK_HOME="$PWD/grok-home-a" MODE=cancel node probe5.mjs
# B 修复
BIN="$HOME/.dsh/bin/grok-acp-dsh" GROK_HOME="$PWD/grok-home-b" MODE=allow node probe5.mjs
# C 匹配器
node matcher-check.mjs
```
