# `checks/test/` — 测试跑器与隔离预加载

| 文件 | 用途 |
|---|---|
| `run.mjs` | 唯一测试入口（校验车道语法、注入密封临时 `DSH_HOME`、校验真实执行用例数 `> 0`、默认禁止 `.skip`/`.only`/宽抑制、支持 `--quiet` 静音背压与 `--root` 沙箱测试） |
| `lanes.mjs` | 车道后缀语法单源（`checks` / `spec` / `e2e` / `live`）、精确 `testCount`（排除注释/字符串/正则 `.test(`）与测试指令违例检查 |
| `preload.mjs` | Vitest worker 预加载：每进程创建并清理 `runtime/tmp/vitest/assistant-test-home-*` |
| `home.mjs` | 测试隔离 home 环境变量名与宿主机 `~/.dsh` 泄漏判定辅助 |
