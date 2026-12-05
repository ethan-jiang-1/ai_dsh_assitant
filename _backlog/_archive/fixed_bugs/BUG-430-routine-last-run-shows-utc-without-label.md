---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-430：「流程规则」的上次运行时间直接截取 UTC ISO 串显示——本地 00:35 显示成 16:35，且无时区标注

> 严重级别：P1（自动化状态谎报：主人按 Asia/Shanghai 判断晨报/周报是否按点跑过，界面显示的却是 UTC，日期与小时都错 8 小时；刚点完「立即试跑」也会显示成凌晨）｜发现：2026-12-05（CDP 实机三方对照：接口 / 浏览器时区 / 卡片文案）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium（`Intl.DateTimeFormat().resolvedOptions().timeZone = Asia/Shanghai`，`new Date().toString() = Sat Dec 05 2026 11:28:31 GMT+0800`）。

1. 「规矩」→「桌台表格离线核验」卡片显示：`上次：2026-11-30 16:35 · 已派发至 财务与数据官`。
2. 同一时刻 `GET /api/cabinet.state` 返回：`lastRunAt: "2026-11-30T16:35:50.021Z"`（UTC）。
3. 本地换算：`2026-12-01 00:35:50 GMT+0800` —— **日期跨天、小时差 8 小时**，界面既未换算也未标 `UTC`。
4. 点「每日晨间简报」的「立即试跑」（本地 11:08）后，卡片显示 `手动试跑… · 12-05 03:08` / `上次：2026-12-05 03:08`，接口为 `2026-12-05T03:08:46.129Z`；再次证明是 UTC 直读。
5. 同一份 routines 数据里 `schedule.timeZone = "Asia/Shanghai"`，说明调度按本地时区执行，展示却用 UTC——用户会误以为晨报在 00:30 跑过或跑错时间。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t40/01-routines.png`（`上次：2026-11-30 16:35`）与 `t39/` 的接口输出（`lastRunAt` 原文 + 浏览器时区）。
- `runtime/tmp/scratch/r2/evidence/C-manage/c09.log` 第 3–17 行（时区/卡片/接口三方对照）、`z1-timestamp-utc.png`、`z4-card-after-failure.png`；`c08.log` 第 343–368 行另一组 `03:06` 数据。

## 根因（读码确认）

[`routines-panel.ts`](../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 第 47 行：

```ts
r.lastRunAt ? `${tr('上次：', 'Last: ', lang)}${r.lastRunAt.slice(0, 16).replace('T', ' ')}...`
```

`lastRunAt` 是 UTC ISO 串，代码只做字符串切片，没有 `new Date(...).toLocaleString()` 或 `Intl.DateTimeFormat`，也没有追加 `UTC` 标注。同一面板的 `lastTrigger.at.slice(5, 16)`（第 54 行附近）同样直读 UTC。调度侧（`schedule.timeZone: Asia/Shanghai`）与展示侧不一致。

## 复现

1. 打开「规矩」面板。
2. 读任一带 `lastRunAt` 的卡片（如「桌台表格离线核验」）：显示 `2026-11-30 16:35`。
3. 对照 `/api/cabinet.state` 的 `lastRunAt`（`...T16:35:50.021Z`）与浏览器本地时区（Asia/Shanghai → 次日 00:35）。
4. 或点任一「立即试跑」，看卡片时间与本地当前时间相差 8 小时。

## 修复方案（候选，未选定）

- 方案 A：展示统一走 `Intl.DateTimeFormat(locale, { timeZone: <browser>, ... })`，输出本地时间；若确实要显示 UTC，则显式追加 `UTC` 后缀。（代价：改一处格式化函数，需覆盖 `lastTrigger.at` 与英文文案。）
- 方案 B：在数据层就把 `lastRunAt` 归一成本地时区字符串再下发。（代价：服务端依赖宿主时区，跨时区用户会再错一次，不推荐。）
- 方案 C：同时展示「本地时间（时区缩写）」与 tooltip 的原始 UTC 串。（代价：信息更全，但卡片更拥挤；可作为 A 的叠加。）

## 修复方案（选定）

采用方案 A + C 的叠加：

1. 新增纯格式化函数 `fmtLocalDateTime(iso)`：按浏览器本地时区输出 `YYYY-MM-DD HH:mm`，无法解析时回退原串。
2. 「流程规则」卡片的 `lastRunAt` 与 `lastTrigger.at` 全部改走该函数；时间元素的 `title` 保留原始 UTC ISO，便于对账。
3. 回归测试覆盖纯函数与卡片渲染两处，断言界面不再出现 UTC 切片。

## 修好定义

1. `lastRunAt: 2026-11-30T16:35:50.021Z` 在 Asia/Shanghai 浏览器显示为 `2026-12-01 00:35`，与本地时间一致。
2. 所有 routine 时间（`lastRunAt` 与触发记录 `at`）统一使用本地时间；没有残留的 `slice(0,16)` 直读。
3. 时间元素带 `title`，内容为原始 UTC ISO 串。
4. 回归测试先红后绿，且在非 UTC 与 UTC 环境下均通过（断言由本地 Date 计算）。

## 验收证据

- `pnpm test:spec -- action-board-and-native-ux`：新增 `fmtLocalDateTime` 本地换算断言与「流程规则卡片显示本地时间、不再出现 UTC 切片」渲染断言；原始 UTC ISO 保留在 `title`。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
