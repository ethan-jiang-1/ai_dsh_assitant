# Agent Note: core 按域入口与全消费面 Gate 01 语料

Status: implemented

## Problem

`src/core/index.ts` 曾是唯一公共 barrel（TS Compiler API 数到 770 个导出），域内任何新增都会直接漏成公共 API。两条 type-only 环把 `roster/types.ts`、`ifc/tool-policy.ts` 与 `ifc/tool-catalog.ts` 互锁（`SeatSpec` 的 `Pick` 与 preset 联合类型互相引用）。Gate 01 的语料只覆盖 runtime `src/` 与 `tests/`，`tools/`、`checks/`、`probes/` 的 5 处深插看不见；新增 `cabinet-core/<domain>` 别名还必须逐份镜像进所有覆盖 `paths` 的 tsconfig 与生成器，漏一份就出现「Gate 通过、typecheck/tsx 解析失败」。

## Decision

- 公开面是 8 个按域入口 `src/core/{safety,roster,knowledge,growth,brain,dream,ifc,verify}/index.ts` + `src/core/types.ts` + `src/core/cli.ts`；`src/core/index.ts` 只保留为 tests-only 聚合桶，做 10 条 curated 重导出。
- 边界：runtime `src/` 只可经域入口或 `types.ts` 触达 core；`src/core/index.ts` 仅 `tests/`；`src/core/cli.ts` 仅 CLI 脚本与测试；深插与别名子路径深插在所有语料都红。`coreBarrelAccessProblems` 的语料覆盖 runtime `src/`、`tests/`、`tools/`、`checks/`、`probes/`；dev 脚本只豁免不可静态解析的 `import()`，可静态求值者仍判。
- 两条类型环由零依赖 `src/core/safety/primitives.ts`（preset / clearance / knowledge 联合）与 `ifc/tool-policy.ts` 的 `SeatToolPolicyTarget` 结构目标断开。
- `cabinet-core/*` 别名同源镜像到 `tsconfig.base.json`、`tsconfig.test.json`、`tsconfig.scripts.json`、`packages/dsh-smart-assistant/tsconfig.host.json`、`vitest.config.ts` 与 `checks/test/vitest.core.config.ts`；`tools/build/gen-paths.ts` 的 `CABINET_CORE_ALIASES` 把它们写进 `tsconfig.tsx.json`（该文件 `extends` base 但用自己的 `paths` 覆盖而非合并）。
- tests 仍是 core 公共接口的合法消费者；存量 test-only 导出（约 123/509）随域 barrel 保留，不得新增 test-only 导出。

## Alternatives considered

- **保留单一 `src/core/index.ts` mega barrel**：零迁移成本，但 770 导出面与类型环原样留下，域内实现与公共 API 无法分层。
- **所有模块文件都成为公共入口**：省掉 barrel 文件，却让深插全部合法、公开面重新无限扩大。
- **只收紧 runtime `src/` 与 tests 语料**：本轮之前的现状，正是它让 5 处 tools/checks 深插隐形。
- **只在 `tsconfig.base.json` 与 vitest 里加别名**：`paths` 覆盖型 tsconfig 与 `tsconfig.tsx.json` 解析不到，出现 Gate/单测绿但 typecheck/运行期红。

## Consequences

- TS Compiler API 公开导出 770 → 509；core 类型环 2 → 0；Gate 01 收紧先在 40 条 mega-barrel 违规上见红，迁移后转绿。
- 维护义务：新增域入口需同步 `CORE_DOMAIN_NAMES`、别名表、各 tsconfig 与生成器；新增边界语料必须覆盖全部真实消费面（runtime `src/`、`tests/`、`tools/`、`checks/`、`probes/`）。
- `src/core/index.ts` 聚合器与 `src/core/cli.ts` 边界保持不变；后续通过 `src/core/internal-types.ts` 收容 16 个核心内部类型并同步收敛三座协调器状态核公开面，总导出进一步收缩为 454（收拢 3 项提示词模板至 `snapshot-defaults.ts` 并经 `brain/index.ts` 导出后为 457）、外部零消费导出清零（30 → 0）、test-only 导出降至 54（119 → 54，见 [端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md)）。
