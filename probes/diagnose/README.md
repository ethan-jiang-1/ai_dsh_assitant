# probes/diagnose/ —— 离线多席诊断与现场还原探针

> 纯只读、零模型调用、遵守双 home 铁律（默认指向 `runtime/harness-home`，绝不隐式读取 `~/.dsh`）。

- `diagnose-core.mjs`：纯逻辑分析核（解码原生 `.jsonl` / `.jsonl.zstd`、对齐 `@deepseek-ai/dsh-session` 与 `dsh-session-stats` 口径含 `ttftMs`/`decodeMs`/`decodeTokens`、消费 `command/*` 与 `plugin:cabinet/*`、关联 V5 `shared/matters.json` + 专事子代理联邦拓扑并扫描 V3 + V5 共 10 类反模式异味与时间窗日志关联）。
- `diagnose-probe.mjs`：`pnpm diagnose` CLI 入口（支持 `--cabinet`、`--session <id>`、`--home <dir>`、`--json`）。
