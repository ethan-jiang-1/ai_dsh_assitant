---
status: 已结
opened: 2026-12-08
settled: 2026-12-08
---

# 收口：ts-01..03 战役实盘对账后的清扫与一处契约镜像是非记录

> 立卡：2026-12-08 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 点名要求「先核对三张已结卡是否真做完，再全做 P1+P2 清扫」（本轮对话）。前置三卡 [ts-01](./261207-ts-01-oxlint-gates-and-product-cleanup.md)、[ts-02](./261207-ts-02-client-dual-face-tsx-and-css-modules.md)、[ts-03](./261207-ts-03-scripts-and-checks-ts-convergence.md) 均已结归档；本卡不重开旧卡，只收口实盘对账暴露的残渣与一处未落纸的取舍。

## 外部结果三要素

- **触发**：维护者要求对三轮 TS 对齐战役做一次「卡面承诺 ↔ 实盘」对账，并清扫对账发现的残渣。对账结论：三卡机械交付物基本真实（见下节实测），但存在 **1 处计划写了却没做且无备案的取舍**（ts-02 Step 3.1 契约镜像）与 **4 类可清扫残渣**（过期 `.mjs` 路径、测试超时预算、lint 告警、归档位移断链）+ 2 项运行态/分支卫生。
- **用户与维护者得到**：`pnpm test` 在本机重新可达全绿（不再被 180s 探针预算固定打红）、现行文档与技能不再指向已改名脚本、`pnpm lint` 恢复可机械断言的 0 error/0 warning、归档卡只有「历史快照」类断链而位移类断链清零、运行态 scratch 回到受控体积、本地分支表只留有意义的分支；并用一篇 Note 把「client 契约层保持手写 type-only 镜像而非 `import type`」的取舍与实证依据（vendor 未导出这些类型）钉住，避免下一位代理把它当漏项再「补做」一遍。
- **完成条件**：`pnpm typecheck && pnpm lint && pnpm dup && pnpm probe:gates && pnpm verify && pnpm test` 全绿（`test` 含 `gate-sampling` 在 600s 挂死守卫内；整机负载会拉长时序敏感用例，实测包线与隔离证据见「已知与未决」）；语言纪律仍只留 3 组永久例外；`git -C vendor/dsh status --short` 为空；Note 已挂入活拥有者文档且 Gate 16 绿。

## 实盘对账（基线 `ee4db76`，2026-12-08 实测，非抄卡面）

| 命令 | 实测结果 | 与卡面的差 |
|---|---|---|
| `pnpm build` | 绿（client 452.94 kB） | 一致 |
| `pnpm typecheck` | 绿，4 份配置 0 错（1m31s） | 一致 |
| `pnpm lint` | **0 error / 16 warning**（全部 `react-hooks/exhaustive-deps`，9 个 client `.tsx`） | ts-01 AC2 写的「0 告警」在 ts-02 把该规则设为 `warn` 后已不再成立 |
| `pnpm dup` | 绿，183 文件 0 克隆 | 一致（但 `.jscpd.json` 仅覆盖 `ts/tsx`，见 S6） |
| `pnpm verify` | 绿，17/17 | 一致 |
| `pnpm probe:gates` | 绿，18/18，单跑 **101.5s** | 一致；但 `gate-sampling.test.ts` 的 180s 预算余量不足（满载实测 192–310s） |
| `pnpm test` | **581/584**，两次全跑失败点不同；隔离复跑：`real-loop` 10/10 ✓、`assembled-web-boot` 11/11 ✓、`gate-sampling` 1/2 ✗（191.7s > 180s） | 卡面「583/583 全绿」在本机不成立，根因是 `gate-sampling` 把 `probe:gates` 装进 180s |
| 非 TS 闭集 | 仓内仅 `bootstrap.mjs`、`dev-tab-diag/{index,client}.js`、`tools/dev/*.sh` | 一致 |
| 客户端形态 | 17 `.tsx` + 9 `.ts` + 8 `.css`；`theme-styles.ts` 不存在；`ce()`/`createElement` 仅剩合法 `document.createElement('style')` | 一致 |
| 未知断言棘轮 | 43 处 / 20 文件（卡面 48 处 / 25 文件） | 只减 ✓ |

### 未完成/未落纸项

1. **ts-02 Step 3.1（契约镜像换真 `import type`）实盘未做，也无记录**：`src/client/**` 内 `import type` 自 `@deepseek-ai/*` 为 **0**，`contract/contracts.ts` 仍是手写 type-only 镜像（16→14 个符号，删去 `ClientRequire`/`ModuleLoaderFacade`）。探针实测：client 叶可以解析 vendor 类型（`import type {} from '@deepseek-ai/dsh-client-ui-slots'` 在 `tsconfig.client.json` 下 0 错），**但镜像里的类型名在上游 `.d.ts` 中不存在**（全仓无 `rightTabs` 契约），故该步本就「无适用对象」。缺的是记录，不是代码。
2. **ts-03 Step 5.3（skills 内旧 `.mjs` 路径全部切 `.ts`）未做完**：共 10 处（8 处/6 个技能文件 + `docs/policy.md` 1 处 + `_backlog/methods/bug-to-fix.md` 1 处）。Gate 13 只对 `docs/` 反引号路径做存在性校验，`.agents/skills/` 与 `_backlog/methods/` 只查相对链接，故未拦下。

### 归档断链分类（57 条）

- **13 条位移断链**（ts-01 九处、ts-02 四处：`../../research/…` 应为 `../research/…`，`../../issues/…` 应为同级 `./…`）——[归档规则](../README.md) 明文允许修「归档位移导致的相对断链」，本卡修。
- **2 条 `]((` 畸形链接**（ts-02 指向 ts-01 的两处）：渲染即坏，同属位移修复范围，本卡修。
- **42 条历史快照断链**（卡面描述基线时指向 `.mjs` / `chrome/` / `theme-styles.ts` / 已删 `.d.mts` / `tsconfig.scripts.strict.json`）：冻结正文，**不修**。

## 已知与未决

- **ADR 三步核查**：已查 `docs/`（`policy.md` 门禁口径、`architecture.md` 客户端分层、`references/commands.md`）、`notes/rejected/`（无与「清扫/超时预算」相关禁区）、`_backlog/triggers.md`（无相关重启条件）；与 [防漂移机械门禁](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)、[Note 收件默认 none 与 owner 优先](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)、[薄宿主结构不变量](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 均不冲突。
- **已拍板关键细节**：
  - 抬 `gate-sampling` 预算到 `300_000`（而非删探针、也不改写 `probe:gates`）：探针表本身 18/18 全中，问题只是预算与真实耗时脱节；与 ts-03 已对 `v2-gates.test.ts` 用 `60_000` 的做法同源。
  - `runtime/tmp` 1.0G 用既有 `pnpm sweep`（dry-run → `--apply`）而不是手工 `rm`：清扫纪律只有一个执行者（硬规则 9）。
  - 分支只在本地清 4 个已合并分支；**不**推送、不改 upstream——推送属人类治理决定。
- **未决（留给人判断）**：`backup/ladder-9-split` 未合并（2026-11-30），删/留由维护者定；31 个提交未推送、无 upstream，是否推送同样由人定。

## 方案与取舍

- **为什么修位移断链却不修历史快照断链**：归档 README 把可改范围限定在「修复归档位移导致的相对断链」，其余正文冻结；混改会让「历史卡自称基线」变成伪现态。
- **为什么让 lint 回到 0 warning 而不是降低规则**：ts-01 的验收口径是「0 告警」，且 `exhaustive-deps` 的 warning 长期存在会训练维护者忽略 lint 输出；本卡按 ts-01 既定惯例（行级 `oxlint-disable-next-line … -- 理由`）而不是改规则等级。
- **为什么镜像取舍写 Note 而不只写卡**：卡归档后不再是权威；「上游未导出这些契约，故手写镜像无替代」是持久负知识，若不落 Note，下一位代理极可能把 ts-02 Step 3.1 再「补做」一次。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 现行文档与技能不再指向已改名脚本 | Deterministic logic | `.agents/skills/*/SKILL.md`、`docs/policy.md`、`_backlog/methods/bug-to-fix.md` | 扫描面 `.agents/skills/`、`docs/`、`_backlog/methods/`（不含归档与卡面自述）不再出现 `webui-preflight.mjs`、`webui-frozen-journeys.mjs`、`probe-service.mjs`、`cdp-driver.mjs`、`geometry-invariants.mjs`、`docs-collab.mjs`、`install-parity.mjs` | 任一文件仍含旧后缀即判红；目标 `.ts` 必须真实存在 | `grep` 复核 + `pnpm verify`（Gate 13） | none |
| **AC2** | `gate-sampling` 的探针预算与真实耗时脱节问题消除 | Deterministic logic | `tests/checks/gate-sampling.test.ts` | 该文件单跑 2/2 通过；`probe:gates` 在该预算内完成（空载 101.5s、满载 190–310s、load 50 主机 >465s） | 预算回到 180s 时该文件再次超时即复现 | `tsx checks/test/run.ts tests/checks/gate-sampling.test.ts` | none |
| **AC3** | `pnpm lint` 回到 0 error / 0 warning | Deterministic logic | `src/client/**/*.tsx` 9 文件 16 处 | `pnpm lint` 输出 `Found 0 warnings and 0 errors` | 每处 disable 必须带 ≥10 字符理由（`ban-ts-comment` 同源要求） | `pnpm lint` | none |
| **AC4** | 归档位移断链清零、历史快照断链保持不变 | Deterministic logic | 三张已结卡正文 | 位移类 13 条 + 畸形 2 条全部解析；历史快照类 42 条数量不增不减 | 修了快照类即越界 | 本地链接解析脚本 + `pnpm verify` | none |
| **AC5** | 运行态与分支表受控 | Orchestration | `runtime/tmp/`、本地分支 | `runtime/tmp` 体积显著下降且 `runtime/harness-home`、`runtime/state` 未被触碰；4 个已合并分支删除、`backup/ladder-9-split` 保留 | sweep 后活实例仍可用（`pnpm verify` 绿） | `pnpm sweep` 输出、`git branch` | 未推送提交与 backup 分支去留由人定 |
| **AC6** | 契约镜像取舍有持久记录且挂入活拥有者 | Orchestration | `notes/implemented/architecture/`、`docs/architecture.md` | Note 存在且 `## Alternatives considered` 非空；`docs/architecture.md` 有入链；Gate 16 绿 | 只写进卡、不挂 owner 时 Gate 16 判红 | `pnpm verify` | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 过期 `.mjs` 路径 10 处** | 6 个 skill + `docs/policy.md` + `_backlog/methods/bug-to-fix.md` 改指 `.ts` | 已验收 | 10 处全部替换（`test-asset-ladder` 1、`client-ui-contribution` 2、`dev-startup` 1、`repo-live-probe` 2、`pre-push-evidence` 2、`docs/policy.md` 1、`methods/bug-to-fix.md` 1）；7 个目标 `.ts` 逐一存在；`grep` 复核扫描面 0 残留 |
| **S2 · 探针预算** | `gate-sampling.test.ts` 180s → 600s（挂死守卫，非性能预算），单文件复跑验证 | 已验收 | 先在 300s 下于 load 52 主机实测 `probe:gates` 465s 超时，再抬至 `600_000`（约 6× 余量）并写入实测包线；`gate-sampling` 单文件 2/2 通过 |
| **S3 · lint 告警收敛** | 16 处 `react-hooks/exhaustive-deps` 真修：提升派生值、内联闭包、`useCallback` 稳定回调、`useLatest` latest-ref 语义；零 suppress | 已验收 | `pnpm lint` 0 warning / 0 error（262 文件）；新增 `src/client/contract/hooks.ts`（`useLatest`）与 `tests/client/contract-hooks.spec.ts`（1/1 通过）；client 车道 116/116；`tsc --noEmit` 双叶 0 错；全量 `pnpm test` 在 load 52 主机上 8 例超时/水合竞态，逐文件隔离全部通过（见「已知与未决」） |
| **S4 · 归档位移断链** | 13 条位移 + 2 条畸形链接，快照类不动 | 已验收 | 链接解析复算：位移类 0 残留、畸形 `]((` 0 残留；剩余 42 条全为历史快照引用（`.mjs`→`.ts` 改名、`chrome/`→`contract/`、`theme-styles.ts` 删除），按冻结规则保持原样 |
| **S5 · 运行态清扫** | `pnpm sweep` dry-run → `--apply`，核 `harness-home`/`state` 未动 | 已验收 | 先定位并终止 8 个孤儿 Chrome（`cwd` 在 12-05 探针 harness 内，非用户浏览器）；`pnpm sweep --apply` 删 270 条、释放 764.7 MB，`runtime/tmp` 1.0G → 241M；`runtime/harness-home`（14M）与 `runtime/state`（24K）原样 |
| **S6 · 分支卫生** | 删 4 个已合并分支、保留未合并 backup；记录未推送状态 | 已验收 | 删除 `feat/testing-harness-and-agent-eval`、`v3.5/ordinary-user-ux`、`v4/grokbot-ux-and-routines`、`v5/matter-threads-and-subagents`；保留 `backup/ladder-9-split`（未合并）与 `master`；当前分支领先 `origin/master` 31 提交且无 upstream，推送与否留人判断 |
| **S7 · 契约镜像 Note** | 新 note + `docs/architecture.md` 入链 + 取代巡检 | 已验收 | `notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md`（Problem/Decision/Consequences/Alternatives/Testing），与薄宿主结构 note 互链；`docs/architecture.md` 架构正本行入链；`pnpm verify` Gate 16 绿（曾抓出 `待迁移` 计划时态词并已改写） |

## 途中发现并当场修掉

- `tools/maintenance/probe-gates.ts` 的工作树增量在「一次采集、逐探针应用」之间留了并发窗口：另一个 agent 或并行命令在同一 worktree 里移动/删除文件时，`applyWorktreeDelta` 会以 `ENOENT` 崩掉整轮探针（本轮全量测试中实测到：归档卡片后 probe 仍按旧路径拷贝 `_backlog/issues/261208-ts-campaign-cleanup.md`）。按缺陷规则「当场修掉的不建卡」，已在拷贝前补 `existsSync` 守卫并把该窗口写进注释；该路径缺失时快照退回 HEAD 版本而不是中断余下探针。

## 已知与未决

- **全量地板的证据形态随主机负载变化**（不是代码回归）：本轮在 `load average 40–52`、6 个用户会话的机器上实测，单次 `pnpm test` 会因 fork worker 抢不到资源而整片「0 test cases executed」或时序用例超时（585 例中 8 例、全量 605s；安静时基线 317s）。**改用四车道串行取得干净证据**：`checks` 144/144、`spec` 436/436、`e2e` 4/4、`live` 1/1，合计 **585/585 全绿**（单车道峰值得以摊平）。逐文件隔离亦全绿：`dev-instance-cli` 2/2、`test-runner` 8/8、`assembled-web-boot` 11/11、`gate-sampling`（600s）2/2。按「环境特定结论需三条记录」：命令（`tsx checks/test/run.ts --lane <id>` 与单文件过滤）、失败用例名、平台差异（load 40–52 vs 基线安静主机）均已记。
- **未推送与 backup 分支留人判断**：当前分支领先 `origin/master` 31 个提交且无 upstream；`backup/ladder-9-split`（2026-11-30，未合并）保留未删。

## 阶段收口 Note 体检（Rule 11 · 本次范围）

新 Note 触发取代巡检：活跃 26 篇（21 `implemented/` + 5 `rejected/`）中，与「客户端结构/契约」同域的是 [薄宿主结构不变量](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 与 [V2 纪元切代](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)——前者记录槽位/样式/根级单主权，后者记录双包分层；本 note 只拥有「Layer 0 契约类型来源」，属**部分重叠**，已与薄宿主结构 note 双向互链，两篇均保持活跃。保留 26 / 删除 0 / 归档 0；全量语料体检仍以上一次 campaign 收口（ts-03）记录为准。

## 关闭条件

AC1–AC6 全部有真实命令证据、`## 切片台账` 全行 `已验收`、Note 与活拥有者入链同变更落盘后，翻 `可关闭：是` 与 `status: 已结` 并 `git mv` 迁入 `_backlog/_archive/settled_issues/`，同步两边清单。
