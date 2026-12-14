---
status: 已结
opened: 2026-12-14
---

# 收口：L1 体检全绿闭环（单一事实源、发版证据、Headless overlay 自检）

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none（判据落在现行 docs 合同、测试资产与发布冒烟；不新建 note） ｜ 可关闭：是 ｜ 审查：agent — 105 文件 834/834 单测、17 门禁、J1–J12 12/12、walk:dirty、pack-parity、release-smoke、upgrade-smoke 全绿；`vendor/dsh` 零改动

## 外部结果三要素

- **触发**：本轮只读 L1 12 维体检唯一黄项为第 7 维单一事实源漂移（现行文档写 23 条负控探针，而 baseline 为 26；另有 19/按命令摘要漂移）；同时发版就绪因只读限制停在“有缺口”，且 Headless overlay 仍是高爆半径的人工步骤。
- **用户得到**：同一体检下一轮 12/12 全绿；负控探针数量只有一个可核对来源；发版证据有真实命令与产物；Headless profile 漏用 `headless.patch.yml` 时能明确失败，而不是继续暴露根平面工具。
- **完成条件**：本卡 `## 验收标准` 全绿，`vendor/dsh` 零改动，卡片与证据同次归档。

## 当前情况

- 2026-12-14 L1 诊断：总分 35/36（组 A 12/12、组 B 11/12、组 C 12/12），唯一黄项是第 7 维；开发就绪 A，发布就绪“有缺口（只读未真装/未跑门禁）”。
- 第 7 维实证：`jq '.probes | length' tools/maintenance/gate-probes.baseline.json` → 26；`docs/testing.md` 写 23 条；`tests/checks/gate-sampling.test.ts` 注释写 19 次单门运行；`AGENTS.md` 的 `pnpm check` 摘要漏 `build`；活跃 Agent Note 也复读了旧数字。
- 发布面证据资产齐全（`release-smoke`、`upgrade-smoke`、`dist-freshness`、`pack-parity`、CI `check:ci`），但本轮受只读约束和本机 `~/.npm` cache 权限影响，未执行真实安装/升级。
- Headless 隔离必须由用户手工合并 `./headless.patch.yml`；[包 README](../../../packages/dsh-smart-assistant/README.md#L28) 与 [_dist/安装手册](../../../_dist/安装手册.md#L105) 已写明，但包元数据不自动应用该 overlay。

## 已核对的决定与禁区

- 已读受影响域 `docs/contracts/product.md`、`docs/contracts/security.md`、`docs/testing.md`、`docs/README.md` 与 `notes/rejected/`、`_backlog/triggers.md`。
- **不新增散文数字正则门禁**：该路线已由 [rejected note](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 否决；本卡只清理现行口径，并用指向 baseline 的单一来源替代。
- `vendor/dsh` 只读；`dsh.bundle.patch` 与 headless overlay 的结构不改；不引入实验包、不修改原生 `ui-sidebar`。

## 方案与取舍

- **S1 口径单一来源**：现行 docs、测试注释和 `AGENTS.md` 不再复写探针数量/错误命令摘要；把“当前数量”指向 `gate-probes.baseline.json`。活跃 note 只保留可辨的历史语境，不把旧数字冒充现态。
- **S2 发版真证据**：切换 Node 24，在隔离/一次性环境跑 `pnpm check`、`pnpm e2e`（如浏览器可用）、`pnpm release-smoke`、`pnpm upgrade-smoke`、`pnpm pack-parity`/`pnpm dist-freshness`；把真实命令与 commit/产物结果记入本卡。若环境缺 Chrome，记录可为下一手复核的窄命令与阻塞原因，不伪绿。
- **S3 Headless overlay 自检**：优先做一个零产品行为变更、可测试的诊断入口（profile 组合可见性检查或 `diagnose` 检查），让“装了包但未应用 headless overlay”明确报错/列出残留 row；若实现会改变运行态启动顺序或引入新的源面，则降级为安装验收命令与测试，不在本轮强推。
- **S4 收口**：全量门禁、差异审查、卡片归档；不留 TODO/占位。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 口径单一来源 | 已落地 | `docs/testing.md:51` 改为链接 [`gate-probes.baseline.json`](../../../tools/maintenance/gate-probes.baseline.json) 且不再写数量；`tests/checks/gate-sampling.test.ts:56` 改为每条 probe 一次单门运行；`AGENTS.md` / `README.md` 的 `pnpm check` 摘要补齐 `build`；两条活跃 note 的旧计数改为历史性表述。`rg -n '23 条负控探针|19 single-gate entry runs'`（排除归档）无命中；`pnpm verify:fast` 16 checks passed（Gate 7 跳过）。 |
| S2 发版真证据 | 已落地 | Node 24、clean tree 下 `pnpm check:ci`：105 文件 834/834 单测、17/17 verify 门禁、J1–J12 冻结旅程 12/12、`walk:dirty` green、pack-parity 55 文件、`release-smoke` 与 `upgrade-smoke` passed；`pnpm export-dist` 重出 tarball（记录 commit `15d6f31`），`pnpm dist-freshness` PASS。宿主全局 `~/.npm` cache 有 root-owned 文件，运行前显式把 `npm_config_cache` 指向 `runtime/tmp/npm-cache`，未改仓库外权限。 |
| S3 Headless overlay 自检 | 已落地 | 新增 [`host/headless-guard.ts`](../../../packages/dsh-smart-assistant/src/host/headless-guard.ts)，在 `tools.guard` / `tools/pre-execute` 的最前硬拒分支中检测 `headlessStartup` + cabinet 默认 `agentPresets`；缺失时拒绝全部工具并指向 `./headless.patch.yml`。Rung 4 组合测试 `tests/host/cabinet-composition.spec.ts`（无 overlay 拒绝、带 overlay 允许）先红后绿；补 4 条 context 单测；目标测试 17/17 + `pnpm typecheck` 5/5 投影通过。 |
| S4 收口与归档 | 已落地 | 差异审查无空白/超范围改动；`pnpm export-dist` 刷新 `_dist/安装手册.md` 并单独提交；本卡归档，活跃清单清零；最终 `pnpm verify` 复跑通过。 |

## 验收标准

1. 全仓现行 `docs/`、`tests/` 注释与 `AGENTS.md` 不再出现与 `gate-probes.baseline.json` 数量冲突的硬编码探针数；现行说明指向 baseline 单一来源；`pnpm check` 命令摘要与 `package.json` 一致。
2. `jq '.probes | length' tools/maintenance/gate-probes.baseline.json` 为 26；`pnpm probe:gates` 与实际门禁负控仍全绿（若本机无法执行，必须有明确的阻塞记录与下一手命令，不伪绿）。
3. 发版面至少有一条当前树态的真实 `release-smoke`/`upgrade-smoke`（或明确的 Chrome/环境阻塞证据）与 `pack-parity`/`dist-freshness` 结果；结果写入本卡，不引入无法复跑的自证文件。
4. Headless 自检可测试：`cabinet` 包未应用 `./headless.patch.yml` 的 headless profile 会被点名（至少覆盖 `cabinet-roster` 活跃/根平面工具仍开）；对应负控/正向测试存在并真跑。
5. `pnpm check`（含 `pnpm verify` 17 门禁与 `gate-sampling`）在本机 Node 24 真实通过；`vendor/dsh` 零字节改动；无宽抑制新增。
6. 本卡 `## 切片台账` 全绿、已归档且 `_backlog/issues/README.md` 清零；执行过的命令与结果可追溯。

## 关闭条件

验收标准 1–6 逐项有证据，卡片翻 `已结` 并归档；任何未执行项必须写明前置条件与下一手复核命令，不得以口头结论替代。
