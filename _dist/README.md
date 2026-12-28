# `_dist/` —— 本地发布导出目录

本目录承载 `pnpm export-dist` 按需生成的本地发布产物：

- `dsh-smart-assistant-*.tgz` 及其 `.sha256`、`.build.json` 新鲜度侧车
- 独立 `bootstrap.mjs` 及其 `.sha256`
- 中文安装手册（`安装手册.md`）

除本说明文件外，上述生成产物一律不入库（见仓根 `.gitignore`），避免日常开发提交为生成物补做同步提交；产物新鲜度与溯源校验归 `pnpm dist-freshness` 与发布导出链路负责。
