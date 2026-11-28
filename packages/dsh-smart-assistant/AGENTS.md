# `packages/dsh-smart-assistant/AGENTS.md`（V2）

> 本包是 V2 极薄 DSH 桌面适配层（对外唯一分发包名，升 `0.2.0`）。纯域逻辑全部归 [`../cabinet-core/`](../cabinet-core/package.json)。

## 边界纪律

1. **零示范席位硬编码**：`src/` 下严禁硬编码示范席位 ID（Gate 1 硬守）；默认 4 席模板仅住 `seeds/default-showcase/`。
2. **保留原生侧栏**：`cordis.patch.yml` 严禁禁用 `ui-sidebar`（Gate 3 硬守）。
3. **Host 拆行保活 Headless**：通用逻辑放 `src/index.ts`（`cabinet-host`），Web 专有根会话/日程桥放 `src/roster.ts`（`cabinet-roster`）。
4. **双端 `tsdown` 自闭构建**：`pnpm build` 经 `tsdown.node.config.ts` 内联 `cabinet-core` JS/`.d.ts`，经 `tsdown.config.ts` 输出 classic-script IIFE `lib/client/index.js`；`pnpm typecheck` 走纯 `--noEmit` 不碰 `lib/`。
5. **模型可见内容用英文**：`presets/assistant/skills/*/SKILL.md` 与工具 description 全英文（Gate 16 硬守）。
