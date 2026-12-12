---
status: 已结
opened: 2026-12-12
---

# 二次体检残留：把升级冒烟并入 CI 地板，并披露 Chrome 前置

> 立卡：2026-12-12 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 三片落地，地板 3m11s 全绿

**问题与期望结果：** 首轮整改后 12 维全绿，但二次复评发现三处「绿着仍薄」：①「升级不破坏数据」只有本地 opt-in 的 `pnpm upgrade-smoke`（16.4s，全绿），不在 CI 阻塞地板内；②CDP 预检与 `check:ci` 的旅程强依赖本机 Chrome/Edge，唯一逃生口 `DSH_PROBE_CHROME` 在入口文档零记载；③CI job 标题仍写 “Typecheck, Tests, Verify & Pack Parity”，与现在的职责不符。

**当前情况：** `check:ci` 已真跑 2m56s 全绿；`upgrade-smoke` 单独真跑 16.4s 全绿（旧包→新包→移除→重装→Settings 选择→清理六步均断言数据完好）。

**未决问题：** 无。

**下一步：** 把 `upgrade-smoke` 接进 `check:ci`，补 Chrome 前置文档，改 CI job 名，重跑整条地板。

## 已知与未决

- ADR 三步找法：本轮只动脚本编排与入口文档，沿用 261212 首轮卡的核对结论；不新增门禁、不改 `vendor/dsh`、不引包。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| T1 | `check:ci` 追加 `upgrade-smoke`，commands.md 同步 | 已落地 | `pnpm check:ci` 3m11s 全绿，尾部 `upgrade-smoke: passed`（旧包→升级→移除→重装→Settings→清理六步） |
| T2 | README 披露 Chrome/Edge 前置与 `DSH_PROBE_CHROME` 逃生口 | 已落地 | `README.md` 快速开始 blockquote 新增一行 |
| T3 | CI job 名与职责对齐 | 已落地 | `ci.yml` job 名改为 `CI floor (…)`，注释补 upgrade/uninstall |

## 验收标准

- [x] `pnpm check:ci` 真跑全绿（3m11s），且新链含 `upgrade-smoke`。
- [x] README 快速开始能一句话找到「没有 Chrome 怎么办」。
- [x] `pnpm verify` 17 门禁全绿。
