# `tools/release/` — 发布与分发的写操作工具

> 所有会写 `_dist/`、修改市场索引或触发 git tag / npm publish 的写操作入口（只读验收在 `checks/release/`）。

| 文件 | 用途 |
|---|---|
| `export-dist.mjs` | `pnpm export-dist`：构建打包、执行形状与交接扫描，写出 `_dist/` tarball、sha256 与《安装手册》 |
| `market.mjs` | `pnpm market`：校验已发布版本并生成/更新 DSH 市场发现索引 JSON |
| `publish.mjs` | `pnpm publish-release`：版本/干净树/smoke 预检后执行发布流程 |
