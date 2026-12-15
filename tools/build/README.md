# `tools/build/` — 受控生成物写入器

> 生成运行时解析配置、文档图谱与注入 prompt 的受控文本副本，并导出无副作用 `*FreshnessProblems` 纯核供 `checks/verify/run.ts` 同进程校验。

| 文件 | 用途 |
|---|---|
| `gen-paths.ts` | `pnpm gen-paths`：从 `vendor/dsh` 生成 `tsconfig.tsx.json` 运行时路径别名 |
| `gen-customization-atlas.ts` | `pnpm docs:atlas`：从源码、Schema、patch 与客户端 AST 生成 `docs/reference/customization-atlas.generated.md`；`--check` 只读校验新鲜度 |
| `gen-personas.ts` | `pnpm gen-personas`：从 `packages/dsh-smart-assistant/personas/general.md` 生成 core/headless 两份 persona YAML 标量块；`--check` 只读校验新鲜度（Gate 8 复用同一纯核） |
