---
topic: E2E／浏览器／探针测试数据的真实写入面、持久 dev home 污染证据与隔离方案取舍
intent: 服务「测试数据成功即删、失败保留（A）」与「专用测试 home／前缀（B）」的选型；只给一手事实、现有机制、缺口与成本，不改源码。
opened: 2026-12-16
---

# E2E 测试数据隔离：一手盘点与建议

> 证据来自本仓源码、脚本、docs/skills 与对 `runtime/harness-home` 的只读检查（未读凭据内容）。运行时证据的范围是 2026-12-16 本次读数。

## 0. 结论摘要

- **当前成堆的持久数据主要不是 `cdp:journeys`／`walk:dirty`／`eval`／release smoke／`pnpm test` 写进 dev home 的**：这些入口默认使用 `runtime/tmp/` 下的隔离临时 home，并自带（或应自带）清理。主因是 **Agent 按 skill/docs 用 `pnpm dsh`／`pnpm start` 对持久 dev home 做实时探针或浏览器验收**，以及历史上在这些会话里产生的合成场景数据；`ASSISTANT_SESSION_CWD` 只换工作目录，不换 cabinet 数据根。
- **纯 Option A（成功即删、失败保留）不足以解决**：它只能约束有明确一开始／结束语义的自动化套件，而真正污染持久 home 的手工／Agent 实时探针没有成功判定，也无处自动清理；而且现有隔离套件在失败保留上也并不一致（`walk:dirty`／`eval` 失败默认也删）。
- **建议采用 B＋A 组合**：为实时探针／浏览器验收设一个**命名持久的测试 home 根**（例如 `runtime/e2e-home/`，内可再按 run 分子目录），所有面向 Agent 的 live probe 入口用 wrapper 默认指向它，并写独立 workspace 与 `[E2E]` 标题前缀；成功删 run、失败留在命名根内。自动化套件继续用每 run 隔离临时 home，并补齐失败保留。**如果只能选一个，选 B**（命名测试 home 默认值）——它直接消除泄漏面；A 作为其中的清理策略。

## 1. 写入面清单

| 入口 | 实际 `DSH_HOME`／workspace | 写到哪里 | 成功／失败清理 | 关键事实 |
|---|---|---|---|---|
| `pnpm start`／`pnpm dsh`（默认） | 固定 `<repo>/runtime/harness-home`；session cwd 默认 `<DSH_HOME>/cabinet/desk` | 该 home 的 `sessions/`、`cabinet/`（matters、deliverables、memory proposals、desk 文件、logs 等） | **不清理**；`pnpm start` 只做 prepare/setup/ensure-build/boot/reuse，`--fresh` 只重启服务 | `tools/dev/dsh.ts:11-14,58-81`；`tools/dev/launch-mode.ts:96-109`；`tools/dev/dsh.ts:160-171`；`tools/dev/start.sh:106-108,115-142,167` |
| `pnpm dsh --profile dev-task "<probe>"`（headless 探针） | 同上持久 home；默认 cwd 仍为 cabinet/desk | 新 root session（`sessions/<workspace>/…`），并可能触发 cabinet 数据 | 不清理；skill 明确要求按 session 目录 diff 定位本次探针 | `.agents/skills/repo-live-probe/SKILL.md:17-24,28-38` |
| `pnpm cdp:journeys` | `mkTmpDir('cdp/frozen')` 下的隔离 `home-*`；`DSH_HOME` 与 `DSH_AGENTS_HOME` 都指向它；session/storage 根注入该 home | 仅隔离 home 内 `sessions/`、`cabinet/`、`storages/`；另可写 profile 源里的 replay 链接 | 正常成功删；失败或 `--keep-tmp` 保留；BLOCKED 清理 | `probes/cdp/webui-frozen-journeys.ts:53,67,123-135,988-992`；`probes/cdp/frozen-journeys-core.ts:240-251,344-382`；`probes/cdp/probe-service.ts:147-155` |
| `pnpm walk:dirty` | `mkTmpDir('cdp/ux-walk-dirty')` 下的隔离 `home-*`；同样通过 `stageIsolatedDevProfile` 起 `--profile dev` | 隔离 home 的种子 cabinet 与 session；报告写 `runtime/tmp/cdp/ux-walk-dirty-out` | **成功和失败都删**，除非 `--keep-tmp` | `probes/cdp/webui-ux-walk.ts:23-38,124,341-364,1343-1348`；`probes/cdp/ux-walk-dirty-seed.ts:344-358` |
| `pnpm preflight <url>`／`pnpm shots <url>`／`pnpm walk <url>` | 指向给定运行实例，不自行设 `DSH_HOME` | 输出在 `runtime/tmp/cdp/`（shots）；不直接写目标 home 数据文件 | 不入库的临时输出由 sweep 管 | `probes/cdp/webui-shots.ts:28-34,103`；`probes/cdp/webui-preflight.ts:12-13`。注意 URL 模式并不保证零副作用：`walk` 会点 UI 的深度切换（`webui-ux-walk.ts:566-583`），`shots --eval` 可执行任意 JS。 |
| `pnpm test`（Vitest 四车道） | 每个 worker 的 `DSH_HOME` 被无条件改写为 `runtime/tmp/vitest/assistant-test-home-*`，并关闭凭据继承 | 仅隔离 home；快照 refresh 例外地写受控的 `tests/fixtures/` 文件（须显式允许） | 正常退出删除；runner finally 删除 parent home 并回收超龄残留 | `checks/test/preload.ts:205-216`；`checks/test/run.ts:547-568`；`checks/test/run.ts:117-142`；`tests/host/prompt-and-schema-snapshot.spec.ts:25-34` |
| `pnpm eval` | 每次 `runtime/tmp/evals/run-*`；每个 case/trial 独立 `home`，环境被洗掉 `HOME`／`DSH_HOME`／`DSH_AGENTS_HOME` | 仅 trial home；live 凭据复制为 trial home 内 0600 `.credentials.yaml`；报告写 `runtime/reports/evals` | **成功和失败都删**，除非 `--keep-tmp` | `checks/eval/run.ts:222-235,347-351`；`checks/eval/lib/harness-adapter.ts:92,268-283,445-447`；`tools/dev/lib/dev-credentials.ts:275-298` |
| release smokes（`release-smoke` 等） | `runtime/tmp/release/*` 下的隔离 root；`HOME`、`DSH_HOME`、`DSH_AGENTS_HOME`、`TMPDIR` 全部指向临时目录 | 仅临时 root | 成功删；失败或 `--keep` 保留 | `checks/release/smoke-helpers.ts:89-93,185-205`；`checks/release/release-smoke.ts:42-46` |
| `pnpm diagnose`／`pnpm dev:probe` | 默认只读 `runtime/harness-home`（或 `ASSISTANT_DSH_HOME`／`--home`） | 只读；输出到 stdout | 无数据清理问题 | `probes/diagnose/diagnose-probe.ts:6-7,83`；`tools/dev/dev-tab-probe.ts:6-7,29-48` |
| 手工／Agent 临时脚本 | 规范是 `runtime/tmp/scratch/<topic>/` | 视脚本而定；历史上有 Agent 自行在 scratch 建隔离 live home（如 `runtime/tmp/scratch/e2e-round2/live-dsh-home`） | 无统一清理 | `tools/dev/tmp.ts:94-105` |

补充两条 home 级机制：

- `setup.sh` 在任何 `DSH_HOME` 下幂等建 `dev`／`dev-task` profile、装插件 link、写 dev overlay，并把测试支持包 `@deepseek-ai/dsh-llm-replay` 链接进两个 profile、把 `@dsh-dev/tab-diag` 链接进 dev（`tools/dev/setup.sh:31-72,74-95,149-181`）。这是**测试支持包常驻持久 dev profile** 的事实，但当前没有把 `reference-companion-bundle` 装进去。
- `ASSISTANT_DSH_HOME` 是整套隔离出口：启动器、`env.sh`、`instance.ts`、凭据解析、diagnose／dev:probe 都认它（`tools/dev/dsh.ts:59-81`；`tools/dev/env.sh:129-135`；`tools/dev/instance.ts:93-101`；`tools/dev/lib/dev-credentials.ts:69-80`）。`ASSISTANT_SESSION_CWD` 只改 cwd，不隔离 cabinet 数据（`tools/dev/launch-mode.ts:102-110`；`packages/dsh-smart-assistant/src/host/service.ts:216-217,258-261`）。

## 2. `runtime/harness-home` 的实际污染证据

只读清点（2026-12-16）：

- **sessions**：`runtime/harness-home/sessions/` 下 65 个 session 目录 = 33 个 root + 32 个 subagent。workspace 账本 `storages/workspace.json` 只有 1 个 workspace（标题“高管幕僚台”，路径 `…/cabinet/desk`），列出 30 个 session；另有 2 个 `headless Answer with exactly one word: what is 1+1?/2+3?` 的 root session 不在 workspace 列表中，1 个 repo-root 桶的 live probe session。
- 明确的测试／探针样本：
  - `session-4017423b-77c4-427b-89bb-4bebbaa3efea`，标题与首条用户消息都是“探针测试事项”，对应 `matters.json` 中已归档的“探针测试事项”（`runtime/harness-home/cabinet/shared/matters.json`；日志 `runtime/harness-home/logs/cabinet-host.log:148` 记录 `opened matter=… title="探针测试事项"`，`runtime/harness-home/logs/dev-blackbox.jsonl:431` 记录后来归档）。其 prompt 明说“仅用于验证新专事可正常开启，无需产出交付物”。
  - 两个 headless root session（`session-27648304-…`、`session-74e17939-…`）的标题为 `headless Answer with exactly one`，首条用户消息是 `headless Answer with exactly one word: what is 1+1?` / `2+3?`——典型 dev-task 一次性冒烟，不是产品对话。
  - repo-root workspace 桶的 `session-d4055ae4-…` 首条消息要求“不要调用任何工具，直接用2句话回答……”——与 `repo-live-probe` skill 第 25-27 行的受控探针写法同型。
  - subagent `b67ff427-…` 的 label 为“财务与数据官 · 长任务探针：1到500逐行输出”，父 session 是当前主会话；另一个 subagent 的 label 为“确定性计算 1000*1.08^3”，首条消息以“Agent lead sent a message:”开头——Agent 驱动测试的直接痕迹。
- **matters**：`cabinet/shared/matters.json` 共 17 条。除 1 条显式“探针测试事项”外，其余是高度合成的场景（派对／预算／AI 收购／孩子兴趣等），成批创建时间集中（如 2026-11-29 09:17、2026-11-30 16:18–16:19、2026-12-03 12:20–12:21 UTC），不是产品自带种子；本仓 `packages/` 中未找到这些题目字符串的种子代码。因此可判定为历史 E2E／演示运行写入，但具体哪一次运行无法从数据中唯一还原。
- **deliverables**：`cabinet/desk/deliverables/` 下 19 个交付目录（`2026-11-29-bbq-party-plan`、`2026-12-01-outdoor-party-procurement`、`2026-12-03-barbie-party`、`2026-12-09-wife-party-chassis-shell` 等），全部是合成题干产出的“test run bundle”式目录；它们由实时会话创建，不是测试夹具直接写入（夹具里的 `deliverables/` 只存在于隔离临时 home 或测试仓内）。
- **memory proposals**：`cabinet/shared/memory-proposals.json` 共 24 条，其中 2 条显式来自探针：`mp-ae659f2d-f`，“Explore probe: 测试偏好 - 回答先给结论再给理由”（`sessionId: "manual"`）；`mp-490f8b34-c`，“**探针测试**：回答使用简体中文”（`status: "applied"`）。两条都仍留在提案文件里；`USER.md`／`MEMORY.md` 已不含它们，说明清理只做到一半。
- **desk 文件**：`cabinet/desk/` 根下除 `README.md` 外有 `cabinet-ux-defects-2026-11-30.md` 与 `cabinet-memory-schedule-redesign-2026-11-30.md` 两份幕僚自查报告式文件，直接放在用户工作台根，不在 `deliverables/` 下，重启后仍可见。
- **关于“测试运行的 bundle 是否被安装进持久 profile”**：当前 `runtime/harness-home/profiles/dev/package.json` 只声明 `dsh-smart-assistant`；`node_modules` 只有 `dsh-smart-assistant`、`@deepseek-ai/dsh-llm-replay`、`@dsh-dev/tab-diag` 链接。没有 `@cabinet-test/reference-companion`。伴生测试夹具只在测试里临时链接进 `runtime/tmp/vitest/companion-*` home（`tests/host/companion-and-mcp-containment.spec.ts:26,101-111`）。所以用户看到的“test run bundle”更可能是 **desk deliverables 目录**，不是测试包被装进 profile。
- `runtime/tmp/cdp/frozen` 下本次可见 13 个保留的 `home-*`（其中 8 个含 sessions/cabinet），是 `--keep-tmp`／失败保留的隔离现场；它们不在 dev home，但说明“失败保留”目前位于可被 `pnpm sweep` 回收的临时区。

## 3. 已隔离 / 未隔离的精确缺口

已隔离且可复用：`cdp:journeys`、`walk:dirty`、`eval`、release smokes、`pnpm test` 的自动 home；`mkTmpDir`／`RUNTIME_TMP_BUCKETS` 槽位（`tools/dev/tmp.ts:30-55`）；`startProbeService` 的 home 级服务环境（`probes/cdp/probe-service.ts:131-162`）；`stageIsolatedDevProfile`／`prepareIsolatedProbeHome`（`probes/cdp/frozen-journeys-core.ts:291-382`）；凭据 staging（`tools/dev/lib/dev-credentials.ts:275-298`）；`instance.ts` 按 `(profile, home)` 分账本（`tools/dev/instance.ts:98-101`）。

缺口：

1. **实时／手工探针没有测试 home**：`repo-live-probe` 让 Agent 在持久 home 里跑 headless，再 diff `runtime/harness-home/sessions`；`client-ui-contribution` 让 Agent 用 `pnpm dsh` 起 dev profile，只把 `ASSISTANT_SESSION_CWD` 指向 scratch；`pre-push-evidence` 和 `docs/testing.md` 也把 `pnpm start` 作为视觉验收入口（`.agents/skills/client-ui-contribution/SKILL.md:57-58`；`.agents/skills/pre-push-evidence/SKILL.md:40,82`；`_backlog/methods/validation-evidence.md:22`）。`tools/dev/launch-mode.ts:96-109` 与 `packages/dsh-smart-assistant/src/host/service.ts:216` 表明 scratch cwd 不隔离 cabinet/sessions。
2. **隔离探针仍会写源 dev profile**：`stageIsolatedDevProfile` 读取硬编码的 `runtime/harness-home/profiles/dev`（无视 `ASSISTANT_DSH_HOME`），并把 probe home 的 `node_modules` junction 回源 profile；缺 `dsh-llm-replay` 时直接在源 profile 的 `node_modules` 建 symlink（`probes/cdp/frozen-journeys-core.ts:304-326`）。`eval` 的 SDK profile 同样硬编码读取源 `dev-task/node_modules`（`checks/eval/lib/harness-adapter.ts:203-205`）。这不是用户看到的“内容”，但确有跨 home 写回。
3. **失败保留不一致**：`cdp:journeys` 与 release smokes 失败保留；`walk:dirty`／`eval` 只有 `--keep-tmp` 才保留（`probes/cdp/webui-ux-walk.ts:1346-1348`；`checks/eval/run.ts:347-351`）。被保留的现场在 `runtime/tmp`，`pnpm sweep` 默认 60 分钟窗口后即可清除；`sweep` 的 `--keep` 只在当次清理生效（`docs/guides/run-ops.md:60-63`；`tools/maintenance/sweep.ts:4-12`）。
4. **没有测试命名空间/标签**：sessions 靠 cwd 进入 workspace 桶；matters/deliverables 标题自由生成；没有内置 `E2E` 前缀或测试 home 标识。`ASSISTANT_SESSION_CWD` 只能造一个新 workspace，且仍在本 home。
5. **没有持久 dev home 的清理规程/命令**：`pnpm sweep` 永不碰 `runtime/harness-home`；`docs/guides/run-ops.md:60` 只写“需要复位时重建 profile 或显式清理”。而 `runtime/` 四分区合同写死了 `harness-home/state/reports/tmp`（`tools/dev/tmp.ts:30-31`；`notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md:18-30`）。
6. **凭据与隔离 home 的耦合**：`resolveDshLiveCredentials` 从 `ASSISTANT_DSH_HOME` 或 `runtime/harness-home` 取凭据（`tools/dev/lib/dev-credentials.ts:69-80`）。若把 `ASSISTANT_DSH_HOME` 指向测试 home，live 模式会找不到凭据，除非另行 staging 或传 `DEEPSEEK_API_KEY`。自动化里已有 staging 先例（`checks/eval/lib/harness-adapter.ts:445`；`tests/host/helpers/real-cabinet-harness.ts:487`）。
7. **并行与磁盘**：命名共享测试 home 会有 session.lock／状态竞争；`instance.ts` 每 home 一条账本，但同一 home 内两实例会冲突。测试 home 若持久存在也会持续增长。
8. **Gate 9 不管“默认值”**：现有门禁只禁止脚本回退到 `~/.dsh` 或继承 ambient `DSH_HOME`（`checks/gates/safety-isolation.ts:16-29`）；它不阻止探针按设计默认写 `runtime/harness-home`。Gate 10 只管临时文件回 `runtime/tmp/`（`checks/gates/safety-isolation.ts:44-71`）。

## 4. 方案 A / B 约束与成本

### A. 成功即删、失败保留

- 已经成立：`cdp:journeys`（成功清理、失败保留）、release smokes（成功删、失败保留）、`pnpm test`（临时 home）。
- 需要补：`walk:dirty`、`eval` 的失败保留；保留现场不被 sweep 误删（可加 `--keep` 提示或移到独立持久场景目录）。
- 成本低，但**解决不了**真正的主污染：Agent/手工实时探针没有成功/失败边界，也没有临时 home；保留现场仍在临时区，不便于用户查看。**单独选择 A 不推荐**。

### B. 命名持久测试 home／前缀

- 形态：`runtime/e2e-home/`（建议带 `e2e`／`probe` 前缀）或 `runtime/e2e-home/runs/<run-id>/`；每个 run 内是一个完整 DSH_HOME，workspace 用 `<test home>/cabinet/desk`（自然得到不同 workspace 名），种子标题加 `[E2E]` / matter 标题加前缀；live prompt 由 wrapper 包一层标记。
- 默认入口：新增 TS wrapper（不要新增 `.sh`：`tests/checks/v2-gates.test.ts:2048-2059` 的非 TS 永久白名单只含现有 `env.sh`／`prepare.sh`／`setup.sh`／`start.sh`），设置 `ASSISTANT_DSH_HOME=<test home>`、`DSH_AGENTS_HOME=<test home>/agents-home`、可能 `ASSISTANT_SESSION_CWD`，再调 `tools/dev/dsh.ts` 或 `start.sh`；首次按需调 `setup.sh` 在测试 home 建 profile。现有 `instance.ts` 已能按 home 分账本。
- 清理：提供 `pnpm test-home:reset` 类命令：先 `instance.ts --stop-home-holders` 停该 home 的持有者，再删测试 home；成功删 run、失败保留在命名根内，并写一份 run 元数据（时间、命令、bug id）。
- 凭据：wrapper 用 `resolveDshLiveCredentials({ devHome: 真实 dev home })` 读取，再用 `stageIsolatedCredentials(testHome, creds)` 落 0600 副本（不要软链凭据）；或要求显式 `DEEPSEEK_API_KEY`。
- 隔离保证：wrapper 解析后若发现目标仍是 `runtime/harness-home` 必须 fail-closed 拒绝；可以再加一个测试／自检：记录运行前后真实 dev home 的 sessions/cabinet 文件列表，有变化则报错。文档上把 `repo-live-probe`／`client-ui-contribution`／`pre-push-evidence`／`docs/testing.md` 的 live 入口改到 wrapper。
- 成本：需要更新 runtime 分区合同（当前四处；新顶层 `runtime/e2e-home/` 需更新 `RUNTIME_ZONES`、`docs/guides/run-ops.md`、owner note 以及相应测试/门禁；若塞进 `runtime/tmp/` 则必须登记 bucket 且会被 sweep，不能持久保留 bug 现场）；首次 setup 约一次 profile 安装成本；需要 credentials staging；共享 home 需要顺序/锁；磁盘增长要 reset/prune；所有相关 skill/docs 都要同步，否则 Agent 仍可能直接 `pnpm dsh`。
- 若不做新分区，最小替代是固定 `ASSISTANT_DSH_HOME` 约定 + wrapper，把测试 home 放在已有 `runtime/` 下的一个约定目录；但按现行四分区契约这仍是新增区域，必须显式改 owner note/docs，不能只靠散文约定。

### 推荐

**B 为主、A 为辅**：自动化套件继续每 run 临时 home（保留隔离与并行安全），补上失败保留；Agent／手工 live 与浏览器验收一律走命名测试 home wrapper（默认 `runtime/e2e-home/`，成功删 run、失败保留）。它同时解决“用户重启 dev 实例看到测试内容”和“bug 现场要留”的矛盾。可选增强：在测试 home 里放 marker 文件、种子标题统一 `[E2E]`、给 wrapper 加 dev-home 变更检测。

## 5. 若落地，需要同步的触点

- tools/dev：`tools/dev/dsh.ts`、`tools/dev/setup.sh`、`tools/dev/start.sh`、`tools/dev/env.sh`、`tools/dev/instance.ts`、`tools/dev/home.ts`（或新增统一 resolver）；若要新分区还动 `tools/dev/tmp.ts:30-31` 的 `RUNTIME_ZONES`。
- 探针：`probes/cdp/frozen-journeys-core.ts:304-326`（源 profile 参数化）、`webui-frozen-journeys.ts`、`webui-ux-walk.ts`、`ux-walk-dirty-seed.ts`、`probe-service.ts`。
- 测试/评测：`checks/eval/run.ts`、`checks/eval/lib/harness-adapter.ts`、`checks/release/smoke-helpers.ts`。
- docs/skills：`docs/guides/run-ops.md`、`docs/guides/bootstrap.md`、`docs/testing.md`、`docs/reference/commands.md`、`.agents/skills/repo-live-probe/SKILL.md`、`client-ui-contribution/SKILL.md`、`pre-push-evidence/SKILL.md`、`dev-startup/SKILL.md`、`dev-tab-diagnose/SKILL.md`、`_backlog/methods/validation-evidence.md`。
- 门禁/测试：Gate 9 新 resolver 的负例（`tests/checks/v2-gates.test.ts`）、Gate 10 路径扫描、Gate 15 research 格式（本题题名页已按 `_backlog/research/README.md` 格式建立并索引）、若新增 Agent Note 需更新 owner 文档（Gate 16）。Gate 11 的仓根闭集不涉及：`runtime/` 整个被 gitignore（`checks/gates/commit-safety.ts:25-29,68-82`）；但新增顶层 runtime 区域不是 Gate 11 问题，是 runtime 分区合同问题。

## 6. 未决事实与不确定性

- 合成 matters／deliverables 的**确切触发命令**没有落盘；只能从显式探针样本、成批时间和无种子代码推断为历史 E2E／演示会话。不要把全部 17 条都标成探针（其中有“孩子的兴趣”等可能是实际产品演练）；本文只断言“探针测试事项”、两条 probe memory proposal、headless 冒烟会话与 repo-root live probe 会话是确定的测试来源。
- `runtime/tmp/cdp/frozen` 的 13 个残留 home 包含多少是失败保留、多少是 `--keep-tmp`/被杀遗留，数据本身不区分；sweep 可以回收。
- “test run bundle”若不是指 desk deliverables，而是某个测试包安装动作：本仓当前未发现把 reference-companion／测试 bundle 装进持久 dev profile 的测试或脚本；只有 `setup.sh` 对 `dsh-llm-replay`/`@dsh-dev/tab-diag` 的常驻链接。
