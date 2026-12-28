---
name: report-bug
description: 本仓「报 bug」的唯一含义——在 `_backlog/bugs/` 建一张 `BUG-<编号>` 卡（十进制整数号，999 之后照常进四位），而不是在对话里描述，也不是往 runtime/tmp 写一份报告。当发现缺陷、被要求「报 bug」「登记问题」「列问题清单」「先别修，记下来」，或在审计与复盘中确认了任何这次不修的缺陷时使用。
whenToUse: 发现缺陷且这次不修，或被要求报 bug / 登记 / 列清单时。当场修掉的缺陷不建卡。
---

# 报 bug = 建卡

**「报 bug」在本仓只有一个意思：`_backlog/bugs/` 里多一张 `BUG-<编号>-<slug>.md`，并在 [`_backlog/bugs/README.md`](../../../_backlog/bugs/README.md) 活跃清单里多一行。** 对话总结和 `runtime/tmp/` 报告都不算报 bug。

格式、状态机与授权边界唯一权威在 [`_backlog/bugs/README.md`](../../../_backlog/bugs/README.md) 与 [`_backlog/AGENTS.md`](../../../_backlog/AGENTS.md)。

## 一键开卡（优先走脚本，勿手改索引）

```sh
pnpm backlog:open-bug -- --severity P1 --source audit --classes M4,M8 --slug short-kebab --title "一句话标题"
```

脚本自动只读校核 `Next BUG ID` 与 `_backlog/_archive/ledger.json` 水位线（绝不改 `ledger.json`）、校验 `classes:` 非空且已注册、以独占 `wx` 写入合规骨架并原子更新 `_backlog/bugs/README.md`（支持 `--dry-run`）。

随后补全卡内实证节（`## 抓法` / `## 最早可拦截层`（`source: e2e` 必填）/ `## 现象与现场证据`（没跑过的不写）/ `## 根因` / `## 复现` / `## 修复方案（候选）`），跑 `pnpm verify:fast` 并自查卡内相对链接。

## 最容易错的判断

1. **开卡停在 `排查中`**，不是 `修复就绪`——翻到 `修复就绪`（需根因实证 + 选定修法 + 非空五轴 `## 修好定义`）即自带 P1/P2 修复授权；被要求「先报不修」时留候选方案即可。
2. **当场修掉的不建卡**；一条独立根因一张卡；严重级闭集只有 `P0` / `P1` / `P2`（严禁自造 `P3`）。
3. **没有用户点名，不从卡清单自行开工**。

## Done when

- [ ] `_backlog/bugs/BUG-<编号>-<slug>.md` 与 `_backlog/bugs/README.md` 活跃清单已同步新增（优先经 `pnpm backlog:open-bug`）。
- [ ] 卡停在 `排查中`、严重级在 `P0`/`P1`/`P2` 闭集内、`classes:` 已注册，且未改 `_backlog/_archive/ledger.json`。
- [ ] `pnpm verify:fast` 通过且卡内相对链接有效；仅写了实际验证过的现场证据。
