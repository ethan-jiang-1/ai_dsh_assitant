---
status: 已结
opened: 2026-12-13
---

# 推敲：Phase 1 — Fresh Coding Agent 显性单源图谱与壳核 Patch 拆层

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — S1–S4 全量机械与语义复核通过

**问题与期望结果：** 后续继承本仓的 Fresh Coding Agent 在面对定制/扩展任务时，目前需要跨越 4 份手抄工具清单、5 处分散的 Prompt 行为文案（含 `snapshot.ts` 硬编码策略）、5 个 Schema 合法但实际空转的 `[metadata-only]` 字段，以及把安全底座与 26+ 条 UI 收口焊死在一起的单体 `cordis.patch.yml`。期望交付一套“单源多重消费 + 源码自动派生图谱 + 单包内壳核 Patch 拆层”底座，让 Fresh Agent 读 1 张图谱与 1 份 Cookbook 即可零迷雾定位改动面，同时在不改变终端高管默认体验与 Rung 5 金样的前提下，支持通过叠加 `power-user.overlay.yml` 安全恢复开发者与原生生态入口。
**当前情况：** S1–S4 已全部落地并完成全量门禁、负控探针、Rung 5 金样回放、12 条 CDP 冻结旅程、打包/安装/升级 smoke 与文档/Agent Note 同步，现正式结卡归档。前置研究 [261213-extensible-customization-framework](../../research/261213-extensible-customization-framework/README.md) 仍有后续卡 [261213-sentinel-tool-policy-and-companion-seams.md](../../issues/261213-sentinel-tool-policy-and-companion-seams.md)（Phase 2）继续推进。
**未决问题：** 无（本卡范围全部完成）。
**下一步：** 已结案归档，后续伴生扩展位与 MCP 围堵由 Phase 2 卡接力推进。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已核对 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/contracts/product.md`](../../../docs/contracts/product.md)、[`docs/contracts/presets.md`](../../../docs/contracts/presets.md)、[`docs/guides/customization.md`](../../../docs/guides/customization.md)、[`docs/reference/cognitive-procedural-map.md`](../../../docs/reference/cognitive-procedural-map.md)、[`docs/policy.md`](../../../docs/policy.md)；
  - 已核对 [`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：严禁拆回双 npm 包（遵守 [单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)），严禁引入脱离运行时行为的纯文档计数元门禁（遵守 [`docs/policy.md`](../../../docs/policy.md#L34) 与 [词数/存在性门禁否决 Note](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)），`vendor/dsh` 保持绝对只读零改动；
  - 机制实证详见 [审计与标杆](../../research/261213-extensible-customization-framework/261213-audit-and-benchmarks.md) 与 [机制深挖 §三/§五](../../research/261213-extensible-customization-framework/261213-mechanism-deep-dive.md)。
- **跨面影响清单（已在研究期实证盘点并全部完成改造）**：
  - [`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts)、[`checks/gates/composition.ts`](../../../checks/gates/composition.ts)、[`checks/gates/self-containment.ts`](../../../checks/gates/self-containment.ts)、[`checks/verify/run.ts`](../../../checks/verify/run.ts)、[`tools/maintenance/cabinet-cli.ts`](../../../tools/maintenance/cabinet-cli.ts)、[`tests/composition/v2-bundle.spec.ts`](../../../tests/composition/v2-bundle.spec.ts)、[`tests/host/cabinet-composition.spec.ts`](../../../tests/host/cabinet-composition.spec.ts)、[`tests/host/helpers/real-cabinet-harness.ts`](../../../tests/host/helpers/real-cabinet-harness.ts)、[`tests/client/helpers/assembled-web-boot.ts`](../../../tests/client/helpers/assembled-web-boot.ts)、[`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts)、[`tools/maintenance/probe-gates.ts`](../../../tools/maintenance/probe-gates.ts)、[`packages/dsh-smart-assistant/package.json`](../../../packages/dsh-smart-assistant/package.json)、`checks/release/`（`dist-freshness.ts` / `install-parity.ts` / `release-smoke.ts`）、[`tools/release/export-dist.ts`](../../../tools/release/export-dist.ts)、[`tools/dev/instance.ts`](../../../tools/dev/instance.ts) 与 `checks/eval/lib/harness-adapter.ts`。

## 方案与取舍

采用**四切片渐进显性化 + 单包内有序 Patch 拆层**（守住 Rung 5 金样逐字节零 diff）：

1. **S1 · 工具与安全元数据单源收束**：在 `src/core/ifc/tool-catalog.ts` 建立单一工具/策略真源表，由 [`capabilities.ts`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts)（`HOST_OWN_TOOLS`、`RESTRICTABLE_NATIVE_TOOLS_BY_TIER`）、[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)、[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 与 Gate 4 共同消费（不改变任何既有运行态策略结果）。
2. **S2 · Schema 诚实标注与 `snapshot.ts` 客厅策略外置（零金样 diff）**：
   - 将 [`snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts) 硬编码的 `Lobby Multi-Matter Triage` 策略抽成可由 `pack.yaml` 可选覆盖的配置段，**缺省回退文本与现行字符串逐字节完全一致**；
   - 在 `schema/*.schema.json`、`cabinet:inspect`、`cabinet:preview-prompt` 输出中统一为 `cannotHandle`、`typicalOutputs`、`modelHint`、`suggestedRhythm`、`organization.groups` 五个元数据字段标注 `[metadata-only / not injected]`，并显式暴露 `whenToConsult` 28 字截断上限。
3. **S3 · 源码生成《定制全景图谱》与《五阶定制 Cookbook》**：
   - 新增生成脚本产出 `docs/reference/customization-atlas.generated.md`（覆盖工具×三档×污点矩阵、模型可见组装段与真实消费字段、Client `SlotMap` 与 `--dsw-*` 变量、Vendor Override 影响面）及 `--check` 新鲜度校验（接入 `pnpm verify` Gate 08）；
   - 新增/更新面向 Coding Agent 的 [五阶定制阶梯与伴生插件 Cookbook](../../../docs/guides/companion-extension-cookbook.md)。
4. **S4 · 单包内壳核 Patch 拆层与协同面改造**：
   - 利用 DSH 原生 `dsh.bundle.patch: string[]`（核实自 [`vendor/dsh/.../app-boot/README.md`](../../../vendor/dsh/packages/boot/app-boot/README.md#L52)），在 `packages/dsh-smart-assistant/` 内拆为 `patches/cabinet-core.patch.yml`（安全底座 + 三档预设 + 红线覆写）+ `patches/executive-shell.patch.yml`（23 条纯 UI/工程入口收口），并提供可选 `tools/dev/overlays/power-user.overlay.yml` 范本（仅恢复零配置开发者 UI，严禁恢复安全红线行）；
   - 同步把读取单文件 `cordis.patch.yml` 的门禁（Gate 3/4/8/12）、CLI、Rung 4/5 测试、探针与发布/安装脚本升级为按 `package.json` `dsh.bundle.patch` 有序数组解析。

**否决的替代方案**：
- 拆出第二个 npm 外壳包 `dsh-executive-shell`——否决（双包发版锁步与路径同步税重演 [单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)）。
- Phase 1 即改动 `snapshot.ts` 默认词句或把 5 个元数据字段塞进系统提示词——否决（污染 Rung 5 金样零 diff 判据且无谓增加 Prompt Token）。

## 验收标准

1. **全量质量地板**：`pnpm check` 全绿，且 `pnpm e2e` / `pnpm release-smoke` / `pnpm install-parity` 全绿。
2. **Rung 5 金样零漂移**：`DSH_SNAPSHOT=replay` 下单轮与多轮金样（`tests/host/prompt-and-schema-snapshot.spec.ts`、`tests/host/scenario-transcript.spec.ts`）逐字节 0 diff。
3. **拆层组合语义等价与 Overlay 安全边界**：
   - `dsh --dump-config` 校验拆层后 `patches/cabinet-core.patch.yml` + `patches/executive-shell.patch.yml` 的最终合成树与拆层前完全等价；
   - 叠加 `power-user.overlay.yml` 后能真实恢复开发者 UI/Agent Teams，且门禁/组合测试证明 `tool-working-directory`、`permission`、`message-feedback`、`skill-office` 红线仍被锁定禁用。
4. **单源与新鲜度负控证明**：
   - 手工篡改或新增一个未同步图谱的工具条目时，新鲜度校验与 Gate 4/8 负控测试（含 `tools/maintenance/probe-gates.ts` 对应负例）必须确定性报红；
   - 随包 tarball（`pnpm pack`）包含拆分后的 `patches/*.patch.yml` 并在干净临时 `$DSH_HOME` 安装启动成功。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 工具/策略单源收束（`capabilities` / `guard` / `ifc-hooks` / Gate 4 共用唯一真源） | 已完成 | `packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts` 收敛 41 条声明；`tests/core/tool-catalog.spec.ts`（4 条）+ `pnpm check` + Gate 4 与负控探针 `gate-04-工作目录工具未被禁用` 通过 |
| S2 | 5 个 `[metadata-only]` 字段诚实标注 + `snapshot.ts` 客厅策略可配外置（默认值逐字不变） | 已完成 | `snapshot-defaults.ts` + `pack.schema.json` / `seat.schema.json` + `cabinet:inspect` / `cabinet:preview-prompt chief`；`DSH_SNAPSHOT=replay` 13/13 逐字节 0 diff |
| S3 | 源码生成 `docs/reference/customization-atlas.generated.md` + 新鲜度负控校验 + 《五阶定制 Cookbook》 | 已完成 | `tools/build/gen-customization-atlas.ts`（28807 字符）+ `docs/guides/companion-extension-cookbook.md`；Gate 8f + `tests/checks/v2-gates.test.ts` + 负控探针 `gate-08-图谱漂移未同步` 通过 |
| S4 | `dsh.bundle.patch` 数组拆层（`cabinet-core` + `executive-shell` + `power-user` 范本）及门禁/CLI/测试/发布全量适配 | 已完成 | `patches/cabinet-core.patch.yml` + `patches/executive-shell.patch.yml` + `tools/dev/overlays/power-user.overlay.yml`；`pnpm e2e`（12/12 CDP）、`pnpm pack-parity`、`pnpm install-parity`、`pnpm release-smoke` 与负控探针 `gate-08-power-user越过安全红线` 全通过 |

**阶段收口审查：** S1–S4 已完成全部全量验证：`pnpm docs:atlas:check`、`pnpm check`（双端 build + 5 个 tsconfig + `oxlint` + `jscpd` 0% + 85 文件 689 用例含 `advisor-smoke.live.e2e.ts` + `pnpm verify` 17/17）、`DSH_SNAPSHOT=replay`（13/13 逐字节 0 diff）、`pnpm probe:gates`（26/26 负控）、`pnpm export-dist`、`pnpm dist-freshness`、`pnpm pack-parity`、`pnpm install-parity`、`pnpm release-smoke`、`pnpm upgrade-smoke`、`pnpm e2e`（12/12 CDP）、`pnpm walk:dirty` 与 CLI（`cabinet:validate` / `cabinet:inspect` / `cabinet:preview-prompt` / `dsh --dump-config`）全部通过，`vendor/dsh/` 零改动；决策记录已落盘 [implemented Note](../../../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md)。

## 关闭条件

已满足全部验收与文档/Note 同步条件（见 [settled_issues 索引](README.md)），正式翻 `已结` 并归档。
