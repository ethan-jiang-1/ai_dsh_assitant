# `checks/gates/` — V2 16 条精兵门禁纯核

> 全集规则、编号与证据层级见 [`docs/policy.md`](../../docs/policy.md)。Gate 1–4（`architecture-boundary.ts`）与 Gate 13–16（`docs-collab.ts`、`notes.ts`、`backlog-ledger.ts`、`markdown.ts`）的核集合与行数上限已在 [`checks/verify/gates.baseline.json`](../verify/gates.baseline.json) 机械冻结（见 [`docs/policy.md`](../../docs/policy.md) §二.5）。

| 文件 | 守卫主题 |
|---|---|
| `architecture-boundary.ts` | 门禁 1–4：`src/core` 零 `@deepseek-ai/*` 导入与核心零硬编码示范席位 ID、运行时 `src/` 只经 8 个按域 barrel（`<domain>/index.ts`）或 `types.ts` 触达纯核，禁 `core/index.ts` 聚合桶与 `cli.ts`（仅测试可经聚合桶，CLI 脚本可经 `cli.ts`；同一护栏覆盖 tests/tools/checks/probes；`coreBarrelAccessProblems` 含可静态求值的动态 `import()` 判定；runtime `src/`/`tests/` 不可解析即红，仅 `tools/`/`checks/`/`probes/` 开发脚本豁免 opaque dynamic import）、5 条 DSH 跨版本护栏（含 `pluginEntryExtraExportProblems` 入口导出闭集且禁 `export default`）、`unknownCastRatchetProblems`（配合 `unknown-casts.baseline.json` 禁增 `as unknown`）、`asNeverCastRatchetProblems`（配合 `as-never-casts.baseline.json`：生产源码 0，遗留测试夹具只降不升）、`deprecatedSuppressionProblems`（配合 `deprecated-suppressions.baseline.json`：上游弃用 reader「存量可留、新增禁止」，抑制按被抑制调用指纹只减不增）、`clientDomainGraphProblems`（客户端域分层依赖守卫）、协议常量防漂移、客户端反模式、测试区禁私域脆 Mock、保留原生 `ui-sidebar` 与三档能力预设物理隔离 |
| `vendor-release.ts` | 门禁 5 & 6a：`vendor/dsh` 只读洁净与 pin 簿记一致、semver tag 版本对齐（豁免 `archive/*`）、`@deepseek-ai/*` peer 姿态、根 typecheck 跑纯核独立程序 `packages/dsh-smart-assistant/tsconfig.core.json`、`--noEmit` / `prepack` / `engines` 与 `release-verification.json` 校验 |
| `resolution.ts` | 门禁 6b & `wiring` 元检查：`@deepseek-ai/*` import 与 `tsconfig.base.json` 双向解析、`tsconfig.tsx.json` 新鲜度、`tsconfig.scripts.json` 零 `exclude` 盲区、`languageDisciplineProblems`（锁死 `PERMANENT_NON_TS_ALLOWLIST` 3 组永久 Class B/C 非 TS 闭集，阻断任意新 `.mjs`/`.cjs`/`.js`/`.sh`/`.py`/`.d.mts`）、`exportJsdocProblems`（严格公开导出包 JSDoc 校核）与 `verify-checks.ts` 接线零漏接 |
| `build-freshness.ts` | 门禁 7：Node + Browser 双端 `tsdown` scratch 字节新鲜度、浏览器 CJS 装载器安全、`PLATFORM_MODULES` AST 纯净度与 CSS Modules 样式卫生（Gate 7b） |
| `composition.ts` | 门禁 8：bundle patch 数组与 `power-user.overlay.yml` YAML 合法与红线守卫、核心零非闭包实验包、vendor 覆写台账、导出子路径目标存在性、Headless 禁用 `cabinet-roster`、persona 单源生成 freshness（`generatedPersonaProblems`）、图谱新鲜度与 Gate 8c/8d `SlotMap`/CSS 变量 Token 校验 |
| `safety-isolation.ts` | 门禁 9–10 & 11b：双 home 不碰 `~/.dsh`（覆盖 `checks`/`tools`/`probes` 的 TS/JS 与 shell；shell 须 source `tools/dev/env.sh`，进程内隔离 home 只走 `tools/dev/dsh-home-env.ts` 的 `swapDshHomeEnv`）、临时目录经 `tools/dev/tmp.ts` 落 `runtime/tmp/`、工作树文本与配置零宿主机绝对用户路径 |
| `commit-safety.ts` | 门禁 11a & 11c：`.gitignore`、工作树构建/运行残留与单文件体积上限（`1 MiB`，`pnpm-lock.yaml` 豁免）；仓根目录闭集 `ROOT_DIRECTORY_OWNERS` + `rootLayoutProblems`（取样自 `git ls-files --cached --others --exclude-standard`，未登记的入库仓根目录即红并点名，已登记但无入库文件同样报红；安装手册溯源已移至 `checks/release/dist-freshness.ts`） |
| `self-containment.ts` | 门禁 12：发布包源码自闭合（零越出包界、零 `vendor/` 依赖，AST 区分模块说明符/调用实参与模型可见 prose）与 `lib/**/*.{js,d.ts}` 发布闭合、Node 产物 `@deepseek-ai/*` 具名导入运行时存在性，以及 `nodeNextTypesProblems`（`lib/` `.d.ts` 扩展名与外部 `NodeNext` 消费型检） |
| `docs-collab.ts` | 门禁 13–15 与 16 的技能半边：文档与入口 Markdown 断链及 `docs/` 反引号路径、`docs/` 禁回链 `_backlog/` 与分发包 README 禁越出包根、`_backlog/` 活跃 issue/research/bugs 索引与关闭守卫（含活跃 research 至少一个现存非归档消费者）、`triggers.md` 与归档索引弟兄链、技能 frontmatter 与策展技能纯英文 |
| `backlog-ledger.ts` | 门禁 15 与归档代谢共享账本纯核：`_backlog/_archive/ledger.json` schema v1、BUG 区间压缩/查询、单调水位线与盘上互斥校验（不经 `verify-checks.ts` 重导出） |
| `notes.ts` | 门禁 16 的 Agent Note 半边：`{lifecycle}/{class}/` 封闭树、头部块/状态文法/骨架/强制备选/计划体拦截、正文引用、按类目活拥有者入链、ADR 找法基线、非 Markdown 死指针与归档只追加封条 |
| `markdown.ts` | 跨文档门禁共享的 CommonMark 轻量解析原语（换行归一化、围栏/HTML 注释/行内代码剥离、链接提取与表格解析） |
| `shared.ts` | 跨门禁只读遍历、YAML 解析、注释剥离与直接执行守卫原语 |
