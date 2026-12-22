---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-947：handoff-scan.ts 512 KB 上限静默跳过两个最大发布 JS 产物，发版凭据扫描假绿

> 严重级别：P1（发版安全门禁假绿）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/checks/bootstrap-and-release.test.ts` `BUG-947` — 650 KB 含 NUL 字节与 live secret 的 `.js` 产物退出码 1 并命中 `live secret`。
- 表示：同上子进程实跑验证。
- 时序：不适用 + 理由：纯同步文件扫描。
- 相反证据：既有正常二进制产物与发版包扫描规则不变。
