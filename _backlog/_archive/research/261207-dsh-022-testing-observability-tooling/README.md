---
status: 已定性
opened: 2026-12-07
---

# DSH 0.2.2 测试、探针、日志与端到端工具借鉴调研：盘点现有手段与上游可复用能力

> 状态：已定性 ｜ 立题：2026-12-07
> 问题：升级至 `vendor/dsh` `dsh-v0.2.2-rc.5`（`9c2670d3bc`）后，上游新增或演进了哪些测试底座、探针、静态检测、端到端（含浏览器/WebSocket/HMR/前缀代理）、日志与运行期侦测手段？对照本仓（`dsh-smart-assistant` V2）现有四平面验证与排障体系，哪些值得借鉴引入、如何分层落地，以及哪些应基于本仓宪法明确拒用？
> 历史消费者：[261207-dsh-022-native-qa-tooling-adoption.md](../../settled_issues/261207-dsh-022-native-qa-tooling-adoption.md)（已结收口卡）
> 产出的卡：[261207-dsh-022-native-qa-tooling-adoption.md](../../settled_issues/261207-dsh-022-native-qa-tooling-adoption.md)
> 结论：经三轮逐层收敛（全量盘点 → `BUG-445..463` 侦探深挖 → `BUG-095..463` 历史逃逸与零摩擦实测），确立并全量落地最顺手的 DSH 0.2.2 原生 QA 4 件套（活态侦测 5 处直连、CDP 反假绿/焦点环裁切/子路径反代与固定推进时钟、产物态全客户端真壳组装 `assembled-web-boot.spec.ts`、宿主 `dsh-base` 3 护栏/混沌/反 `UNKNOWN_TOOL` 投毒/`createConfigProjector` Schema 投影 + 并入 Gate 2/8 的 2 条 TS AST 守卫）；现态文档已同步至 `docs/testing.md` 与 `docs/policy.md`，所有机械门禁、全量测试与实机 CDP 实跑全绿，原样归档。
> 归档：2026-12-07

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261207-dsh-022-tooling-gap-and-adoption-study.md](261207-dsh-022-tooling-gap-and-adoption-study.md) | 本仓现有手段盘点、`vendor/dsh`（`0.2.2-rc.5`）六大工具域逐项深挖、差距对照、P0/P1/P2 借鉴路线与明确不借鉴边界 | 2026-12-07 |
| [261207-detective-qa-deep-dive-top7-weapons.md](261207-detective-qa-deep-dive-top7-weapons.md) | 二轮侦探 QA 深挖：从 `BUG-445..463` 真实逃逸簇与 2 处现役观测盲洞反推，经减法比选提炼出 `vendor/dsh` 最优 7 件原生武器、Prove-it-Red 证明与三刀落地序 | 2026-12-07 |
| [261207-historical-escape-to-dsh022-landing-blueprint.md](261207-historical-escape-to-dsh022-landing-blueprint.md) | 三轮收敛蓝图：拉通 `BUG-095..463`（跨 0.2.1→0.2.2）全历史逃逸账本 + 本仓真实构建/Vitest 零摩擦可行性实测，再做减法收敛为最顺手的 4 件套并精确落位到 `tools/`、`probes/`、`tests/`、`checks/` | 2026-12-07 |
