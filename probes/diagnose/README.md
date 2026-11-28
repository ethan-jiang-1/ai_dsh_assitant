# probes/diagnose/ —— 离线多席诊断与现场还原探针

> 纯只读、零模型调用、遵守双 home 铁律（默认指向 `runtime/harness-home`，绝不隐式读取 `~/.dsh`）。

- `diagnose-core.mjs`：纯逻辑分析核（解码原生 `.jsonl` / `.jsonl.zstd`、对齐 `dsh-session-stats` 口径、消费 `command/*` 与 `plugin:cabinet/*`、展开 V3 跨席联邦拓扑并做 5 类反模式体检与时间窗日志关联）。
- `diagnose-probe.mjs`：`pnpm diagnose` CLI 入口（支持 `--cabinet`、`--session <id>`、`--home <dir>`、`--json`）。
