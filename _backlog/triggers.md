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
| 自研域正当性（knowledge/growth/brain 已证缺口）是**钉位相对**的 | 维持自研（钉住 `dsh-v0.2.2-rc.5` 原生无等价物） | 每次 `pnpm sync-dsh` 推进钉位后，重评上游是否新增原生长期记忆 / 知识分级 catalog / 技能成长闭环等价物；出现即重议对应自研域存废（「自研正当」结论会随上游演进翻转） | [261210 收口卡](_archive/settled_issues/261210-package-seam-and-customization-surface.md) · [原生能力对照](_archive/research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md) |
| `cursor-acp` bundle 不认 Grok Build 权限形状（本机用 `--always-approve` 包装器绕行） | 维持包装器，不给 bundle 的 `dist` 打补丁；上游补形状即退役包装器与 `~/.zshenv` 标记块 | 每次升级 `dsh-bundle-cursor-acp`（`~/.dsh/profiles/web/node_modules/dsh-bundle-cursor-acp/package.json` 版本 ≠ `0.1.1`）后重跑[研究题里的 `matcher-check`](_archive/research/261211-grok-build-acp-permission-shape/261211-grok-permission-probes.md)；Grok 载荷不再返回 `undefined` 即退役 | [261211 结案卡](_archive/settled_issues/261211-grok-build-cursor-acp-wrapper.md) · [权限形状研究题](_archive/research/261211-grok-build-acp-permission-shape/README.md) |
| V2 门禁串行执行（`checks/verify/run-gates.ts`） | 维持同步串行，不拆子进程并发池 | `pnpm verify` 墙钟连续 3 次常规或 CI 运行 ≥ 30s（或任一单门 ≥ 10s），出现在 CI 绿 run 日志或本地 `pnpm verify` 计时 | [2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) |
