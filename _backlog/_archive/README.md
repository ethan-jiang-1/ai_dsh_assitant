# `_backlog/_archive/`

> **规矩、禁令与操作手册见 [`AGENTS.md`](AGENTS.md)**（手删归档卡与手改 `ledger.json` 均被禁止；研究设计见 [Backlog 归档三层代谢](../../notes/implemented/process/2026-12-13-backlog-archive-metabolism.md)）。

本目录存放 V2 纪元已离开活跃区的工单、缺陷与调研归档，按 **L0（有界热窗）/ L1（机读冷账本）/ L2（Git 历史按需直达）** 保持工作树常驻有界体量：

| 位置 | 放什么 | 热窗 / GC 规则 |
|---|---|---|
| [`fixed_bugs/`](fixed_bugs/README.md) | 已修缺陷卡（`status: 已修`） | L0 留最新 **60** 张 + 活引用置顶；其余出树记入 `ledger.json` |
| [`settled_issues/`](settled_issues/README.md) | 已结问题与收口卡（`status: 已结`） | L0 留最新 **30** 张 + 活引用置顶；其余出树记入 `ledger.json` |
| [`research/`](research/README.md) | 已定性且无活跃消费者研究专题 | L0 留归档后 **30** 天内 + 活引用置顶；仅 `--include-research` 出树 |
| [`suspended_bugs/`](suspended_bugs/README.md) | 查明未修 / 叫停 / 非缺陷（`status: 待修`） | **永久豁免 GC** |
| [`suspended_issues/`](suspended_issues/README.md) | 用户叫停问题卡（`status: 叫停`） | **永久豁免 GC** |
| [`ledger.json`](ledger.json) | L1 机读冷账本（`watermark` / `prunedIds` / `epochs`） | 由 `pnpm backlog:gc -- --apply` 原子更新，**禁止手改** |

## 常用入口

```sh
pnpm backlog:history -- --list      # 仅读 L1：查看 watermark、各 epoch 与冷研究摘要
pnpm backlog:history <BUG-id|slug>  # 查卡原文：在盘直接返回 L0，已出树自动从 L2 Git 历史还原
pnpm backlog:gc                     # 巡检热窗与出树计划（默认 dry-run，加 --apply 落盘）
```

历史冻结归档默认不展开阅读，除修复归档位移导致的相对断链与 GC 索引同步外不改动冻结正文。
