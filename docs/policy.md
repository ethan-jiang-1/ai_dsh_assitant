# 工程治理与 V2 精兵门禁（Policy）

> 本仓沿用 DSH 工程纪律，以 **高价值精兵门禁（`pnpm verify`）** 守住物理边界、构建新鲜度、安全隔离与文档协作，搭配全仓类型感知静态检查 `pnpm lint`（`oxlint --type-aware --disable-nested-config` + `sonarjs` + `@stylistic`）、零克隆检查 `pnpm dup`（`jscpd`）与本地双速防线 `pnpm install-hooks`（`pre-commit` + `pre-push`），保持精简可维护，全部配备负例单测（[`tests/checks/v2-gates.test.ts`](../tests/checks/v2-gates.test.ts)）。

## 一、V2 精兵门禁总表（共 16 项 + `wiring` 元门禁）

| 编号 | 分组 | 门禁职责 | 实现核 |
|---:|---|---|---|
| 01 | 架构边界 | `cabinet-core` 零 `@deepseek-ai/*` 依赖 + 运行时核心零示范席位 ID 硬编码 | `checks/gates/architecture-boundary.ts` |
| 02 | 架构边界 | 5 条 DSH 跨版本护栏（禁 `agents.roots()` / `agents.resume()` / `settings.register()` / 直写会话 JSONL 文件；官方 `ignorable: true` `appendPluginRecord` 只读迹线除外；`MessageSourceMap` 交叉 `& ContextFormed`；function 插件入口 `src/index.ts` / `src/roster.ts` 与纯 ESM `src/client/index.ts` 只具名导出协议符号且禁 `export default`——`Loader.unwrapExports` 偏取 `.default`，DSH postmortem 0001）；`pluginEntryExtraExportProblems`（TS Compiler API 校核 `src/index.ts`、`src/roster.ts` 与纯 ESM `src/client/index.ts` 对外导出闭集，宿主入口仅允协议导出与 Cordis `Service`/`Error` 子类、客户端入口禁 `export default` / `export *` / `__ModuleLoader__` 手写封装）、`unknownCastRatchetProblems`（`checks/gates/unknown-casts.baseline.json` AST 指纹棘轮禁增 `as unknown` / `<unknown>`）、`clientDomainGraphProblems`（`packages/dsh-smart-assistant/src/client/` Layer 0 `contract/` 与 Layer 1 域目录 `board/` / `reader/` / `panels/` / `conversation/` 单向依存隔离）；外加协议常量防漂移、主机单一 FS/记忆写门面防绕过（禁 `verify-tool.ts` 裸调 `readFileSync`、禁绕过 `host-fs-gateway.ts` 直写受保护记忆文件）、模块顶层 `await` AST 守卫（禁 `await`/`for await`/`await using`）、客户端 XSS / API 错误 / 裸 `.toISOString()` / `crypto.randomUUID()` & `node:crypto` / `data-dsha-surface` 单主权 / AST 文档相对路由（禁根绝对 `/api/*`、`/plugins/*` 与 `location`-base 拼路径）防回潮（全量覆盖 `.ts` + `.tsx`），以及 `tests/` 全仓禁止 `FakeAgent` / 私域 `ctx.provide` 假注入（含收紧后禁止新增 `sessionController`/`workspaceRegistry`/`schedule`/`connection`/`sessionQuery` 假注入及客户端散装 `sessions`/`remote`/`modelDirectories` 覆盖）；核心扫描均配 `nonEmptyCorpusProblems` 空语料自保、契约镜像漂移守卫（`contractMirrorProblems`：`contract/contracts.ts` 中 6 个与上游同名的接口逐成员核对——不得声明宿主没有的成员，也不得把上游必填项写成可选；镜像承诺更宽会诱导代码处理不可能发生的情况）| `checks/gates/architecture-boundary.ts` |
| 03 | 架构边界 | 严禁禁用原生 `ui-sidebar` | `checks/gates/architecture-boundary.ts` |
| 04 | 架构边界 | 三档能力预设物理隔离（禁全局 `tool-working-directory`、`external` 无 Shell/跨库检索、`sealed` 无外网/Shell、`tool-subagent` 禁选外部预设、禁 `skill-filesystem` 旁路挂载 `cabinet/skills`） | `checks/gates/architecture-boundary.ts` |
| 05 | 宿主构建 | `vendor/dsh` 只读洁净（禁任何修改与未跟踪文件、强制 detached 精确 tag 态）与钉位校验 + semver 发布 Tag 一致性（`pnpm verify:fast` 必跑，豁免 `archive/*`；打发布 tag 后自动激活校核） | `checks/gates/vendor-release.ts` |
| 06 | 宿主构建 | `@deepseek-ai/*` peer 依赖、`cabinet-core` 不进 `dependencies`、`package.json` 的 `--noEmit` / `cabinet-core` typecheck 与 `prepack` / `prepublishOnly` 产物与 `workspace:` 防线声明、`engines` 与 `release-verification.json` 钉位、**实际运行的 Node 满足 `engines.node` 下界**（`nodeRuntimeProblems`：低于下界即红并指向仓根 `.nvmrc`，因为 Node 22 上的其余门禁结论不具代表性）、`tsconfig.base.json` 双向路径对齐、`tsconfig.tsx.json` 新鲜度、`tsconfig.scripts.json` 零 `exclude` 盲区（实际类型检查由 `pnpm typecheck` 执行，涵盖 `cabinet-core`、`dsh-smart-assistant`、`tsconfig.test.json` 与统一全严格 `tsconfig.scripts.json` 共 4 份配置），外加 `languageDisciplineProblems`（仅锁定 `PERMANENT_NON_TS_ALLOWLIST` 3 组永久 Class B/C 闭集：`bootstrap.mjs`、`tools/dev/dev-tab-diag/{index,client}.js` 与 `tools/dev/*.sh`，零过渡豁免，阻断任意未登记 `.mjs`/`.cjs`/`.js`/`.sh`/`.py`/`.d.mts`）与 `exportJsdocProblems`（校验无 `./src/*` 逃生口的发布入口及其导出类公开成员 JSDoc 完备性） | `checks/gates/vendor-release.ts` · `checks/gates/resolution.ts` |
| 07 | 宿主构建 | 双端 `tsdown` scratch 字节新鲜度校验（缺失 `lib/` 必红，Node + Browser）、浏览器 CJS 模块装载器安全，以及 `Gate 7b` 结构纯净度与样式卫生守卫：`CLIENT_PLATFORM_MODULES` 11 项白名单与 AST import 校核（禁 `node:*`，`cabinet-core/types` 仅允 `import type`）、禁回退 `theme-styles.ts` / `*.styles.ts`、CSS Modules 单行 `<= 320` 字符与 `[class*=]` `= 0` / `!important = 0`、纯 ESM 入口校核，以及产出 `lib/client/index.js` `new Function` / `__ModuleLoader__.load` / AST 零顶层 ESM / `require` 严格闭集校验 | `checks/gates/build-freshness.ts` |
| 08 | 宿主构建 | YAML 组合解析（含 `disabled: !!js` 语法/元数据 `vm.Script` 守卫）、核心零非闭包实验包/目录选择器/`office-kit`/`skill-office`、override 台账与 `cordis.patch.yml` 双向一致且全部裸覆盖/Headless 禁用 ID 真实存在于 `vendor/dsh/packages/bundle/`、exports 目标（含 `./client` ↔ `dsh.client` 双向自洽）校验、Headless 禁用 `cabinet-roster` 且与 `cordis.patch.yml` `cabinet-general` 核心段及移除工具集同源（`headless.patch.yml` 真实校验、禁与自身比对的同义反复）、随包蓝图 `packs/` 单源契约校验（经 `cabinet-cli.ts validate --json`）、Gate 8c 客户端 `SlotMap` 目标键 TS AST 跨仓对账（`clientSlotTargetProblems`）、以及 Gate 8d 客户端 `.ts` / `.tsx` / `.css` `--dsw-*` CSS 变量存在性与 `[class*="..."]` 禁令（`clientStyleTokenProblems`）；核心语料均配 `nonEmptyCorpusProblems` 自保 | `checks/gates/composition.ts` |
| 09 | 安全隔离 | 双 home 铁律：维护与探针脚本永不继承日用 `~/.dsh` | `checks/gates/safety-isolation.ts` |
| 10 | 安全隔离 | 临时文件只落 `runtime/tmp/` 且经 `tools/dev/tmp.ts` 单一入口登记分配（禁裸 `/tmp/`、`os.tmpdir()` 与绕过 `tmp.ts` 手拼路径） | `checks/gates/safety-isolation.ts` |
| 11 | 安全隔离 | `.gitignore` / 跟踪残留 / 文件体积上限 + 零本机绝对用户路径 | `checks/gates/commit-safety.ts` · `checks/gates/safety-isolation.ts` |
| 12 | 安全隔离 | 发布包自闭性与裸 ESM 导出：`src/` 不越界不提 `vendor/`，`lib/` 零残留 `cabinet-core` 说明符，Built JS/ESM 相对导入闭合校验（`publishedClosureProblems`，确保每个 `./`/`../` 目标真实存在且落入 `package.json` `files[]` 发布闭合，含空语料自保），Node 产物对 `@deepseek-ai/*` 的全部具名导入必须在真实运行时导出中存在，外加 `nodeNextTypesProblems`（校验 `packages/dsh-smart-assistant/lib/**/*.d.{ts,mts}` 相对说明符显式扩展名并在临时 `NodeNext` 消费工程中通过 `tsc --noEmit`） | `checks/gates/self-containment.ts` |
| 13 | 文档协作 | 现行 `docs/` 与核心入口/方法/技能/拥有者页（`AGENTS.md`、`README.md`、`packages/{README.md,cabinet-core/README.md,dsh-smart-assistant/{README,AGENTS}.md}`、`notes/{README,AGENTS}.md`、`notes/*/AGENTS.md`、`_backlog/{AGENTS,README,methods}`、`checks/**` / `tests/` / `probes/` / `tools/` 的 `README.md`、`.agents/skills/*/SKILL.md`）的相对链接与 `docs/` 反引号仓内路径全部存在 | `checks/gates/docs-collab.ts` |
| 14 | 文档协作 | `docs/` 严禁链接回内部 `_backlog/`；随包分发的 `packages/dsh-smart-assistant/README.md` 严禁指向 `_backlog/`、仓内 `notes/` 或任何跳出包根（`../`）的相对链接 | `checks/gates/docs-collab.ts` |
| 15 | 文档协作 | `_backlog/` 活跃 issue（frontmatter `status:`、双向索引、行内/独立 `可关闭：是` 或已结卡滞留活跃区拦截及切片台账未竟项拦截）、活跃 research 双向索引、活跃 bugs（frontmatter / 严重级闭集 / 双向索引 / `Next BUG ID`）一致 | `checks/gates/docs-collab.ts` |
| 16 | 文档协作 | Agent Note 树/格式（含 `implemented/` 计划体行内词）/正文引用/按类目活拥有者入链/ADR 找法基线（`.rgignore`、四层宪章与 6 处入口指针）/非 Markdown `notes/` 死指针/冻结归档（`notes.ts`）+ 技能 frontmatter 与策展技能纯英文校验（`docs-collab.ts`） | `checks/gates/notes.ts` + `checks/gates/docs-collab.ts` |

外加 1 条元门禁（`wiring`）：确保 `checks/verify/verify-checks.ts` 导出的每个门禁核都被 `checks/verify/run.ts` 真实调用，绝无空转死门禁。日常质量底线同时由 `.oxlintrc.json`（`pnpm lint`）、`.oxlintrc.staged.json`（`pnpm install-hooks` 托管 `pre-commit`）与 `.jscpd.json`（`pnpm dup`）把守。

## 二、DSH 平台偏离与适配原则

1. **`vendor/dsh` 绝对只读与唯一人类上游同步铁律（最高宪章）**：严禁修改、新增、删除、打补丁、切出分支或私动 `vendor/dsh/` 内任何文件与子模块 `HEAD`；上游限制只能在本仓适配层绕行或记录上游反馈。**任何对 `vendor/dsh/` 钉位的调整，必须由人类维护者明确、确定性、显性化提出要求，且唯一允许的手段是执行 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步**（由 Gate 5 与 `sync-dsh` 机械阻断）；
2. 任何对 `vendor/dsh` 原生行的覆盖（裸 `- id:`）都必须登记于 [contracts/product.md](contracts/product.md) 覆盖台账，并接受 Gate 8 校核；
3. 任何可选体验外挂（浏览器、语音、可视化、提示音）必须独立安装，不得污染核心闭包；
4. 已被取代或证伪的旧门禁、死脚本与失效文档不滞留 HEAD，经提炼的防复犯理由统一沉淀至 `notes/rejected/{class}/`；
5. **冻结纯文档/账本类元门禁扩张**：新增机械门禁必须直接消灭可复现的产品级缺陷类并配 `tests/checks/` 负例红测，不再扩建脱离运行时行为的纯文档/台账元门禁。

## 三、关键决策与已否决路线（唯一正本在 `notes/`）

- **治理与门禁决策正本**：[防漂移机械门禁固化](../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) · [Agent Note 体系采纳与单一事实源](../notes/implemented/process/2026-11-30-agent-note-system-adoption.md) · [纯二层 ADR 脉络、统一找法与负知识闭环](../notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md)
- **已否决禁区（重提前先读重启条件）**：[散文数字正则门禁 / Note 存在性门禁 / 配额归档 / 逐文档词数硬门禁](../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)
