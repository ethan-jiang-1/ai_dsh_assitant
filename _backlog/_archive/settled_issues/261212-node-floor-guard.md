---
status: 已结
opened: 2026-12-12
---

# 把 Node 22 从仓里彻底赶出去：安装与启动即拒绝，并锁死版本声明

> 立卡：2026-12-12 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 四片落地，17 门禁 + 176 checks 全绿

**问题与期望结果：** 仓里已无 Node 22 的配置（`.nvmrc`=24、两份 `engines.node >=24.9.0`、两条 workflow 均 pin 24、`tsconfig` target `es2024`），但**只有门禁在拦**：Node 22 上 `pnpm install` 照常成功，`pnpm start` 会一路跑到 prepare/build 才给出误导性失败；推送时 pre-push 的 Gate 6 才报红（本轮 tag/push 自己踩过一次）。期望：环境不达标时在**最早入口**（install / start / prepare / setup）就 fail loud，且版本声明不许再被改回 22。

**当前情况：** 唯一权威是 `package.json` 的 `engines.node`；`bootstrap.mjs` 已对安装器做同款拒绝；Gate 6 `nodeRuntimeProblems` 只校验**正在运行的** Node。

**未决问题：** 无。

**下一步：** 加三处机械约束 + 一条声明一致性单测。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| N1 | `preinstall` 在安装期拒绝低于下界的 Node | 已落地 | 真 v22.23.5 → `Node 22.23.5 is below this repo floor (>=24.9.0). Run nvm use first.` exit=1；v24 → exit=0 |
| N2 | `tools/dev/env.sh` 在 source 时拒绝（覆盖 `pnpm start` → prepare/setup） | 已落地 | 真 v22 → `✗ Node 22.23.5 is below this repo floor (>=24.9.0)` exit=1；v24 → 正常导出 |
| N3 | `tests/checks/node-floor.test.ts`：`.nvmrc` / 两份 engines / 两条 workflow 四类声明一致性 + 负控 | 已落地 | `test:checks` 176/176（21 文件）；负控 22 三槽逐条报红 |
| N4 | README / AGENTS 首跑段同步新行为 | 已落地 | 两处一句 |

## 验收标准

- [x] Node 22 上 `pnpm install` 与 `source tools/dev/env.sh` 均以非零退出并打印 `nvm use` 指引。
- [x] Node 24 上安装、启动链路不受影响（`pnpm install --frozen-lockfile` 绿）。
- [x] 新增单测在真实仓零告警，且喂 `nvmrc: 22` / `engines: >=22` / `workflow: 22` 三个反例时逐条报红。
- [x] `pnpm verify` 17 门禁全绿。
