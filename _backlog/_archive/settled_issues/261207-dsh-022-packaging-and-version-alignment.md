---
status: 已结
opened: 2026-12-07
---

# 收口卡：按 vendor/dsh 0.2.2 规范对齐插件分装、Node 24 与版本兼容性声明

> 立卡：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — 先红后绿负控 + `vendor/dsh` 原生 `evaluatePluginCompatibility` + 全量发布冒烟全绿 ｜ 去向：none（严格对齐既有 DSH 0.2.2 升级决策与上游打包契约，无新架构分支） ｜ 可关闭：是

**问题与期望结果：** 升级至 DSH `0.2.2-rc.5`（Node `>=24.9.0`）后，按 `vendor/dsh` 真实源码与指南（`plugin-engines-dsh`、`node-24`、`package-manifest`、`publish.md`）逐项核对，发现仓内分装与版本说明仍存在 6 处与上游脱节的残留：`_dist/安装手册.md`（由 `tools/release/export-dist.mjs` 生成）仍硬编码 `Node ^22.19.0 || >=24` 且 Headless 节缺 4 项禁用行；`.github/workflows/{ci,e2e}.yml` 仍固定 `Node.js 22`；`tsdown.node.config.ts` 仍写 `target: 'node22'`；`packages/cabinet-core/package.json` 仍为 `0.2.0` 导致打包清单泄漏旧版本；`bootstrap.mjs` 未做 Node `>=24.9.0` 预检；Gate 6a / `publish-shape.mjs` / `export-dist.mjs` 尚未按 `vendor/dsh` 真实 `evaluatePluginCompatibility` 与 `vendor/dsh/package.json` `engines.node` 下限做机械守卫。
**当前情况：** S1–S3 全部完成并验证全绿，`_dist/dsh-smart-assistant-0.3.0.tgz` 与 `_dist/安装手册.md` 已同步刷新。
**未决问题：** 无。
**下一步：** 本卡归档至 `_backlog/_archive/settled_issues/`。

## 外部结果三要素

- **触发**：用户要求按 `vendor/dsh` 的权威说法把本插件在 DSH `0.2.2` 与 Node `24.9+` 下的分装、清单、构建、CI 与版本说明全部做对。
- **用户得到**：`dsh-smart-assistant@0.3.0` 清单（`dsh.manifestVersion: 1`、`engines.dsh`/`engines.node`/`engines.pnpm`、`peerDependencies`）、构建产物（`node24`）、独立安装器 `bootstrap.mjs`（Node `>=24.9.0` 预检）、`_dist/安装手册.md`、`README.md`、CI workflow 与 Gate 6a / `export-dist` 校验全部与 `vendor/dsh` 严格同源，且由上游原生 `evaluatePluginCompatibility` 机械守卫。
- **完成条件**：所有新增负控红测转绿，`pnpm export-dist`、`pnpm check`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm web-install-smoke` 与 `pnpm publish-release`（dry run）全绿。

## 验收标准

- [x] **AC-1（先红后绿测试与门禁）**：Gate 6a（`checks/gates/vendor-release.mjs`）校验 `engines.dsh` 非 `workspace:` 且满足钉位 `vendor/dsh` 版本、`engines.node` 下限不低于 `vendor/dsh/package.json`、三份 `package.json` 版本一致；`publish-shape.mjs` 拒 `workspace:` `engines.dsh` 与缺失 `engines.node`；`bootstrap.mjs` 拒 Node `<24.9.0`；全部先红后绿。
- [x] **AC-2（清单、构建、CI 与文档对齐）**：`packages/dsh-smart-assistant/package.json` 声明 `dsh.manifestVersion: 1`；`packages/cabinet-core/package.json` 同步 `0.3.0` 与 `engines.node: ">=24.9.0"`；`tsdown.node.config.ts` 切 `node24`；`.github/workflows/{ci,e2e}.yml` 切 Node 24；`tools/release/export-dist.mjs` 去除 `Node ^22.19.0 || >=24` 硬编码、补齐 Headless 禁用行并直接调用 `vendor/dsh` 原生 `evaluatePluginCompatibility` 验证打包清单；`README.md`、`packages/dsh-smart-assistant/README.md` 与 `_dist/安装手册.md` 版本与升级说明对齐。
- [x] **AC-3（全量发布与冒烟验收）**：`pnpm build`、`pnpm export-dist`、`pnpm check`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm web-install-smoke`、`pnpm publish-release`（预检）全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 补齐 Gate 6a / `publish-shape` / `bootstrap` 先红负控测试 | 已完成 | `v2-gates.test.mjs` 与 `bootstrap-and-release.test.mjs` 先红（2/34 fail）后转绿（34/34 pass） |
| S2 | 对齐清单、`tsdown`、CI、`bootstrap`、Gate 6a、`export-dist` 与版本说明文档 | 已完成 | `dsh.manifestVersion: 1`、`cabinet-core@0.3.0`、`target: node24`、CI Node 24、`bootstrap.mjs` `checkNodeFloor`、Gate 6a + `export-dist` 直调 `vendor/dsh` `evaluatePluginCompatibility` 与 `engines.node` 对账 |
| S3 | 重建打包并跑完 `check` + 全部发布冒烟，归档本卡 | 已完成 | `pnpm check`（5 组 `typecheck` + 65 套件 509/509 + 17/17 门禁）、`pnpm export-dist`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm web-install-smoke`（全局 `dsh 0.2.2-rc.5`）与 `pnpm publish-release`（dry run）全部退出 0 |

## 关闭条件

AC-1 至 AC-3 全部勾绿、所有实跑证据落盘、本卡翻 `已结` 并归档至 `_backlog/_archive/settled_issues/`（已满足）。
