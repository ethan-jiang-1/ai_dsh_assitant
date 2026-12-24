# `checks/test/` — 测试跑器与隔离预加载

| 文件 | 用途 |
|---|---|
| `run.ts` | 唯一测试入口（校验车道语法、注入密封临时 `DSH_HOME`、应用共享宿主机 worker 预算与优先级让路、校验真实执行用例数 `> 0`、默认禁止 `.skip`/`.only`/宽抑制、支持 `--quiet` 静音背压与 `--root` 沙箱测试） |
| `cpu-budget.ts` | 共享宿主机 CPU 预算（Vitest/`typecheck` 封顶 `2`，`oxlint`/`jscpd`/`tsdown` 封顶 `4`）、`GOMAXPROCS`/`RAYON_NUM_THREADS` 默认值与幂等 `os.setPriority` 让路单一事实源（纯 Node 24 可直跑） |
| `lanes.ts` | 车道后缀语法单源（`checks` / `spec` / `e2e` / `live`）、精确 `testCount`（排除注释/字符串/正则 `.test(`）与测试指令违例检查 |
| `preload.ts` | Vitest worker 预加载：每进程创建并清理 `runtime/tmp/vitest/assistant-test-home-*` |
| `home.ts` | 测试隔离 home 环境变量名与宿主机 `~/.dsh` 泄漏判定辅助 |
