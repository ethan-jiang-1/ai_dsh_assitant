---
status: 已结
opened: 2026-12-08
settled: 2026-12-08
---

# 收口：ts-01..03 战役第三方审计后的纠错与机械补强

> 立卡：2026-12-08 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 全链 `pnpm check` + `pnpm probe:gates` 真跑 + 逐条 AC 对照磁盘 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 在 TS 对齐战役收口后要求「第三方视角复核交付质量与声明一致性，发现即修并自主推进」（本轮对话点名授权全量执行）。
> 去向说明：核心纠错对象是既有 Note [`2026-12-08-client-contract-mirror-boundary.md`](../../../notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md)（该决定已有 owner，就地纠正其事实依据，不新建重复 Note）；其余为门禁、脚本与现行文档就地修正。按 [`2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 默认 `none`。

## 外部结果三要素

- **触发**：维护者要求对已结的 [ts-01](./261207-ts-01-oxlint-gates-and-product-cleanup.md) · [ts-02](./261207-ts-02-client-dual-face-tsx-and-css-modules.md) · [ts-03](./261207-ts-03-scripts-and-checks-ts-convergence.md) 与 [cleanup](./261208-ts-campaign-cleanup.md) 四卡做第三方视角复核，发现缺陷即修。
- **用户与维护者得到**：一条**建立在真实理由上的**契约镜像决策 Note（而非靠「上游没有这些类型」这个已被证伪的前提）；一道**拦得住** Node 22 的机械门禁（当前 README 声明不支持 Node 22，但全仓无任何强制）；`pnpm check` 收尾地板真正包含 `lint` 与 `dup`，且 `pnpm lint` 的告警不再能静默通过；Gate 2 的入口语料不再 fail-open；`pnpm probe:gates` 的覆盖声明与实测一致；以及一处系统性文档漂移的清除（旅程数、客户端打包形态、工具清单、诊断动词、探针条数、e2e 后缀）。
- **完成条件**：`pnpm check && pnpm probe:gates` 在 Node 24 全绿，`git -C vendor/dsh status --short` 为空，新增门禁有「先红后绿」负例，全部切片台账行 `已验收`。

## 当前情况（审计实测，基线 `57d56fd`）

1. **Node 运行时界定只声明不强制**：[`README.md:14`](../../../README.md) 写明 `>=24.9.0`「不再支持 Node 22」，但仓内无 `.nvmrc` / `.node-version`；`engines` 在 pnpm 下仅 WARN。实测默认 shell 为 **v22.23.5** 时 `pnpm build/typecheck/lint/dup/verify` 全绿——即在不被支持的运行时上，门禁照样给绿灯，证据不可移植。
2. **lint / dup 不在任何持久地板**：[`package.json`](../../../package.json) `check` = `typecheck && test && verify`，[`ci.yml:44`](../../../.github/workflows/ci.yml#L44) 只跑 `pnpm check`。0 告警是一次性手工证据。
3. **告警不可能变红**：`pnpm lint` 无 `--deny-warnings`，oxlint 仅对 error 非零退出；`.oxlintrc.json` 中 `react/exhaustive-deps: "warn"` 与 `reportUnusedDisableDirectives: "warn"` 因此永久不可失败。
4. **Gate 2 入口语料 fail-open**：[`run.ts:183-184`](../../../checks/verify/run.ts#L183-L184) 中 `clientSources`/`hostSources`/`testSources` 均套 `nonEmptyCorpusProblems`，`pluginEntries` 与 `castScanFiles` 未套；入口改名即「零文件通过」。
5. **探针覆盖声明失真**：[`commands.md:56`](../../../docs/reference/commands.md#L56) 称「给每道门注入一条专属缺陷」，实测 18 条探针的 `gate:` 仅覆盖 `2,8,10,11,13,14,15,16`（8/16）；[`tools/maintenance/README.md:8`](../../../tools/maintenance/README.md#L8) 又写「15 条」。
6. **契约镜像 Note 的立论依据被证伪**：[note:18](../../../notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md) 断言 `SidebarRightTabDefinition` / `SidebarRightTabInfo` / `SidebarRightTabActions` / `SlotsRegistry` / `CommandContribution` 「在 vendor 客户端 `.d.ts` 与源码中都不存在」。实测 4/5 存在且公开导出（`ui-sidebar-right/lib/types/client/index.d.ts:10-11`、`ui-commands/lib/types/client/index.d.ts:17`），仅 `SlotsRegistry` 属实；真正障碍是这些包未进本包 `peerDependencies` 且 client 叶 `paths: {}`。该 Note 第 25 行自设证伪条款（「上游若真的导出这些契约…先修正本 Note 的 `## Decision`」），条件已满足。镜像本身亦已漂移：`contracts.ts` 的 `SidebarRightTabDefinition` 把 `priority` 写为必填（上游可选），并缺 `multiple?` / `keepMounted?`。
7. **文档/技能声明漂移 9 处**：旅程数三处互斥（`commands.md:30` J1–J10、plugin `README.md:76` J1–J11、`client-ui-contribution/SKILL.md:60` J1–J11，实为 J1–J12）；浏览器产物形态三处称 IIFE（根 `README.md:28`、`packages/README.md:20`、`commands.md:13`），实为 `format: 'cjs'` + `__ModuleLoader__.load` 工厂；`tools/README.md:13` 漏 `cabinet-cli.ts`；`run-ops.md:26` 漏 `inspect` 动词；`pre-push-evidence/SKILL.md:33` 称 e2e 覆盖 `*.e2e.{ts,mjs}`（车道只认 `.e2e.ts`）；`client-ui-contribution/SKILL.md:26` 漏 `contract/hooks.ts`；`commands.md:12` 把 `pnpm dup` 写成只扫 `packages`。
8. **卫生残渣**：[`icon.svg:2`](../../../packages/dsh-smart-assistant/icon.svg#L2) 注释指向已删除的 `src/client/chrome/brand.ts`（真身 `board/brand-and-home.tsx`）；3 个新文件为 `0600`；归档索引摘要仍写「180s→300s」（实为 `600_000`）。
9. **收尾地板的墙钟被一处设计浪费主导**（Node 24.23.0 实测）：`pnpm test` 235s、`pnpm probe:gates` 194s，而 `pnpm check` 同时付这两笔。根因有二：
   - [`probe-gates.ts:126`](../../../tools/maintenance/probe-gates.ts#L126) 每条探针都跑**完整** `run.ts --fast`（19 次全量：1 次基线 + 18 次探针），而一条探针只关心**它自己那道门**；
   - [`gate-sampling.test.ts:60`](../../../tests/checks/gate-sampling.test.ts#L60) 在测试里再跑一遍整套探针（单文件 **187.5s**），vitest 墙钟 ≈ 最慢单文件，所以整个 `pnpm test` 被它顶住（其余 69 文件并行只占 ~48s）。
   `run.ts` 现仅支持 `--fast`（[:97](../../../checks/verify/run.ts#L97)），没有「只跑某道门」的能力——这是可做的收窄点。

## 已知与未决

- **ADR 三步核查**：已查 [`docs/policy.md`](../../../docs/policy.md)（Gate 6/7b/13/16 口径）、[`docs/architecture.md`](../../../docs/architecture.md)、[`docs/reference/commands.md`](../../../docs/reference/commands.md)、`notes/rejected/` 与 [`_backlog/triggers.md`](../../triggers.md)。无与「运行时版本强制 / 告警即失败 / 探针覆盖」相关的否决禁区；与 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（新守卫折入既有门禁分组并接线）一致。
- **已拍板关键细节**：
  - Node 强制折入 **Gate 6**（该门已承载 `languageDisciplineProblems` 与 `exportJsdocProblems`，是工具链/解析兜底门），不新开 Gate 17，避免「16 条门禁」的全仓口径连锁改动。
  - `--deny-warnings` 只加在**全量** `pnpm lint`；`lint:staged`（`pre-commit` 快路、`typeAware: false`）保持宽松，避免提交期因需类型信息的规则抖动。
  - `dup` **不纳入 `tests/`**：实测纳入后出现 `80` 处克隆（`870` 行 / `0.97%`），绝大多数是夹具样板。改为把「语料范围」在文档里说准，而不是把噪声变成红灯。
  - 归档卡正文**冻结不改**（[归档规则](../README.md) 只允许修位移断链）：cleanup 卡的重复 `## 已知与未决` 标题作为残留记录，不动其正文。

## 详细实施步骤

### S1 · Node 运行时界定落地
1. 新增仓根 `.nvmrc`（内容 `24`）。
2. 在 [`checks/gates/resolution.ts`](../../../checks/gates/resolution.ts) 新增 `nodeRuntimeProblems({ required, actual, source })`：解析 `engines.node` 下界 major，与 `process.versions.node` 比较，不足即报错并给出可执行提示（`nvm use` / `.nvmrc`）。
3. 接入 Gate 6 并扩展该门标题；[`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts) 补正/负控（低版本必红、满足必绿）。
4. 同步 [`README.md`](../../../README.md) 运行前提段与 [`AGENTS.md`](../../../AGENTS.md) 手工五步（补 `nvm use`）。

### S2 · lint / dup 进持久地板且告警不可静默
1. [`package.json`](../../../package.json)：`check` → `typecheck && lint && dup && test && verify`；`lint` 与 `lint:fix` 加 `--deny-warnings`。
2. [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml) 门禁名与步骤同步（若 `check` 已覆盖则只改名）。
3. 同步 `pnpm check` 的口径描述：[`AGENTS.md:67`](../../../AGENTS.md#L67)、[`docs/reference/commands.md:24`](../../../docs/reference/commands.md#L24)、[`pre-push-evidence/SKILL.md:77`](../../../.agents/skills/pre-push-evidence/SKILL.md#L77) 与 `:90`。

### S3 · 门禁自保加固
1. [`run.ts`](../../../checks/verify/run.ts) 为 `pluginEntries` 与 `castScanFiles` 补 `nonEmptyCorpusProblems`。
2. [`commands.md:56`](../../../docs/reference/commands.md#L56) 改为陈述真实覆盖（8 道门 / 18 条探针），[`tools/maintenance/README.md:8`](../../../tools/maintenance/README.md#L8) 由「15 条」改为真实条数与覆盖门清单。
3. 为 Gate 1（`cabinet-core` 零 `@deepseek-ai/*` 依赖）新增一条 prove-it-red 探针，把覆盖抬到 9 道门。

### S4 · 契约镜像 Note 纠错与镜像对齐
1. 重写 Note 的 `## Decision` 第 2 点：陈述真实障碍（包未进 `peerDependencies`、client 叶 `paths: {}`）；保留「镜像即边界」的结论但换掉被证伪的理由。
2. 补一条后果：镜像已相对上游缩水（`priority` 必填、缺 `multiple?` / `keepMounted?`），对齐形状不需要 `import type`。
3. 就地修正 `## Alternatives considered` 与 `## Testing`（只列真跑过的命令）。
4. [`contracts.ts`](../../../packages/dsh-smart-assistant/src/client/contract/contracts.ts) 的 `SidebarRightTabDefinition` 对齐上游形状：`priority` 改可选，补 `multiple?` / `keepMounted?`。

### S5 · 文档 / 技能声明漂移批量修正
按「当前情况」第 7 条逐处改准；旅程统一为 J1–J12，浏览器产物统一为 CJS 模块工厂（`__ModuleLoader__.load`），工具与动词清单补全，e2e 后缀改为 `.e2e.ts`，`dup` 语料范围说准。

### S6 · 卫生残渣
1. [`icon.svg`](../../../packages/dsh-smart-assistant/icon.svg) 注释改指 `board/brand-and-home.tsx`。
2. 三个 `0600` 文件 `chmod 644`。
3. 归档索引摘要 `300s` → `600s`。

### S7 · 探针与收尾地板的墙钟收窄
1. [`run-gates.ts`](../../../checks/verify/run-gates.ts) 的 `runChecks` 增加 `only?: readonly string[]`：按 `gate NN` 前缀匹配，显式选中时不受 `--fast` 的 `slow` 跳过影响，`wiring` 不参与匹配（默认行为不变）。
2. [`run.ts:97`](../../../checks/verify/run.ts#L97) 增加 `--gate <n>`（可重复或逗号分隔），与 `--fast` 正交。
3. [`probe-gates.ts:126`](../../../tools/maintenance/probe-gates.ts#L126) 每条探针改跑 `run.ts --gate <probe.gate>`；基线仍跑全量（它要报告「几道门本来就红」）。
4. [`gate-sampling.test.ts`](../../../tests/checks/gate-sampling.test.ts) 语义不变（仍压整套探针），收窄后自然变快；把注释里的实测包线与超时下调到留足余量的新值。
5. 记录 `pnpm test` / `pnpm probe:gates` / `pnpm check` 的前后墙钟。

### S8 · 收口
全链 `pnpm check && pnpm probe:gates`、`git -C vendor/dsh status --short` 为空、切片台账全绿后翻 `可关闭：是` / `status: 已结` 并 `git mv` 归档，同步两边清单。

## 方案与取舍

- **为什么纠正 Note 而不是补做镜像替换**：Note 自设的触发条件是「上游若真的导出这些契约」。实测确为真，但替换的前提是先把 `dsh-client-ui-sidebar-right` / `dsh-client-ui-commands` 纳入依赖并解决 client 叶解析；那是独立架构变更，超出本次收口，且会动 `peerDependencies`（Gate 6 守卫面）。本次只纠正错误前提与已发生的漂移，并把「何时才谈替换」写准。
- **为什么 Node 强制落成门禁而不是运行时 `process.exit`**：门禁有 `probe:gates` 负向对照与 `v2-gates.test.ts` 红绿证明，`process.exit` 没有；且门禁失败会出现在 `pnpm verify` 的统一报告里，可被 CI 直接消费。
- **为什么不在 `tests/` 上压克隆**：80 处克隆中绝大多数是测试夹具的重复样板，压它们会制造大量纯粹为门禁服务的抽象，与 [`docs/testing.md`](../../../docs/testing.md) 反对「为指标而测试」的口径冲突。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | Node 低于 `engines.node` 下界时机械报红 | Deterministic logic | `.nvmrc`、`checks/gates/resolution.ts`、`checks/verify/run.ts` | `nodeRuntimeProblems` 在 Gate 6 接线；Node 24 上 `pnpm verify` 绿 | 负控：传入 `required: '>=24.9.0'` + `actual: '22.23.5'` 必红，`actual: '24.23.0'` 必绿，单测在 `v2-gates.test.ts` | `pnpm verify` · `pnpm test:checks` | none |
| **AC2** | `pnpm check` 覆盖 lint 与 dup，且告警能失败 | Deterministic logic | `package.json`、`ci.yml` | `check` 依次含 `typecheck`/`lint`/`dup`/`test`/`verify`；`lint` 含 `--deny-warnings`；全量绿 | 负控：人为引入 1 条 warn 级诊断时 `pnpm lint` 非零退出，移除后复绿 | `pnpm check` | none |
| **AC3** | 门禁空语料 fail-open 消除、探针覆盖声明与实测一致 | Deterministic logic | `checks/verify/run.ts`、`docs/reference/commands.md`、`tools/maintenance/README.md` | `pluginEntries`/`castScanFiles` 均受 `nonEmptyCorpusProblems` 保护；文档条数与 `PROBES` 实测一致；新增 Gate 1 探针 CATCH | 负控：临时清空语料即报 `corpus matched 0 files` | `pnpm verify` · `pnpm probe:gates` | none |
| **AC4** | 契约镜像 Note 不再含被证伪的事实，镜像形状对齐上游 | Deterministic logic | `notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md`、`src/client/contract/contracts.ts` | Note `## Decision` 陈述真实障碍；`priority` 可选且含 `multiple?`/`keepMounted?`；`pnpm typecheck` 双叶 0 错 | 负控：Gate 16 在 Note 出现计划时态词或断链时必红 | `pnpm typecheck` · `pnpm verify` | none |
| **AC5** | 全部文档/技能漂移归零 | Deterministic logic | `docs/`、`.agents/skills/`、`README.md`、`packages/*/README.md` | 旅程统一 J1–J12、产物形态统一 CJS 工厂、工具与动词清单完整、e2e 后缀 `.e2e.ts`、`dup` 语料范围准确 | 负控：Gate 13 反引号路径断链即红 | `pnpm verify` · `grep` 复核 | none |
| **AC6** | 卫生残渣清零且 `vendor/dsh` 零改动 | Orchestration | `icon.svg`、文件权限、归档索引 | 图标注释指向现存文件；3 个文件 `644`；索引摘要 `600s`；`git -C vendor/dsh status` 为空 | 归档卡正文按冻结规则保持原样（重复标题作为已知残留） | `pnpm verify` · `git -C vendor/dsh status` | none |
| **AC7** | 探针与收尾地板墙钟显著收窄且判据不降级 | Deterministic logic + Orchestration | `run-gates.ts`、`run.ts`、`probe-gates.ts`、`gate-sampling.test.ts` | `pnpm probe:gates` 仍 18/18 且 `pnpm test` 仍全绿；探针改跑单门后墙钟较基线（194s / 235s）显著下降并记录数 | 负控：`--gate` 只跑一道门时输出不含其它门的行；关掉 `--gate` 立即回到全量语义 | `pnpm probe:gates` · `pnpm test` | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · Node 运行时界定落地** | `.nvmrc`、`nodeRuntimeProblems` + Gate 6 接线 + 负例、README/AGENTS 同步 | 已验收 | 仓根 `.nvmrc`=`24`；`node checks/verify/run.ts` 在 **Node 22.23.5** 上 `FAIL gate 06`（报错含 `nvm use` 与 `.nvmrc` 指向），在 **Node 24.23.0** 上 17/17 绿；`tests/checks/v2-gates.test.ts` 新增「engines.node floor」用例（22 红 / 24.9.0 与 26.1.0 绿 / 24.8.0 红 / 空声明红）通过 |
| **S2 · lint/dup 进持久地板** | `check` 脚本、`--deny-warnings`、CI 与口径文档 | 已验收 | `pnpm check` = `typecheck && lint && dup && test && verify`；负控实测：同一份含无效 `oxlint-disable` 的探针文件，带 `--deny-warnings` 退出 **1**、不带退出 **0**；`pnpm lint` 全仓 0 诊断 |
| **S3 · 门禁自保加固** | 空语料守卫、探针覆盖声明、Gate 1 探针 | 已验收 | `run.ts` 为 `pluginEntries` 与 `castScanFiles` 补 `nonEmptyCorpusProblems`；新增 `gate-01-核心包引入上游依赖` 探针 CATCH；`pnpm probe:gates` **19/19**；`commands.md`/`tools/maintenance/README.md` 改为真实覆盖（9/16 道门） |
| **S4 · 契约镜像纠错** | Note `## Decision`/`Alternatives`/`Testing` 重写、`contracts.ts` 对齐上游 | 已验收 | Note 改为陈述真实障碍（两包未进 `peerDependencies` + client 叶 `paths: {}`），并点名 4/5 符号上游确有导出、仅 `SlotsRegistry` 无真身；`SidebarRightTabDefinition` 的 `priority` 改可选并补 `multiple?`/`keepMounted?`；`pnpm typecheck` 双叶 0 错、`pnpm verify` Gate 16 绿 |
| **S5 · 文档/技能漂移** | 9 处声明改准（旅程 6 处、产物形态 4 处、工具/动词/后缀/清单） | 已验收 | `grep` 复核：`J1–J10`/`J1–J11` 归零，live 文档 `IIFE` 仅剩 `cdp-driver.ts` 的「序列化为浏览器 IIFE 字符串」（不同概念）；`*.e2e.{ts,mjs}` 归零；`pnpm verify` Gate 13 绿 |
| **S6 · 卫生残渣** | `icon.svg` 指针、权限、归档索引 | 已验收 | `icon.svg` 注释改指 `src/client/board/brand-and-home.tsx`（已存在）；3 个 `0600` → `644`；归档索引摘要改 `180s→600s`；归档卡正文按冻结规则未动 |
| **S7 · 探针与地板墙钟收窄** | `runChecks` `only`、`run.ts --gate`、探针改跑单门、`gate-sampling` 包线复测 | 已验收 | `run.ts --gate 1` 单门 **0.495s**（全量 13s）；`--gate 99` 退出 1 并报 `matched no gate`；`v2-gates.test.ts` 新增 3 条 `--gate` 负控（只跑选中门、不匹配 `wiring`、压过 `--fast`、无选择保持全量、空选择失败）；`probe:gates` **194s → 15s**，仍 19/19；`pnpm test` **235s → 60s**；`pnpm check` **271s → 91s**（且 now 含 lint+dup），589/589 全绿 |
| **S8 · 收口** | 全链验收、归档、双清单同步 | 已验收 | 终局实测（Node 24.23.0）：`pnpm check` **92s** rc=0（69 文件 **589/589**、`verify: 17 checks passed`、`jscpd` 0 克隆）、`pnpm probe:gates` **17s** rc=0（**19/19**）、`git -C vendor/dsh status --short` 为空 |

## 收口账（终局墙钟对照）

| 命令 | 基线 `57d56fd` | 收口后 | 变化 |
|---|---|---|---|
| `pnpm probe:gates` | 194s | **17s** | −91% |
| `pnpm test` | 235s | **60s** | −74% |
| `pnpm check` | 271s（仅 typecheck+test+verify） | **92s**（含 lint+dup） | −66% 且覆盖面变大 |
| `pnpm verify --gate <n>` | 无此能力（全量 13s） | **0.495s** 单门 | 新增能力 |

差异来自两处确定性浪费：每条探针都跑完整套十六道门（19 次全量），以及 `gate-sampling` 在测试里把同一件事再跑一遍——vitest 墙钟 ≈ 最慢单文件，于是整个 `pnpm test` 被它顶住。

## 仍未取

- **归档卡正文的重复 `## 已知与未决` 标题**（[`261208-ts-campaign-cleanup.md`](./261208-ts-campaign-cleanup.md) 第 44 行与第 86 行）保持原样：归档规则只允许修位移断链，正文冻结。下一位读者按「后一节覆盖前一节」读即可。
- **`pnpm probe:gates` 仍只覆盖 16 道门里的 9 道**（缺 3/4/5/6/7/9/12）。本次把声明改准、并补上 Gate 1 的负控，但没有为这 7 道门逐条造破坏夹具；需要时按 `PROBES` 既有形状增量补齐。
- **`dup` 不覆盖 `tests/`** 是刻意取舍（实测纳入产生 80 处克隆，绝大多数是夹具样板），已写进命令参考而不是留成隐含假设。
- **CI 尚未在这次改动上跑过**：分支仍无 upstream。`cdp:journeys` / `walk:dirty` / `release-smoke` 本次未执行（需 Chrome 与装包），推送后由 CI 覆盖。

## 关闭条件

AC1–AC6 全部有真实命令证据、`## 切片台账` 全行 `已验收`、Note 与活拥有者入链同变更落盘后，翻 `可关闭：是` 与 `status: 已结` 并 `git mv` 迁入 `../_archive/settled_issues/`，同步 `_backlog/issues/README.md` 与归档索引两侧清单。
