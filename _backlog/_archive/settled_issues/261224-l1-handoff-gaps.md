---
status: 已结
opened: 2026-12-24
---

# 推敲：弥合 L1 诊断黄项与接手缺口

> 立卡：2026-12-24 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm check` 全绿；定向 `tests/checks/repo-ready.test.ts`、`tests/checks/vendor-stamp-and-typecheck.test.ts`、`tests/checks/package-script-names.test.ts`、`tests/client/matter-attention-parity.spec.ts` 全绿；缺 `.d.ts` 时 `pnpm typecheck` / `pnpm ready` 实测立即非 0 退出，还原后 5 tsconfig 通过

**问题与期望结果：** L1 诊断把接手缺口标成黄项。接手人应能在当前仓补跑四底线，并让首跑缺件、诊断入口、测试短表与测试资产代谢变成可观察事实。
**当前情况：** `pnpm typecheck` 已先查 vendor 产物，但缺 `lib/*.d.ts` 时要等 `tsc` 跑完才给出 `pnpm build` 提示。`pnpm diagnose` 只查运行态会话；`pnpm doctor` 是 pnpm 内建动词，不能当脚本名。`docs/testing.md` §三已有改动面表，但文首没有接手短表；§五写「停止按轮次堆叠 `roundN-*`」，未写明 74 个存量文件由棘轮冻结。`tests/client/matter-attention-parity.spec.ts` 仍留 `makeMockCtx()`。
**未决问题：** 无。用户已点名修复这些缺口。
**下一步：** 按切片台账落地，跑 `pnpm check` 与对应改动面证据。

## 外部结果三要素

- **触发：** 用户要求弥合 L1 诊断黄项：补跑四底线，并修复接手缺口。
- **用户得到：** 干净 clone 缺建立刻失败并给出下一步；有一条不碰 `~/.dsh` 的仓库就绪检查；测试宪法文首能看到改 X 跑 Y；存量 `roundN-*` 与冻结 MockCtx 不再被误读成现行违例。
- **完成条件：** 下文验收标准全绿，且不改 `vendor/dsh`、不碰日用 `~/.dsh`。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/testing.md`、`docs/reference/commands.md`、`notes/rejected/` 与 `_backlog/triggers.md`。现行决定：环境缺件必须与代码回归分开（[CI 环境前置断言](../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)）；停止新增 `roundN-*`，存量走棘轮（[M12 类级棘轮](../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)）；客户端新测试冻结手写 MockCtx（[Harness 硬化](../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md)）。`pnpm doctor` 会影子 pnpm 内建动词，与 `ci` 同类。
- 四底线在当前 HEAD `6386ed0` 已跑过：`pnpm typecheck` 绿；`tests/host/cabinet-composition.spec.ts` 15 通过（host plane 上 `cabinet-roster` pending 等待 Web 服务，属预期）；`pnpm cdp:journeys` 绿；`pnpm release-smoke` 已走完打包与安装冒烟。

## 方案与取舍

1. **首跑 fail-loud**：`pnpm typecheck` 在起 `tsc` 前检查 `lib/index.d.ts` 与 `lib/roster.d.ts`，缺则立刻退出并打印 `pnpm build`。不自动 build，保持 `--noEmit` 不污染 `lib/`。
2. **诊断入口**：新增 `pnpm ready`（不叫 `doctor`），只读检查 vendor 产物与本包 `lib/`，缺件时打印下一步。运行态诊断继续走现有 `pnpm diagnose` / `pnpm dsh --profile dev --dump-config`。
3. **testing 短表**：`docs/testing.md` 文首加接手短表，完整改动面表仍住 §三。§五补一句：存量 `roundN-*` 由 `asset-discipline.baseline.json` 冻结，只降不升；不重命名 74 个文件。
4. **MockCtx**：把 `makeMockCtx` 改成只提供 `ClientContext.effect` 的结构存根，并写明这条矩阵只断言 store 驱动的文案/可见性。不把这条 happy-dom 矩阵迁到 `SlotTestRuntime`。
5. **不做**：不新增第 17 道门禁；不重命名存量 round 文件；不把 `pnpm ready` 塞进 `pnpm check`。

## 验收标准

| 行为 | 类 | 输入/状态 | 通过/失败信号 |
|---|---|---|---|
| 缺 built `.d.ts` 时 typecheck 立刻失败 | 确定性逻辑 | 清掉或伪装缺少 `lib/index.d.ts` / `lib/roster.d.ts` | 进程在起 `tsc` 前退出非 0，标准错误含 `pnpm build` |
| `pnpm ready` 报告仓库是否就绪 | 编排 | 当前已准备树；互补：缺 vendor 或缺 `lib/` | 就绪退出 0；缺件退出非 0，并打印 `prepare.sh` 或 `pnpm build`；不读写 `~/.dsh` |
| 接手人能从测试宪法文首找到最小证据 | 确定性逻辑 | 打开 `docs/testing.md` | 文首有短表，并链到 §三；§五写明 roundN 棘轮 |
| 派单注意力矩阵不再使用 MockCtx 名 | 确定性逻辑 | 跑 `tests/client/matter-attention-parity.spec.ts` | 源码无 `makeMockCtx`/`MockCtx`；矩阵断言仍绿 |
| 四底线与收尾地板 | 编排 | 当前树 | 本卡记录的四底线命令与 `pnpm check` 退出 0 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| 四底线补跑 | 已完成 | `pnpm typecheck`；`pnpm exec vitest run tests/host/cabinet-composition.spec.ts`（15 通过）；`pnpm cdp:journeys`；`pnpm release-smoke` |
| typecheck 缺 lib 提前失败 | 已完成 | 暂移 `lib/index.d.ts` + `lib/roster.d.ts` → `pnpm typecheck` exit 1（`missing built declaration outputs ... run pnpm build`，未起 `tsc`）；还原后 5 个 tsconfig 通过；`tests/checks/vendor-stamp-and-typecheck.test.ts` 覆盖提示函数 |
| `pnpm ready` 仓库就绪检查 | 已完成 | `pnpm ready` 现树 exit 0；`tests/checks/repo-ready.test.ts` 4/4（缺 lib、缺 vendor、现树 CLI、缺 `lib/client/index.js` 负控）；缺 `.d.ts` 实测 exit 1 并打印 `pnpm build` |
| testing 短表与 roundN 棘轮说明 | 已完成 | `docs/testing.md` 文首「接手先看」+ §五链到 `asset-discipline.baseline.json`；`docs/reference/commands.md`、`docs/guides/run-ops.md`、`tools/dev/README.md`、`tests/README.md` 同步 |
| MockCtx 残留代谢 | 已完成 | `makeMockCtx` → `ambientDockCtx`（只留 `ClientContext.effect` 结构存根）；`tests/client/matter-attention-parity.spec.ts` 矩阵仍绿 |
| `pnpm check` 收口 | 已完成 | `pnpm check` exit 0：typecheck 5/5、lint / dup（0 clones）绿、test 202 文件 1494/1494（checks=46 spec=153 e2e=2 live=1）、verify 17/17；`pnpm probe:gates` 29/29 符合预期 |

## 仍未取

- 无。

## 关闭条件

验收标准全绿，审查已记，去向 `none` 成立后归档。
