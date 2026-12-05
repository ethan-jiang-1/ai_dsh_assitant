# `packages/dsh-smart-assistant/AGENTS.md`（V2）

> 本包是 V2 极薄 DSH 桌面适配层（对外唯一分发包名，升 `0.2.0`）。纯域逻辑全部归 [`../cabinet-core/`](../cabinet-core/package.json)。

## 边界纪律

1. **绝不碰 `vendor/dsh/`（最高宪章 · 铁律底线）**：本包是外部插件分发包，只读消费钉死在特定上游 tag 的 `vendor/dsh/` 源码与契约；任何修复、绕行或适配一律只改 `packages/cabinet-core/` 或 `packages/dsh-smart-assistant/`，严禁修改、切分支或私动 `vendor/dsh/` 内任何文件与 `HEAD`。`vendor/dsh/` 唯有人类维护者确定性、显性化要求时，方可且仅可通过 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步调整。
2. **零示范席位硬编码**：`src/` 下严禁硬编码示范席位 ID（Gate 1 硬守）；默认 4 席蓝图仅住 `packs/executive-cabinet/`。
3. **保留原生侧栏**：`cordis.patch.yml` 严禁禁用 `ui-sidebar`（Gate 3 硬守）。
4. **Host 拆行保活 Headless**：通用逻辑放 `src/index.ts`（`cabinet-host`），Web 专有根会话/日程桥放 `src/roster.ts`（`cabinet-roster`）。
5. **function 插件入口只具名导出**：`src/index.ts` 与 `src/roster.ts` 具名导出 `name` / `inject` / `apply`（可选 `Config`），**绝不 `export default`**——`Loader.unwrapExports` 偏取 `.default`，两份定义会在生产与测试间漂移（`vendor/dsh` postmortem 0001）。门禁 2 机械硬守；`tests/composition/v2-bundle.spec.ts` 守 built 产物的 `unwrapExports` round-trip。
6. **双端 `tsdown` 自闭构建**：`pnpm build` 经 `tsdown.node.config.ts` 内联 `cabinet-core` JS/`.d.ts`，经 `tsdown.config.ts` 输出 classic-script IIFE `lib/client/index.js`；`pnpm typecheck` 走纯 `--noEmit` 不碰 `lib/`。
7. **模型可见内容用英文**：`presets/assistant/skills/*/SKILL.md`（Gate 16 硬守）与工具 description 全英文。
8. **测试按五级台阶交付**：导出守卫 → 行为 spec → HMR-safety → REAL composition → 组装转录，细则与样板见 [`../../docs/testing.md`](../../docs/testing.md) §五；hand-built `ctx.plugin()` 不算组装证据。
9. **改包前先查域合同与已否决禁区（ADR 三步找法）**：动宿主、槽位、预设、构建或安全守卫前，先顺读受影响域合同（总图 [`docs/README.md`](../../docs/README.md)：[`architecture.md`](../../docs/architecture.md) · [`product.md`](../../docs/contracts/product.md) · [`presets.md`](../../docs/contracts/presets.md) · [`security.md`](../../docs/contracts/security.md) · [`data-model.md`](../../docs/contracts/data-model.md) · [`policy.md`](../../docs/policy.md)）直链的 `notes/implemented/` 与 `notes/rejected/`（[`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md)），核对是否踩中已否决路线或满足重启条件；随 npm tarball 分发的 [`README.md`](README.md) 严禁指向 `_backlog/`、仓内 `notes/` 或跳出包根（`../`）的相对链接（Gate 14 硬守）。
