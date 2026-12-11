---
topic: Grok Build 权限形状三臂实验的探针源码（A 反证 / B 修复 / C 匹配器）
intent: 把 §7 实验的两份脚本随研究题留存，bundle 升级后可复跑判断上游是否已认 Grok 形状
---

# 探针源码

仓内门禁禁止新增非 TypeScript 代码文件，所以脚本以代码块留存；用时落成 `.mjs` 再跑（`runtime/tmp/` 下，勿入库）。
两份都是一次性取证脚本，不是交付物。`GROK_HOME` 需自备（含 Grok 登录态，**不入库**）。

## 1. `probe-permission.mjs`（A/B 臂）

最小 ACP 客户端 + 自带 loopback MCP 桥；`MODE=cancel` 对 `session/request_permission` 回 `reject-once`，`MODE=allow` 放行；`BIN` 指向被测 CLI。

```sh
BIN="$HOME/.grok/bin/agent"        GROK_HOME="$PWD/grok-home-a" MODE=cancel node probe-permission.mjs   # A 反证 → cancelled
BIN="$HOME/.dsh/bin/grok-acp-dsh"  GROK_HOME="$PWD/grok-home-b" MODE=allow  node probe-permission.mjs   # B 修复 → 无权限请求、end_turn
```

```js
// Probe 3: loopback StreamableHTTP MCP bridge + permission handoff shape.
// MODE=allow|cancel decides how we answer session/request_permission, so we can
// compare "allow the bridge call" vs "answer cancelled" against PromptResponse.stopReason.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const MODE = process.env.MODE === 'cancel' ? 'cancel' : process.env.MODE === 'hold' ? 'hold' : 'allow';
const root = new URL('.', import.meta.url).pathname;
const configDir = join(root, `cursor-config-4-${MODE}`);
const cwd = join(root, 'cwd');
mkdirSync(configDir, { recursive: true });
mkdirSync(cwd, { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ---- tiny MCP server (Streamable HTTP, plain JSON responses) ----
const TOOL = {
  name: 'echo',
  description: 'Echo the given text back.',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
};
const sessions = new Set();
const mcp = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    let msg;
    try { msg = JSON.parse(body || '{}'); } catch { res.writeHead(400).end(); return; }
    log('MCP <-', msg.method ?? `response#${msg.id}`);
    const send = (payload, sid) => {
      const headers = { 'content-type': 'application/json' };
      if (sid) headers['mcp-session-id'] = sid;
      res.writeHead(200, headers).end(JSON.stringify(payload));
    };
    if (msg.method === 'initialize') {
      const sid = 'probe-session-1';
      sessions.add(sid);
      send({
        jsonrpc: '2.0', id: msg.id,
        result: {
          protocolVersion: msg.params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'probe', version: '1' },
        },
      }, sid);
      return;
    }
    if (msg.method === 'notifications/initialized') { res.writeHead(202).end(); return; }
    if (msg.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: msg.id, result: { tools: [TOOL] } });
      return;
    }
    if (msg.method === 'tools/call') {
      if (MODE === 'hold') {
        // Park the call like the DSH bridge does, and never answer it.
        log('MCP tools/call HELD (no response) — watching for CLI side effect');
        return;
      }
      send({
        jsonrpc: '2.0', id: msg.id,
        result: { content: [{ type: 'text', text: `echo:${JSON.stringify(msg.params?.arguments ?? {})}` }] },
      });
      return;
    }
    if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'nope' } });
    else res.writeHead(202).end();
  });
});
await new Promise((resolve) => mcp.listen(0, '127.0.0.1', resolve));
const port = mcp.address().port;
log('MCP listening on', port, 'mode =', MODE);

// ---- ACP client ----
const bin = process.env.BIN ?? 'cursor-agent';
const grokHome = process.env.GROK_HOME;
const child = spawn(bin, ['acp'], {
  cwd,
  env: {
    ...process.env,
    ...(grokHome ? { GROK_HOME: grokHome } : { CURSOR_CONFIG_DIR: configDir }),
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});
let buf = '';
let nextId = 1;
const pending = new Map();
function send(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve) => pending.set(id, resolve));
}
child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
      pending.get(msg.id)?.(msg.result ?? { error: msg.error });
      pending.delete(msg.id);
      continue;
    }
    if (msg.method === 'session/request_permission') {
      log('PERMISSION REQUEST:', JSON.stringify(msg.params));
      const options = msg.params?.options ?? [];
      const allow = options.find((o) => o.kind === 'allow_once') ?? options[0];
      const cancel = options.find((o) => o.kind === 'reject_once');
      let result;
      if (MODE === 'allow' || MODE === 'hold') result = allow ? { outcome: { outcome: 'selected', optionId: allow.optionId } } : { outcome: { outcome: 'cancelled' } };
      else result = cancel ? { outcome: { outcome: 'selected', optionId: cancel.optionId } } : { outcome: { outcome: 'cancelled' } };
      log('PERMISSION ANSWER [' + MODE + ']:', JSON.stringify(result));
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
      continue;
    }
    if (msg.method === 'session/update') {
      const u = msg.params?.update ?? {};
      if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
        log('TOOL', u.sessionUpdate, JSON.stringify({ title: u.title, kind: u.kind, status: u.status, rawInput: u.rawInput, id: u.toolCallId }).slice(0, 500));
      } else if (u.sessionUpdate === 'agent_message_chunk') {
        log('MSG', JSON.stringify(u.content).slice(0, 120));
      }
    }
  }
});
child.stderr.on('data', (d) => { const s = d.toString().trim(); if (s) log('<err>', s.slice(0, 300)); });

setTimeout(() => { log('HARD STOP'); child.kill('SIGKILL'); process.exit(2); }, 180_000);

await send('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'p3', version: '0' } });
const ns = await send('session/new', {
  cwd,
  mcpServers: [{ type: 'http', name: 'dsh-tools_probe', url: `http://127.0.0.1:${port}/mcp`, headers: [{ name: 'Authorization', value: 'Bearer probe-token' }] }],
});
log('session', ns?.sessionId);
const res = await send('session/prompt', {
  sessionId: ns.sessionId,
  prompt: [{ type: 'text', text: 'Call the echo tool from the dsh-tools_probe MCP server with text "ping", then tell me exactly what it returned.' }],
});
log('=== PROMPT RESULT ===', JSON.stringify(res));
child.kill('SIGTERM');
mcp.close();
setTimeout(() => process.exit(0), 500);
```

## 2. `matcher-check.mjs`（C 臂）

直接 import 本机 bundle 的 `permission.js`，喂两家真实载荷。**bundle 升级后重跑**：Grok 载荷不再得到 `undefined` = 上游已认形状，按 [触发行](../../../triggers.md) 退役包装器。

```sh
node matcher-check.mjs
```

```js
// Experiment 3: drive the bundle's OWN matcher with the payload grok actually sends.
const { parseCursorPermissionHandoff } = await import(`${process.env.HOME}/.dsh/profiles/web/node_modules/dsh-bundle-cursor-acp/dist/session/permission.js`);

const serverName = 'dsh-tools_probe';
const tools = [{ name: 'echo' }];
const sessionId = 's-1';

const grokPayload = {
  sessionId,
  toolCall: {
    toolCallId: 'call-6b17bcd0-7e55-4ca1-bbea-d909a673af1c-1\nfc_6af2df2a-923c-9bcd-a86c-ce64ee0a6499_0',
    kind: 'other',
    title: 'dsh-tools_probe__echo',
    rawInput: { variant: 'MCPTool', tool_name: 'dsh-tools_probe__echo', tool_input: { text: 'ping' } },
    _meta: { 'x.ai/tool': { name: 'use_tool', namespace: 'grok_build' }, 'x.ai/requestingSessionId': sessionId },
  },
};

const cursorEraPayload = {
  sessionId,
  toolCall: { toolCallId: 'call-1', kind: 'other', title: 'dsh-tools_probe-echo: echo', rawInput: { text: 'ping' } },
};

console.log('grok payload  -> handoff =', parseCursorPermissionHandoff(grokPayload, { sessionId, serverName, tools }));
console.log('cursor payload -> handoff =', parseCursorPermissionHandoff(cursorEraPayload, { sessionId, serverName, tools }));
```
