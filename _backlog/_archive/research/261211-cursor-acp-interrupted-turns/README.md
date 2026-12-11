---
status: 已定性
opened: 2026-12-11
---

# Cursor ACP 每回合被取消（CURSOR_ABORTED）：取证——驱动的是 Grok Build、取消来自 agent 端（「槽位被占」这条病因已被证伪）

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：本机 DSH 用 `cursor-acp` provider 时，几乎每个 turn 都在模型刚开始/正要发工具调用时被取消（`CURSOR_ABORTED`「Cursor ACP 回合已取消」）。到底是协议、桥、权限、prompt 还是环境的问题？怎么修、怎么复核？
> 历史消费者：本机 DSH 日用 profile 的 `cursor-acp` 配置（`~/.dsh/cache/cursor-acp/`）· 本次 dev 观测研究 [`261211-dev-only-experimental-plugins`](../../../research/261211-dev-only-experimental-plugins/README.md)（同一批「dev 环境到底哪里错了」的取证）
> 产出的卡：[261211-grok-build-cursor-acp-wrapper](../../settled_issues/261211-grok-build-cursor-acp-wrapper.md)
> 结论：**已被 [`261211-grok-build-acp-permission-shape`](../261211-grok-build-acp-permission-shape/README.md) 部分证伪。**仍成立：`cursor-acp` bundle 实际驱动的是 Grok Build（`~/.local/bin/agent` → `~/.grok/bin/agent`，grok 2.0.15）；`CURSOR_ABORTED` 只来自 agent 端 `stopReason:"cancelled"`（Grok 记 `outcome:"Interrupted"`），不是 DSH 先掐的；`cursor-agent`（2026.12.10）同套探针全绿。**已证伪**：①「`agent` 软链占了 Cursor 的槽位所以出错」——Grok Build 是 Cursor 订阅用户的正路，不是装错；②「把 CLI 指回 `cursor-agent`、重启 DSH」作为首选修法——真因是 Grok 的 `session/request_permission` 载荷形状与 bundle 的 Cursor 时代匹配器不一致，bundle 因此回 `reject_once`，Grok 按设计把整回合判 `cancelled`；③「必须重启 DSH」——改 `cliPath` 后下一条请求即被新进程接走。实际修法与线上验收见新题。
> 归档：2026-12-11

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-cursor-acp-interrupted-turns.md](261211-cursor-acp-interrupted-turns.md) | 七条证据链、修法五步、复核口径、探针脚本位置 | 2026-12-11 |
