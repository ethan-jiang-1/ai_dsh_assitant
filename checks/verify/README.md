# `checks/verify/` — 门禁编排入口

| 文件 | 用途 |
|---|---|
| `run.mjs` | 主门禁跑器（`pnpm verify` 全量 16 条门禁；`--fast` 跳过双端 scratch 构建比对） |
| `run-gates.mjs` | 逐条执行检查、捕获异常并汇总退出码的轻量执行内核 |
| `verify-checks.mjs` | 纯门禁函数单一汇总出口（受 `gateWiringProblems` 接线守护） |
| `seal-notes-archive.mjs` | `notes/archived/manifest.json` 归档封条只追加写入（`--write`）与只读校验（`pnpm verify-notes-archive`） |
