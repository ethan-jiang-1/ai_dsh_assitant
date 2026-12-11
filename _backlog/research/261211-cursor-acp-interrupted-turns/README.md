---
status: 已定性
opened: 2026-12-11
---

# Cursor ACP 每回合被取消（CURSOR_ABORTED）：真凶是 `agent` 软链把 Grok Build 塞进了 Cursor 的槽位

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：本机 DSH 用 `cursor-acp` provider 时，几乎每个 turn 都在模型刚开始/正要发工具调用时被取消（`CURSOR_ABORTED`「Cursor ACP 回合已取消」）。到底是协议、桥、权限、prompt 还是环境的问题？怎么修、怎么复核？
> 消费者：本机 DSH 日用 profile 的 `cursor-acp` 配置（`~/.dsh/cache/cursor-acp/`）· 本次 dev 观测研究 [`261211-dev-only-experimental-plugins`](../261211-dev-only-experimental-plugins/README.md)（同一批「dev 环境到底哪里错了」的取证）
> 产出的卡：—
> 结论：`cursor-acp` bundle 实际驱动的是 **Grok Build CLI**——`~/.local/bin/agent` 是指向 `~/.grok/bin/agent`（grok 2.0.15）的软链，而 bundle 的 PATH 扫描顺序是 `['agent','cursor-agent']`，于是必然先撞上 grok。Grok 的 ACP 把每个回合 settle 成 `Interrupted`（`failure: None`），协议层回 `stopReason: "cancelled"`，bundle 映射成 `CURSOR_ABORTED`。真正的 Cursor CLI（`cursor-agent` 2026.12.10）在本机用同一套探针跑基本问答、并发会话、loopback MCP 桥全绿（`end_turn`）。修法：把 CLI 路径指到 `cursor-agent`、重启 DSH、清一次会话映射，再从真 Cursor 名册重选模型。**后续更正（同日）**：`agent` → Grok Build 是 Cursor 订阅用户的正确终点，不是装错；回合被取消的协议层真因（Grok 的权限载荷形状与 bundle 的 Cursor 时代匹配器不一致）与「保留 Cursor 订阅跑顺」的修法见 [`261211-grok-build-acp-permission-shape`](../261211-grok-build-acp-permission-shape/README.md)。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-cursor-acp-interrupted-turns.md](261211-cursor-acp-interrupted-turns.md) | 七条证据链、修法五步、复核口径、探针脚本位置 | 2026-12-11 |
