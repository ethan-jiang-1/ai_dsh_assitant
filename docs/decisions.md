# 架构决策账本（V2–V3）

> 现行有效架构决策索引（`V2-D1..V2-D7` + `V3-D1..V3-D5`）；被否决的早期架构路线与防复犯教训见 [notes/rejected/2026-11-27-v1-pivot.md](../notes/rejected/2026-11-27-v1-pivot.md)。

| ID | 一句话决定 | 归属 |
|---|---|---|
| **V2-D1** | 执行路线 B 同仓硬切代：清出外部重型错配底座、旧工单/自绘外壳与过程噪音，门禁收口为高价值精兵门禁 | [2026-11-28-v2-cabinet-epoch-cutover.md](../notes/implemented/2026-11-28-v2-cabinet-epoch-cutover.md) · [policy.md](policy.md) |
| **V2-D2** | 双包分层且保留外层包名 `packages/dsh-smart-assistant/`（0.2.0）+ 内部零 DSH 依赖纯核 `packages/cabinet-core/`，`tsdown` 自闭内联 JS/`.d.ts` | [architecture.md](architecture.md) · [contracts/product.md](contracts/product.md) |
| **V2-D3** | 规矩硬守、席位声明式可配可复制：1 席 = 1 原生根会话，保留原生 `ui-sidebar`，运行时核心零示范席位 ID 硬编码 | [contracts/product.md](contracts/product.md) · [contracts/data-model.md](contracts/data-model.md) |
| **V2-D4** | 三档固定能力模板（`cabinet-general`/`cabinet-external`/`cabinet-sealed`）+ 禁用全局 `tool-working-directory` 与 4 个内置编程预设 | [contracts/presets.md](contracts/presets.md) · [contracts/security.md](contracts/security.md) |
| **V2-D5** | 宿主拆为通用 `cabinet-host` 与 Web 专有 `cabinet-roster`（Headless overlay 显式禁用后者）；核心零非闭包实验包硬依赖 | [architecture.md](architecture.md) · [contracts/presets.md](contracts/presets.md) |
| **V2-D6** | `typecheck` 改纯 `--noEmit` 杜绝污染 `lib/`，`build-freshness.mjs` 改为 Node + Browser 双端 `tsdown` scratch 字节比对 | [guides/dev-loop.md](guides/dev-loop.md) · [policy.md](policy.md) |
| **V2-D7** | 严守双 home 隔离（不碰 `~/.dsh`）、临时文件落 `runtime/tmp/`、`vendor/dsh` 只读钉位及 4 条 DSH 跨版本护栏 | [contracts/security.md](contracts/security.md) · [guides/bootstrap.md](guides/bootstrap.md) |
| **V3-D1** | 两层渐进显露（Layer 1 唯一声明式 `primary` 个人代理直达 + 唯一置顶；Layer 2 后台专席按需懒创建、经顶栏 `幕僚室` 胶囊掀盖与 1v1 直连）+ `.cabinet-desk` 根治 dev 仓指令/技能泄漏 | [2026-11-28-v3-personal-agent-progressive-cabinet.md](../notes/implemented/2026-11-28-v3-personal-agent-progressive-cabinet.md) · [contracts/product.md](contracts/product.md) |
| **V3-D2** | 非阻塞异步接单与自动回流：`cabinet_ask` 默认 `wait: false` + 跨席真并行 + 同席 `followup` 严格 FIFO + `primary` 默认 `reasoningEffort: 'low'`（`prepend: true`）+ 1.5s 合并 + `primaryAgent.followup()`（`form: 'notice'`，禁 `inject()`）+ `maxConsecutiveWakes=3` 熔断 + `dispatches.json` 重启标 `interrupted` | [2026-11-28-v3-personal-agent-progressive-cabinet.md](../notes/implemented/2026-11-28-v3-personal-agent-progressive-cabinet.md) · [contracts/security.md](contracts/security.md) |
| **V3-D3** | 动态 `confidentialRead` Lite-IFC：未触密且无附件/敏感载荷的纯公网检索免弹窗直通记 `allowed-clean-query`；读机密/授权私有目录或收 `cabinet-sealed` 结果后动态置位，外发公网必弹原生 SHA-256 审批卡 | [contracts/security.md](contracts/security.md) · [2026-11-28-v3-personal-agent-progressive-cabinet.md](../notes/implemented/2026-11-28-v3-personal-agent-progressive-cabinet.md) |
| **V3-D4** | 来源分轨活记忆 + B8 兼容增量同步：`primary` 挂载 `remember_preference`（干净轮直写+1-click 撤回，污点轮入轻确认队列）；45s 后台巩固仅抽 `source.kind==='user'` 原话；经 `agent/pre-step` 附加 `≤400 chars` `cabinet-memory-notice` 保住 Prompt Cache | [contracts/presets.md](contracts/presets.md) · [contracts/data-model.md](contracts/data-model.md) |
| **V3-D5** | 活收件箱 + 极薄原生客户端红线：`DeskInboxWatcher` 监听 `<deskDir>/inbox/` 经 `conversation.composer.dock`（无事 0px）按需浮出；客户端全源码继续严守 `<1,000` 行并由单测机械锁死 | [architecture.md](architecture.md) · [2026-11-28-v3-personal-agent-progressive-cabinet.md](../notes/implemented/2026-11-28-v3-personal-agent-progressive-cabinet.md) |
