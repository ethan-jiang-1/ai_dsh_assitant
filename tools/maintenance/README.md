# `tools/maintenance/` — 仓库与隔离环境状态维护

> 修改 `vendor/dsh` pin 簿记、修补 vendor 构建产物与清扫 `runtime/tmp/`。

| 文件 | 用途 |
|---|---|
| `install-hooks.mjs` | `pnpm install-hooks`：安装/检查/卸载可选本地 `.git/hooks/pre-commit`（`git diff --cached --check` + staged `oxlint --fix` + `vendor/dsh` 写拦截）与 `.git/hooks/pre-push` 防漂移防线 |
| `probe-gates.mjs` | `pnpm probe:gates`：在临时干净克隆中实装破坏夹具并验证 15 条门禁反向对照探针（覆盖 Gate 10 / 11 / 13–16）真红拦截 |
| `repair-vendor-artifacts.mjs` | `pnpm repair-vendor`：修补干净或半构建 `vendor/dsh` 缺失产物 |
| `sweep.mjs` | `pnpm sweep`：分级回收 `runtime/tmp/`（含容器展开）与 `runtime/reports/evals/` 历史产物（默认 dry-run） |
| `sync-bookkeeping.mjs` | `sync-dsh` 使用的 `vendor/UPSTREAM.md` 簿记改写与释放声明纯核 |
| `sync-dsh.mjs` | `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`：唯一允许调整 `vendor/dsh` submodule tag 的上游同步入口（强制要求人类显性确认标志与洁净树前置） |
