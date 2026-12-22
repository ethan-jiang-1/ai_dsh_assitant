---
status: 排查中
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-947：handoff-scan.ts 512 KB 上限静默跳过两个最大发布 JS 产物，发版凭据扫描假绿

> 严重级别：P1（发版安全门禁假绿）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：排查中

## 抓法
读码审计 `checks/release/handoff-scan.ts:34,54` 并核对 `packages/dsh-smart-assistant/lib/` 实际文件体积。

## 现象与现场证据
- 源码 `checks/release/handoff-scan.ts:34,54`：`MAX_TEXT_BYTES = 512 * 1024`，超限文件直接 `continue` 静默跳过。
- 本地构建产物体积实测：`packages/dsh-smart-assistant/lib/client/index.js` = **647K**、`packages/dsh-smart-assistant/lib/shared-DdlkgUKD.mjs` = **862K**，均超 512 KB。
- 即便往这两个核心 JS 产物内塞入 `sk-...` / `ghp_...` / `/Users/...`，`handoff-scan.ts` 仍报告 `ok`。

## 根因（读码确认）
- 文本扫描大小上限低于实际发布的单文件 bundle 体积，且跳过时不报错也不记入未扫清单。

## 复现
1. 检查 `ls -lh packages/dsh-smart-assistant/lib/shared-*.mjs packages/dsh-smart-assistant/lib/client/index.js`（均 > 512 KB）。
2. 运行 `pnpm export-dist` 调用 `handoff-scan.ts`，确认这两个文件未被内容扫描。

## 修复方案（候选，未选定）
- 方案 A：将 JS/MJS/CJS bundle 的扫描上限提高（如 16 MB）并对任何因超限被跳过的文本文件 fail-closed 报错（代价：毫秒级耗时增长）。
- 方案 B：仅调高 `MAX_TEXT_BYTES` 到 4 MB（代价：未来超过 4 MB 时再次静默失效）。
