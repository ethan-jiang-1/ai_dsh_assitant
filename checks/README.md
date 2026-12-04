# checks/ —— 裁决面与测试管线（V2）

> 面：judge ｜ 合同见 [`docs/policy.md`](../docs/policy.md)
> **装：** 阻断提交与发版的 16 条精兵静态/结构门禁、只读发布验收检查，以及测试跑器管线。
> **不装：** 改写生成物或发布目录的脚本（→ `tools/`）、浏览器观察探针（→ `probes/`）、运行态目录（→ `runtime/`）。

## 目录分组

| 目录 | 用途 |
|---|---|
| [`verify/`](verify/README.md) | 主门禁编排入口 `run.mjs`（`pnpm verify` / `--fast`）、`run-gates.mjs`、`verify-checks.mjs` 与归档封条工具 `seal-notes-archive.mjs` |
| [`gates/`](gates/README.md) | V2 16 条精兵门禁纯核、共用 CommonMark 解析核 `markdown.mjs` 与共享扫描原语 `shared.mjs` |
| [`release/`](release/README.md) | 只读发布/安装/升级验收检查（全部隔离运行于 `runtime/tmp/`） |
| [`test/`](test/README.md) | 唯一测试入口 `run.mjs`、车道语法 `lanes.mjs` 与临时 `DSH_HOME` 预加载隔离 |
| [`eval/`](eval/README.md) | Opt-in 生产 Agent 行为评测（`pnpm eval`；声明式错题集、`Rc/Rb/Mb`、雷区与 `pass@k`/`pass^k`） |
