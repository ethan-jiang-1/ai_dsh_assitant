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
