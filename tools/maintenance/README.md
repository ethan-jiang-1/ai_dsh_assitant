# `tools/maintenance/` — 仓库与隔离环境状态维护

> 修改 `vendor/dsh` pin 簿记、修补 vendor 构建产物与清扫 `runtime/tmp/`。

| 文件 | 用途 |
|---|---|
| `backlog-gc.ts` | `pnpm backlog:gc`：`_backlog/_archive/` 按池分治代谢与自动化 GC（L0 热窗 + 活引用置顶 + L1 `ledger.json` + 原子同步子池 `README.md`，默认 dry-run） |
| `backlog-history.ts` | `pnpm backlog:history`：只读 L1 冷账本浏览（`--list`）与 L0/L2 Git 历史按需卡片还原（支持 `--file` / `--path-only`） |
| `backlog-open-bug.ts` | `pnpm backlog:open-bug`：单入口开缺陷卡（只读校核 `ledger.json` 水位线 + 强制注册 `classes:` + `wx` 独占建卡 + 原子更新 `_backlog/bugs/README.md`；支持 `--dry-run`） |
| `backlog-close-bug.ts` | `pnpm backlog:close-bug -- BUG-NNN`：单入口收口（验证 修复落地/审查/去向/修好定义 → frontmatter 与状态行同翻 `已修` → 搬卡 → 改两处索引；`--dry-run`，幂等） |
| `install-hooks.ts` | `pnpm install-hooks`：安装/检查/卸载可选本地 `.git/hooks/pre-commit`（`git diff --cached --check` + staged `oxlint --fix` + `vendor/dsh` 写拦截）与 `.git/hooks/pre-push` 防漂移防线 |
| `live-probe.ts` | `pnpm probe:live`：隔离 `runtime/e2e/home` 一键无头实机探针与纯 Node 多帧 `.jsonl.zstd` 解包统计（`--inspect` 支持离线单测，`--dry-run` 仅预览路径） |
| `probe-gates.ts` | `pnpm probe:gates`：在临时干净克隆中实装破坏夹具并验证 [`gate-probes.baseline.json`](gate-probes.baseline.json) 登记的门禁反向对照探针（取样层覆盖全量 Gate 1–16；Gate 7a 双端 `tsdown` 重建由 `pnpm verify` 与 core 单测兜底）真红拦截 |
| `repair-vendor-artifacts.ts` | `pnpm repair-vendor`：修补干净或半构建 `vendor/dsh` 缺失产物 |
| `sweep.ts` | `pnpm sweep`：分级回收 `runtime/tmp/`（含容器展开）与 `runtime/reports/evals/` 历史产物（默认 dry-run） |
| `sync-bookkeeping.ts` | `sync-dsh` 使用的 `vendor/UPSTREAM.md` 簿记改写与释放声明纯核 |
| `sync-dsh.ts` | `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`：唯一允许调整 `vendor/dsh` submodule tag 的上游同步入口（强制要求人类显性确认标志与洁净树前置） |
