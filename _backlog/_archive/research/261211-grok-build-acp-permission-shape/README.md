---
status: 已定性
opened: 2026-12-11
---

# Grok Build（原 Cursor）当 DSH provider 跑顺：权限载荷形状变了，不是二进制指错

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：本机是 Cursor 订阅用户，Cursor 已并入 Grok Build（统一 `agent` CLI，grok 2.0.15，账号与订阅保留）。DSH 的 `cursor-acp` provider 驱动它时，几乎每回合在「模型要发工具调用」时以 `stopReason:"cancelled"` 收场。到底是哪一层坏了，怎么在保留 Cursor 订阅的前提下把它跑顺？
> 历史消费者：本机 DSH 日用 profile 的 `cursor-acp` 配置（`~/.dsh/cache/cursor-acp/`）· 前序取证 [`261211-cursor-acp-interrupted-turns`](../261211-cursor-acp-interrupted-turns/README.md)（结论只到「不是 Cursor」，本篇补上「为什么会被取消」）
> 产出的卡：[261211-grok-build-cursor-acp-wrapper](../../settled_issues/261211-grok-build-cursor-acp-wrapper.md)
> 结论：`agent` 指向 Grok Build **是对的**（`cursor-agent update --channel grok` 就是 Cursor 用户的迁移路径，同一账号、同一订阅）。真因在协议层：Grok 对私有 MCP 桥工具发 `session/request_permission` 时，`title = "<serverName>__<toolName>"`、`rawInput = {variant:"MCPTool", tool_name, tool_input}`、`_meta = {"x.ai/tool": …}`；bundle 只认 Cursor 时代的四种形状（`<server>-<tool>: <tool>`、`providerIdentifier+toolName`、`_meta.mcp`、`mcp_<server>_<tool>`），于是把每一个桥工具请求都当「原生工具」拒绝，Grok 收到 `reject_once` 就按设计把整回合判成 `cancelled`。修法：让 Grok 不产生权限请求——经 `cliPath` 指向一个注入 `--always-approve` 的包装器（本机已探针验证：无 permission、`tools/call` 直达、`end_turn`），审批权仍完整留在 DSH 侧；长期解是上游把 `__` 形状加进匹配器。
> 归档：2026-12-11

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-grok-build-acp-permission-shape.md](261211-grok-build-acp-permission-shape.md) | 形状对照表、三个修法（配置/本地补丁/上游）、验证口径、两个附带副作用 | 2026-12-11 |
| [261211-grok-permission-probes.md](261211-grok-permission-probes.md) | 三臂实验的探针源码（A/B 的 ACP 客户端 + 桥、C 的匹配器复跑脚本）；bundle 升级后据此复核 | 2026-12-11 |
