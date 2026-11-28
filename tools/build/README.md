# `tools/build/` — 受控生成物写入器

> 生成运行时解析配置，并导出无副作用 `*FreshnessProblems` 纯核供 `checks/verify/run.mjs` 同进程校验。

| 文件 | 用途 |
|---|---|
| `gen-paths.mjs` | `pnpm gen-paths`：从 `vendor/dsh` 生成 `tsconfig.tsx.json` 运行时路径别名 |
