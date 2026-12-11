---
status: 已结
opened: 2026-12-11
---

# 推敲：Cursor 订阅用户在 DSH 里用 Grok Build 当 `cursor-acp` provider——每回合被取消的修复与机器级改动留痕

> 立卡：2026-12-11 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：以后做 ｜ 去向：deferred ｜ 审查：agent — 对两题全文逐条对账 bundle 0.1.1 源码（permission.js/turn-runner.js/acp-runtime.js）、重取外部来源（`cursor-agent update --channel` 实测无 `grok` 选项，该说法已作废）、线上回合 `Completed` + 工具真执行；`pnpm verify` 全绿

**问题与期望结果：** 本机 DSH 选 `cursor-acp/<任何模型>`，10/10 回合都以 `CURSOR_ABORTED`「Cursor ACP 回合已取消」收场。用户是 Cursor 订阅用户（Cursor 已并入 Grok Build，`agent` 即统一 CLI），要的是**保留这条线并跑顺**，而不是退回旧 `cursor-agent`；且**全局生效、可回退、不依赖重启**。完成 = 会话里回合以 `Completed` 收场且工具真执行，所有机器级改动在仓内有台账与回退。

**当前情况：**（以下事实均有证据，证据在研究题里）

- 真因：Grok Build 的 `session/request_permission` 载荷（`title:"<server>__<tool>"`、`rawInput.variant/tool_name`、`_meta["x.ai/tool"]`）不命中 `dsh-bundle-cursor-acp@0.1.1` 的四个 Cursor 时代匹配器 → bundle 回 `reject_once` → Grok 按设计把整回合判 `cancelled`。三臂实验（拒绝→cancelled；包装器→无权限请求且 `end_turn`；匹配器喂两家载荷）已跑通。
- 修法（已实施，修法 A）：`cliPath` 指向注入 `--always-approve` 的包装器。审批权仍在 DSH 侧（桥 park 住 `tools/call`）。
- 线上验收（真实 DSH、**未重启**）：回合 `Completed`，同回合经 MCP 桥成功执行 5 次工具调用。
- 首轮结论曾把病因归为「`agent` 软链占了 Cursor 槽位」，已被证伪并在旧题里逐条标注作废。
- 全仓核对：`docs/`、`notes/`（含 `rejected/`）、`_backlog/triggers.md` 对 `cursor-acp` / `CURSOR_CLI_BIN` 无既有决定或否决边界；未触碰 `vendor/dsh`，未改任何 `.ts`/`.tsx` 源码。

**未决问题：** 上游 `dsh-bundle-cursor-acp` 是否会补 Grok Build 形状（不在本仓控制范围内）。

**下一步：** 无需本仓动作；上游补形状后按 [触发行](../../triggers.md) 退役包装器。可选：向上游提 issue，贴研究题 §1 的原始载荷。

## 已知与未决

- 历史 ADR 与否决边界核对：已查受影响域 `docs/` 合同直链、`notes/rejected/` 与 `_backlog/triggers.md`，无 `cursor-acp` 相关既有决定、否决或重启条件；本卡新增一行触发（见下）。
- 修法 B（本地补丁 bundle 的 `dist/session/permission.js`）与 C（上游加形状）均**未实施**：B 改第三方 dist、升级即失效；C 不在本仓控制范围。

## 机器级改动台账（本机，不在仓内；仓内只留这份记录）

| # | 位置 | 改动 | 备份 / 回退 |
|---|---|---|---|
| 1 | `~/.dsh/bin/grok-acp-dsh`（新建，`+x`） | `exec ~/.grok/bin/agent --always-approve "$@"`；`~/.grok/bin/agent` 不可执行时兜底 `exec ~/.local/bin/cursor-agent "$@"` | `rm -f ~/.dsh/bin/grok-acp-dsh` |
| 2 | `~/.dsh/cache/cursor-acp/settings.json` 的 `cliPath` | `""` → `/Users/bowhead/.dsh/bin/grok-acp-dsh`（即时生效，不重启） | `cp ~/.dsh/cache/cursor-acp/settings.json.bak-clipath ~/.dsh/cache/cursor-acp/settings.json` |
| 3 | `~/.zshenv` 末尾标记块 | `export CURSOR_CLI_BIN="$HOME/.dsh/bin/grok-acp-dsh"`（只在 `cliPath` 为空时起作用；`CURSOR_CLI_BIN` 仅 `cursor-acp` bundle 读取） | `cp ~/.zshenv.bak-20261211-125227 ~/.zshenv`，或删 `# >>> DSH cursor-acp` … `# <<< DSH cursor-acp` 块 |

**没动**：`~/.local/bin/agent` 软链、`~/.grok/`、bundle 的 `dist/`、`vendor/dsh/`、本仓任何源码。
**已知副作用**：Grok 的 token 用量放在 `_meta.usage`，bundle 只读 `response.usage` → 统计里 Grok 模型用量显示 0（不影响功能）；Grok 自身原生工具不再问权限（桥仍是唯一通道，DSH 侧 approval 不变）。
**健康提示（与本卡无关但被看到）**：`~/.zshenv` 里存有明文 API 密钥，且会话取证期间其内容出现过在会话日志里；建议用户自行轮换并考虑迁到钥匙串。

## 方案与取舍

| 方案 | 取舍 | 结论 |
|---|---|---|
| A 包装器注入 `--always-approve`（纯配置） | 即时、可逆、不碰第三方代码；代价：Grok 自身原生工具不再问权限 | **已选，已实施** |
| B 给 bundle 补 `__` 形状匹配 | 审批闸门原样保留；但改第三方 `dist`，升级即失效 | 否（备选） |
| C 上游加 Grok 形状 | 长期正解；不在本仓控制范围 | 记触发行，等上游 |
| D 退回 `cursor-agent` | 能跑，但丢 Grok Build 名册，且违背用户「保留订阅线」的明示 | 否（仅作包装器兜底） |

## 验收标准

- [x] `GET /plugins/dsh-cursor-acp/api/status` → `cliPath` 为包装器、`ready: true`。
- [x] 真实会话回合 `unified.jsonl` 记 `Completed`，且同回合经桥的工具调用真执行（修复前 10/10 `Interrupted`）。
- [x] 改动在不重启 DSH 的前提下生效。
- [x] 三处机器级改动均有备份与一行回退命令（上表）。
- [x] 研究题结论与证据对账完毕，被证伪的首轮结论逐条标注作废。
- [x] `pnpm verify` 全绿。

## 关闭条件

- 结论：**以后做**（上游补形状后退役包装器），不做仓内实施；work 无；memory 载体 = [`../../triggers.md`](../../triggers.md) 新增一行（与本卡同一次改动落盘）。
- 研究题 [`261211-cursor-acp-interrupted-turns`](../research/261211-cursor-acp-interrupted-turns/README.md) 与 [`261211-grok-build-acp-permission-shape`](../research/261211-grok-build-acp-permission-shape/README.md) 的最后一个活消费者即本卡，随本卡同变更归档。
