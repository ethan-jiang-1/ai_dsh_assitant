---
status: 排查中
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-958：`exportSeatPackage` 泄漏嵌套 `confidential` 子知识集合（并在软链 `dataDir` 下静默丢文件）

> 严重级别：P0（导出可移植席位包时将机密子集合正文原样打进外发包，违反导出安全红线）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Portability）｜状态：排查中

## 抓法
`pnpm exec tsx -e` 实跑 `PROBE A2`（嵌套 `confidential` 子目录）与 `PROBE L`（软链 `dataDir`）。

## 现象与现场证据
- `PROBE A2`：在 `advisors/alpha/knowledge/index.yaml`（`public`）下嵌套 `secret-sub/index.yaml`（`confidential`）与 `secret-sub/secret.md`，调用 `exportSeatPackage()` 返回 `ok`，输出清单含 `['seat-package.yaml', 'seat.yaml', 'SOUL.md', 'knowledge/index.yaml', 'knowledge/index.yaml', 'knowledge/public.md', 'knowledge/secret-sub/index.yaml', 'knowledge/secret-sub/secret.md']`（`SECRET LEAKED? true`，且 `knowledge/index.yaml` 被重复写入两次）。
- `PROBE L`：当 `dataDir` 经过软链（如 macOS `/var/folders/...` → `/private/var/folders/...`）时，`relative(kbBase, col.rootPath)` 以 `'..'` 开头，导致 `exportSeatPackage()` 静默丢弃 `knowledge/public.md`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/portability.ts:244-260` 中，`discoverKnowledgeDirectory()` 只读根 `index.yaml` 并返回单条 `public` 集合；`exportSeatPackage()` 随后直接把整个目录交给 `copySafeTree()`，既未递归扫描嵌套 `index.yaml` 排除 `confidential`/不可读子树，也未对 `kbBase` 做 `resolveCanonicalSync` 归一。

## 复现
1. 创建 `advisors/alpha/knowledge/index.yaml`（`classification: public`）与 `public.md`。
2. 创建嵌套 `advisors/alpha/knowledge/secret-sub/index.yaml`（`classification: confidential`）与 `secret.md`。
3. 调用 `exportSeatPackage({ dataDir, seatId: 'alpha', outDir })`，检查 `outDir/knowledge/secret-sub/secret.md` 存在且含机密正文。

## 修复方案（候选，未选定）
- 方案 A（推荐）：导出前递归扫描 `col.rootPath` 下所有嵌套 `index.yaml`，凡声明 `confidential` 或损坏/不可解析的子树一律排除或中止导出；同时对 `kbBase` 做 `resolveCanonicalSync` 并去除 `knowledge/index.yaml` 重复写入。（代价：导出多一次目录扫描，彻底堵死嵌套泄漏。）
- 方案 B：若存在任意嵌套 `index.yaml` 即拒绝导出 `knowledge/`，要求扁平 `collections[]`。（代价：最简单，但会阻断合法嵌套公开资料的导出。）
