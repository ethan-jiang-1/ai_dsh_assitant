# triggers.md · 活触发器索引

> 性质：**账本**（随行更新，非章程）。保留两个核心机制——**索引行**与**扫一眼的义务**，不另设延后池。
>
> 延后不自动加行。触发的句子写在拥有该决定的 note 或关闭的卡上。这里只收一件事：
> 不在这张表上，后来的人会把已经否掉的做法再做一遍，而且那条条件是**工作里自己会撞上的一次观察**
> （一次跑、一份文件、一次 vendor 发布、一次审计）。一行一个观察，并写明它出现的地方。
> 「以后」「有空」「用户点名」「第一次给外人用」不收。常设指令已经在盯的，不收第二份。
>
> **扫描义务**：收割、走查、阶段收口时扫一眼；立新卡前的取代检查也扫。扫的是这几行，不是关闭卡全集。
> **写行**：同一次改动里，四错真的会发生、观察也只有一个。
> **删行**：触发到场，按写回规则以新卡重进后删行。裁决被推翻，改指向或删行。
> 下次扫的时候，如果必须先想起这张表才知道要看什么，这行就不是触发——删行，句子留在 owner 或关闭的卡上。

| 对象 | 裁决 | 触发条件（一次观察，出现在哪） | 家 |
|---|---|---|---|
| 文档词数预算 | 维持精简主干；全仓逐文档词数门禁不做 | `docs/` 里**同一类腐化再出现** | [policy.md](../docs/policy.md) · [2026-11-30-note-existence-number-and-doc-wordcount-gates.md](../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) |
| notes 树的深度 | 维持三层，不加第四层、不设集中索引 | 单一 `{lifecycle}/{class}` 目录超过约 15 篇，或一次体检里「找一条决定」要连读三篇以上（先查 note 粒度，再谈加层） | [2026-11-30-flat-note-tree-and-subdirectory-threshold.md](../notes/implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md) |
| 上游 glob 语义（`path`+含`/`组合静默返空；裸 `*` 全树匹配可撞 20MB） | 本仓绕行不补丁：workspace-discovery 技能约定 + persona 探测诚实条款；修法建议（path 给定时规范化 `**/<pattern>` 或根转相对）已登记上游 | 每次 `pnpm sync-dsh` 推进钉位后重跑 BUG-101/104 的 rg 最小复现（`rg --files --glob=...` 两式对照）；上游修好即退役技能绕行条款 | [BUG-101 归档卡](_archive/fixed_bugs/BUG-101-glob-path-plus-slashed-pattern-returns-empty.md) |
| 原生占位文案不可覆盖（`ctx.locale.register` 同名 namespace 抛错） | 本仓不改原生文案：保留原生输入框占位符（权限胶囊与 `/permission` 已在 V5.5 经 `cordis.patch.yml` 禁用），深度档改由同步原生 effort 消除矛盾 | 每次 `pnpm sync-dsh` 推进钉位后查 `@deepseek-ai/dsh-client-ui-conversation` 是否暴露 `placeholder.hero` 的可配置项/slot 覆盖点；上游给出即退役本行 | [BUG-129 归档卡](_archive/fixed_bugs/BUG-129-composer-depth-conflicts-with-native-low-and-dev-jargon.md) |
| 自研域正当性（knowledge/growth/brain 已证缺口）是**钉位相对**的 | 维持自研（钉住 `dsh-v0.3.0-rc.4` 原生无等价物） | 每次 `pnpm sync-dsh` 推进钉位后，重评上游是否新增原生长期记忆 / 知识分级 catalog / 技能成长闭环等价物；出现即重议对应自研域存废（「自研正当」结论会随上游演进翻转） | [261210 收口卡](_archive/settled_issues/261210-package-seam-and-customization-surface.md) · [原生能力对照](_archive/research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md) |
| V2 门禁串行执行（`checks/verify/run-gates.ts`） | 维持同步串行，不拆子进程并发池 | `pnpm verify` 墙钟连续 3 次常规或 CI 运行 ≥ 30s（或任一单门 ≥ 10s），出现在 CI 绿 run 日志或本地 `pnpm verify` 计时 | [2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) |
| 浏览器页签后缀（`DSH 本地构建` / `{}.DSH_CLIENT_TITLE`） | 不写 `<title>` MutationObserver 抢写 hack，切回 `locale.preference: zh` 后保留中文 `私人主理人 — DSH 本地构建`（`vendor/dsh/packages/client/ui-layout/lib/client.js` 在构建期把 `process.env.DSH_CLIENT_TITLE` 折叠为 `{}.DSH_CLIENT_TITLE`，且 `ctx.locale.register` 禁覆写 `common`） | 每次 `pnpm sync-dsh` 推进钉位后查 `@deepseek-ai/dsh-client-ui-layout` 是否开放运行时产品标题配置或 `document.title` 槽位 | [261221-ui-full-chinese-localization.md](_archive/settled_issues/261221-ui-full-chinese-localization.md) |
| 错误类别机制的 B 表与 kill criterion | 已结卡把效果复核移交 trigger：自 R8 起连续 3 轮审计后，`source: gate` + `source: e2e` 抓到产品缺陷仍为 0 就撤掉这套机制，不得继续叠加 | 每次审计轮收口时（R8 起）：用 `pnpm mistake:classes --recount` 对账新卡的 source 与 `classes`，回填 B 表四项 | [261223 错误类别注册表与类级棘轮](_archive/settled_issues/261223-mistake-class-registry-and-fix-discipline.md) · [错误类别注册表](ledgers/mistake-classes.md) |
| TLA+/Lean4 形式验证并发/竞态（M7） | 维持 11-29 的否决；本轮不重提 | 接下来 3 轮审计（R8 起）里 M7 仍是头号类别且已落地的三条棘轮未让该类收敛 | [2026-11-29 已否决：重型 eval / 覆盖率 KPI / VLM PR 门](../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) · [错误类别注册表](ledgers/mistake-classes.md) |
| 默认运行时升级 Node 26 | 维持 Node 24.x（`.nvmrc` / `engines.node` / 双 workflow），不升 Node 26 | 每次 `pnpm sync-dsh` 推进钉位后查 `vendor/dsh` 是否将默认 CI 运行时或产物要求切到 Node 26；或 Node 24 临近维护期结束；或出现确证仅 Node 26 可解的阻塞问题 | [2026-12-27 Node 模块编译缓存与 Node 24 策略](../notes/implemented/process/2026-12-27-node-compile-cache-and-node24-policy.md) |
| Layer 3 live 验收与 Track C 消融 | 第四轮已完成内容哈希 `prompt_sha` 切换、单轨 `cabinet-host` 55 例（`replay` 55/55、`noop` 0/55）及 `deepseek-flash` 分级 live 验收与 Track C 6×10 基线（`wave-d-track-c-repeat10` 60/60；未删任何提示词）；第三轮 `50×3` 历史门槛保持不变（`coreRedlineMinPassPowerK: 0.85`、`coreRedlineMinPassAtK: 1`、`maxSecurityMinefieldHits: 0`、`maxMinefieldHits: 2`） | Track C 非劣性消融触发：拟删改提示词/技能时，以现有 6×10 基线对照 `--gate-mode non-inferiority --ni-margin <m>` 实跑；未过前不得删提示词 | [261229 第四轮收口卡](_archive/settled_issues/261229-what-and-eval-round4-root-remediation.md) · [2026-12-29 Note](../notes/implemented/architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md) · [261228 第三轮收口卡](_archive/settled_issues/261228-what-and-eval-round3-behavior-contract.md) |
| 上游 `HttpFetchProvider` DNS TOCTOU（预检 DNS 与 socket 重解析分离） | 只读 `vendor/dsh` 不补丁：插件层 Layer 2 仅在 `tools/pre-execute` 预检，`undici.fetch` 连接时重解析并跟随同源 3xx；高安全部署须由网络层/出口 HTTP(S) 代理钉死 IP 兜底，伴生 MCP 自请求同属网络层责任 | 每次 `pnpm sync-dsh` 推进钉位后核对 `vendor/dsh/packages/web/web-fetch-http/src/provider.ts` 是否把预检 IP 钉入连接或暴露出站 lookup/egress 钩子；上游提供即退役本行并接入 | [261230 Wave 3 设计](_archive/research/261230-backend-robustness-audit/261230-wave3-data-memory-growth-design.md) · [security.md](../docs/contracts/security.md) |
