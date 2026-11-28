# `checks/test/` — 测试跑器与隔离预加载

| 文件 | 用途 |
|---|---|
| `run.mjs` | 唯一测试入口（校验车道语法、注入密封临时 `DSH_HOME`、调用 Vitest） |
| `lanes.mjs` | 车道后缀语法单源（`checks` / `spec` / `e2e` / `entry`）与命名违例检查 |
| `preload.mjs` | Vitest worker 预加载：每进程创建并清理 `runtime/tmp/vitest/assistant-test-home-*` |
| `home.mjs` | 测试隔离 home 环境变量名与宿主机 `~/.dsh` 泄漏判定辅助 |
