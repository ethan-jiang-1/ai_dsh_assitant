# `checks/verify/` — 门禁编排入口

| 文件 | 用途 |
|---|---|
| `run.ts` | 主门禁跑器（`pnpm verify` 全量 16 条门禁；`--fast` 跳过双端 scratch 构建比对） |
| `run-gates.ts` | 逐条执行检查、捕获异常并汇总退出码的轻量执行内核 |
| `typecheck.ts` | 有界并发只读 `--noEmit` TypeScript 跑器（`pnpm typecheck`，默认上限 `2`、`ASSISTANT_TYPECHECK_WORKERS` 可覆写，并下调调度优先级；保序输出并在空工程或任一工程失败时 fail closed） |
| `run-budgeted.ts` | 白名单重型分析器（`oxlint` / `jscpd`）预算封装：注入 `--threads`/`--workers`、`GOMAXPROCS`/`RAYON_NUM_THREADS` 与优先级让路 |
| `verify-checks.ts` | 纯门禁函数单一汇总出口（受 `gateWiringProblems` 接线守护） |
| `gates.baseline.json` | 门注册表地板（16 门 + `wiring`）：删/加门必须同改动改基线，由 [`tests/checks/protection-floor.test.ts`](../../tests/checks/protection-floor.test.ts) 集合比对 |
| `seal-notes-archive.ts` | `notes/archived/manifest.json` 归档封条只追加写入（`--write`）与只读校验（`pnpm verify-notes-archive`） |
