---
status: 已定性
opened: 2026-12-07
---

# DSH 0.2.2 QA 与端到端工具链二轮补漏调研：一轮后逃逸复盘与高杠杆原生能力借鉴

> 状态：已定性 ｜ 立题：2026-12-07
> 问题：继一轮 QA 工具链升级（`684e279` + `eaa4b0e`）落地后，本仓仍接连出现 25 个一轮后逃逸缺陷（`BUG-464..488`，含 P0 隔离击穿）与多处现役工具链半落地/假绿/盲区。横跨 DSH `0.2.1`→`0.2.2` 全历史端到端逃逸账本，钉住的 `vendor/dsh`（`dsh-v0.2.2-rc.5` @ `9c2670d3bc`）还有哪些**特别好用、特别通畅、插上就能挡漏**的原生测试、探针、检测、端到端与日志侦测能力可以借鉴落进 `tests/`、`probes/`、`tools/`、`checks/`？
> 历史消费者：[261207-dsh-022-qa-round2-hardening.md](../../settled_issues/261207-dsh-022-qa-round2-hardening.md)（已结收口卡）
> 产出的卡：[261207-dsh-022-qa-round2-hardening.md](../../settled_issues/261207-dsh-022-qa-round2-hardening.md)
> 结论：完成一轮后逃逸（`BUG-464..488`）与现役工具链 6 处盲洞验尸并提炼「精准补漏 5 件套」，已随收口卡 4 个切片全量落地：门禁止漏 + 4 条静态守卫 + Vitest 代理/模型隔离、`assembled-web-boot` 与 `bundlePatchPaths` 上游表面闭集雷达、CDP 单核收口 + `/dsh/` 反代 + 3× WS 断线恢复 + `en-US`/`dark` 与跨面板走查 + `withPageStyle` 负控、真 HTTP `WebServer`+`RMW 409` 矩阵 + `baseGuards` 默认化与 `.jsonl.zstd` 冷恢复 + 4 条 Rung-5 剧本、活态黑盒增强与 `checks/eval` 修复；`pnpm check`（573/573 + 17/17 门禁）、`pnpm probe:gates`（18/18）、`pnpm cdp:journeys`（12/12）、`pnpm walk:dirty`、`pnpm eval -- --mode replay`（31/31）与 `--mode noop`（0/31）全数实跑通过，零碰 `vendor/dsh`，原样归档。
> 归档：2026-12-07

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261207-dsh-022-round2-escape-and-delta.md](261207-dsh-022-round2-escape-and-delta.md) | 盘点一轮 `684e279`/`eaa4b0e` 之后仍逃逸的 `BUG-464..488` 与跨 `0.2.1→0.2.2` 历史逃逸账本、揭露现役工具链半落地/盲区实证，并从 `vendor/dsh` `0.2.2-rc.5` 提炼「精准补漏 5 件套」、分目录落点与明确不借边界 | 2026-12-07 |
