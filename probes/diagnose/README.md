# probes/diagnose/ —— 离线多席诊断与现场还原探针

> 纯只读、零模型调用、遵守双 home 铁律（默认指向 `runtime/harness-home`，绝不隐式读取 `~/.dsh`）。

- `diagnose-core.mjs`：纯逻辑分析核（经共用线性 RFC 8878 [`tools/dev/lib/zstd-frames.mjs`](../../tools/dev/lib/zstd-frames.mjs) 解码原生 `.jsonl` / 多帧 `.jsonl.zstd`、接入 `@deepseek-ai/dsh-session-log-export` 导出 Markdown 现场、对齐 `@deepseek-ai/dsh-session` 与 `dsh-session-stats` 口径含 `ttftMs`/`decodeMs`/`decodeTokens`、消费 `command/*` 与 `plugin:cabinet/*`、关联 V5 `shared/matters.json` + 专事子代理联邦拓扑并扫描 V3 + V5 共 13 类反模式异味与时间窗日志关联；`--cabinet` 以「主席位 + 全部绑定席位 + 全部未归档专事 + 同工作台根会话」多根联邦扫描，不再只追单棵可达树）。
- `diagnose-probe.mjs`：`pnpm diagnose` CLI 入口（支持 `--cabinet`、`--session <id>`、`--file <path>`、`--markdown` 导出会话文本、`--home <dir>`、`--json`，以及 `--live` 委托 [`tools/dev/dev-probe-core.mjs`](../../tools/dev/dev-probe-core.mjs) 执行活态进程/`session.lock`/黑匣子/`DSHInspector.getCordisTree` 现场快照；显式 `--session` 时维持单根语义）。
