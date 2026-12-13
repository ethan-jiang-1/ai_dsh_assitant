# `_backlog/_archive/`

本目录存放 V2 纪元已离开活跃区的工单、缺陷与调研归档（子目录区分有结论、叫停、已修与待修），按 **L0 / L1 / L2** 三层物理代谢保持常驻有界体量：

- **L0（工作树热窗）**：`fixed_bugs/` 留最新 60 张、`settled_issues/` 留最新 30 张、`research/` 留归档后 30 天内（另加活引用自动置顶卡），`suspended_bugs/` 与 `suspended_issues/` 豁免 GC。各子池 `README.md` 仅列当前在盘文件。
- **L1（机读冷账本）**：[`ledger.json`](ledger.json) 记录已出树区间、BUG 编号单调水位线与切分 `epochs[].parentSha`（日常校验与 `pnpm backlog:history -- --list` 仅读本文件，浅克隆可用）。
- **L2（按需 Git 还原）**：已出树条目从工作树移除并封存于 Git 历史，随时执行 `pnpm backlog:history <id>` 按需还原原文；超限时执行 `pnpm backlog:gc`（加 `--apply` 落盘）进行分池代谢。

历史冻结归档默认不展开阅读，除修复归档位移导致的相对断链与 GC 索引同步外不改动冻结正文。
