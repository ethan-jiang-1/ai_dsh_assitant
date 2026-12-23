---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1006：`handoff-scan.ts` 静默跳过 tarball 内 `package/` 目录之外的全部条目

> 严重级别：P1（发布安全扫描门禁可被 `package/` 同级侧车目录中的 `.env`/凭据绕过并退出 `0`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Release Gate）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
构造含 `package/index.js` + `evil-sidecar/.env` 的 `.tgz` 并实跑 `checks/release/handoff-scan.ts`。

## 现象与现场证据
- 实跑 `node --no-warnings --experimental-strip-types checks/release/handoff-scan.ts test.tgz` 输出退出码 `0`：`1 entries, 1 text file(s) inspected / ok no user data, credentials, host paths or live-secret shapes`（`evil-sidecar/.env` 完全未扫描）。

## 根因（读码确认）
`checks/release/handoff-scan.ts:72-80` 执行 `scanRoot = join(tempDir, 'package'); if (!existsSync(scanRoot)) scanRoot = tempDir`，直接丢弃了与 `package/` 并列的全部解压条目（独立跑 `handoff-scan.ts` 时 fail-open）。

## 复现
1. 打包一个同时含 `package/index.js` 与 `evil-sidecar/.env`（含 `sk-...`）的 `.tgz`。
2. 运行 `node --no-warnings --experimental-strip-types checks/release/handoff-scan.ts test.tgz`。
3. 观察返回 exit `0` 且仅扫描 1 个文件。

## 修复方案（候选，未选定）
- 方案 A（推荐）：始终扫描整个 `tempDir`，仅在做根白名单比对时剥离 `package/` 前缀，并对任何非 `package/` 顶层条目直接报错。（代价：零副作用，堵死侧车泄漏。）
- 方案 B：解压前先跑 `tar -tzf` 校验全部条目均以 `package/` 开头且不含 `..`。（代价：同时拦下 tar 路径异常与硬链。）

## 修好定义
- 值域：tarball 含非 `package/` 顶层条目、绝对路径 `/` 或嵌入 `..` 段时，`handoff-scan.ts` 在解包前直接 exit 1（`tests/checks/bootstrap-and-release.test.ts` BUG-1006）。
- 表示：`handoffPathProblems` 同步拒绝前导 `/` 与任意 `..` 段。
- 时序：`tar -tzf` 校验先于 `mkTmpDir` / `tar -xzf`，非法包零落盘。
- 相反证据：既有合法 tarball 扫描测试保持通过。
