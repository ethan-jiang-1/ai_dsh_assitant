---
status: 已结
opened: 2026-12-16
---

# 推敲：接手体检 GAP 修复与 12 维绿色收口

> 立卡：2026-12-16 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 授权：用户本轮点名（2026-12-16：「好的，GAP有了，接下来你就得弥补这些GAP，你setup一个goal 修复所有已知的问题, 让所有维度回到绿色，让整个repo的质量变到最高 静默自主执行，遇到困难自行克服」） ｜ 审查：agent — 本地 `pnpm check:ci` 在 `c5347d1` 全绿（874/874、17/17、12/12 journeys、walk、pack-parity、release-smoke、upgrade-smoke）；当前源 `62ea128` CI [`49622507896`](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49622507896) green（877/877 across 114 files、17/17、12/12、walk、pack-parity、release-smoke、upgrade-smoke）；with-key E2E [`49623629654`](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49623629654) green；typecheck 5/5、lint 0、dist-freshness 与 docs:atlas:check 绿；vendor/dsh 零改动 ｜ 结案：2026-12-16 ｜ 发布：tag `0.4.0`

**问题与期望结果：** 只读体检给出 33/36（三项 2 分黄项）：headless overlay 的整行 config 替换语义未进入随包用户文档、persona 在通用预设与 headless 之间手抄双份；升级调研已无活消费者但仍留在活跃研究区且 Gate 15 不检查生命周期；当前 HEAD 落后远端 61 个提交、没有 CI 覆盖，定时真模型作业因缺仓库 secret 长期红。目标：把这三项修到可验证的绿色，补齐当前 HEAD 的全量测试、浏览器旅程、发布冒烟与可追溯 CI 证据，使 12 维全部有绿色证据且开发/发布判断一致。

**当前情况：** 本卡随 tag `0.4.0` 收口归档；上一源/发布手册提交为 `62ea128`，包版本 `0.4.0`，`vendor/dsh` 仍钉在 `dsh-v0.3.0-rc.2@3c8592f`。三项 GAP 已修：Headless 整行替换语义进入随包 README/安装手册，通用 persona 由 `personas/general.md` 单源生成并经 Gate 8 守 freshness，过期升级研究已归档且 Gate 15 增活跃 research 活消费者守卫。当前源 CI `49622507896` 与 with-key E2E `49623629654` 均绿；`_dist` 与安装手册由 `4b30357` 干净树重导。实现中另修的 CI checkout 全历史与 Reader J9 在途 source 竞态详见切片台账和收口补记。

**未决问题：** 无；仓库 `DEEPSEEK_API_KEY` secret 已配置成功（值未入库），未启用手动-only 降级分支。

**下一步：** 已结案归档；后续新问题另立卡，不复活本卡。

## 已知与未决

- **历史 ADR 与否决边界核对**：已按 `docs/README.md` 查 `docs/contracts/{product,presets,security}.md`、活跃 `notes/implemented/`、`notes/rejected/` 与 `_backlog/triggers.md`。相关现行决定：① Headless overlay 只作 config override 与 fail-closed（[2026-12-15 DSH 0.3.0 Note](../../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md)）；② `e2e.yml` 的 `schedule + workflow_dispatch + fail-loud preflight`（[2026-12-13 CI Note](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)）；③ 活跃 research 必须至少有一个活消费者（[research/README.md](../../../_backlog/research/README.md)）。未命中任何否决禁区；本任务不修改 `vendor/dsh`，不调整钉位，不把凭据写入仓库。
- **待验证事实**：上游 0.3.0 的 patch `- id:` 整块替换 config（仓内 [product.md](../../../docs/contracts/product.md) 已实测记录，CLI reference 也明确）；本任务新增的用户文档警告必须与该事实一致。
- **风险**：写进 `headless.patch.yml` 的生成标记必须保持 YAML 语义不变；所有现有 Headless/guard 测试和 Gate 8 必须继续绿。CI 证据必须来自实际 push 后的 run，不能用旧 SHA 的成功 run 代替。

## 方案与取舍

1. **单一 persona 源**：把 `cabinet-general` 与 headless 共用的 persona 文本收敛到 `packages/dsh-smart-assistant/personas/general.md`，由 `tools/build/gen-personas.ts` 生成两份 YAML 标量块，并把 freshness 检查接进 Gate 8。取舍：生成物仍带字面文本（DSH patch 需要可读、可审计的 YAML；不引入运行时读文件或 `!!js` 读 prompt），但手改 YAML 会被 Gate 8 判红，true source 只有一个。
2. **Headless 用户提示**：在随包 README 与 `export-dist` 安装手册生成模板中明确「`- id:` 整块替换目标行 config，不是深合并；已有自定义 profile 不得直接整文件覆盖」，并加 checks lane 守卫固定这条用户可见提示。
3. **Research 生命周期**：把已无活消费者的 0.3.0 升级研究移入归档研究区并补齐结论/归档元数据；Gate 15 增加「活跃 research 至少一个非归档且存在的消费者」检查，配红/绿负控。
4. **CI/live 证据**：优先把本机 DSH 凭据库中的 `DEEPSEEK_API_KEY` 配置为仓库 Actions secret（不打印值、不进仓库），手动触发 `e2e.yml` 验证到绿；主 CI 在当前 SHA push 后必须成功，不能用旧 run 代替。若 secret 写入或预检失败，才改为手动-only 并同步触发面合同。
5. **收口**：跑全量本地验证与发布冒烟、重建 `_dist` 与生成文档、提交/推送、确认当前 SHA CI 绿，然后结卡归档。

### 不做的事

- 不改 `vendor/dsh` 任何文件、不调 pin；
- 不删除 `e2e.yml` 的 preflight、不用全跳过冒充绿；
- 不改 headless 的默认隔离工具集与 persona 语义，只改变文本归档/生成方式；
- 不把本机凭据或任何 secret 值写入仓库、日志或卡；
- 不为这次纯治理/文档/生成源修复新增 Agent Note（现有决定与测试/合同已能解释；若要变更触发面合同另记）。

## 收口补记

- **CI Gate 11d 历史深度**：CI run `49617015968` 在 `actions/checkout` 浅克隆下把祖先 `6646703` 误判为非祖先；`b1abddc` 给 `ci.yml` 加 `fetch-depth: 0`，并补 `tests/checks/ci-checkout-history.test.ts` 正/负控。CI run `49619620746` 起通过。
- **J9 同目标刷新竞态**：CI run `49619620746` 的 J9 超时，根因是导航 revision 刷新时 effect cleanup 无条件递增 `sourceReqRef`，把尚未返回的 citation source 读取作废；`4b30357` 改为同目标 revision 保留在途读取、内容变化/目标变化才失效，并补 `tests/client/companion-and-provenance.spec.ts` 2 条回归与 1 条负控（26/26）。
- **本地负载观察**：最终源码修改后主机 load average 约 37，`pnpm cdp:journeys` 在 J6 菜单探针超时；同一源提交 `62ea128` 的远端 CI `49622507896` J1–J12 全绿。J6 探针与委派菜单代码本次未改，功能回归由远端 CI 的 12/12 覆盖。

## 外部结果三要素

- **触发**：接手体检发现三个 2 分 GAP；用户点名修复所有已知问题并让 12 维转绿。
- **用户得到**：随包文档准确说明 headless 整行替换风险；persona 有唯一可编辑源和生成门；活跃区无过期研究；当前 HEAD 有全量测试/发布/浏览器/CI 证据。
- **完成条件**：本卡验收标准全部绿；工作树 clean；当前 SHA 远端 CI 绿；发布 tarball 与生成文档一致；本卡归档。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---:|---|---|---|---|---|---|
| 1 | Headless 用户文档明确整行替换 config | 文档 | 随包 README、安装手册模板与生成后的 `_dist/安装手册.md` | 两处均有「整块替换、不是深合并、已有 profile 需逐键合并」提示；checks lane 守卫；Gate 13 不红 | 删除提示会让守卫变红 | `tests/checks/persona-generation.test.ts`；`tools/release/export-dist.ts` |
| 2 | 通用 persona 唯一源 + headless 生成 freshness | 生成 | `personas/general.md`、`patches/cabinet-core.patch.yml`、`headless.patch.yml` | `pnpm gen-personas --check` 零 diff；Gate 8 纳入 freshness；篡改任一副本变红；现有组合/快照测试绿 | 手工改 headless 文案 → Gate 8 / 单测红 | `tools/build/gen-personas.ts`；Gate 8；组合测试 |
| 3 | 过期研究归档且 Gate 15 拦截无活消费者 | 治理 | `_backlog/research/261215-*`、Gate 15 | 活跃索引无该题、归档索引有该题、题名页 status 已定性/结论/归档日期齐全；活跃 research 仅归档消费者时 Gate 15 变红 | 仅删目录或只搬索引 → Gate 15 红 | `checks/gates/docs-collab.ts`；`tests/checks/research-lifecycle.test.ts` |
| 4 | 当前 HEAD 的 CI、真浏览器、装包与 live 证据 | 证据 | 本地 `check:ci` / `release-smoke` / `e2e.yml`；GitHub Actions | 当前 SHA 主 CI 成功；release-smoke 与 `walk:dirty` 成功；`e2e.yml` 手动 run 成功且 preflight 保持 fail-loud | 任一项失败 → 不关本卡；secret 缺失按备选路径记录 | `checks/release/*`；GitHub run；验收台账 |
| 5 | 发布物与文档新鲜 | 发布 | `_dist`、`docs/reference/customization-atlas.generated.md` | `pnpm dist-freshness` 绿；`pnpm docs:atlas:check` / Gate 8 绿；tarball 与当前输入一致 | 任一旧 → 重生成后再关 | `tools/release/export-dist.ts`；Gate 8 |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 立卡与切片台账 | 已完成 | 本文件；`_backlog/issues/README.md` 活跃索引登记 |
| S1 归档无消费者研究 + Gate 15 生命周期检查 + 红/绿负控 | 已完成 | Gate 15 先红：`_backlog/research/261215-dsh-030-upgrade-assessment/README.md: active research has no live consumer`；归档后活跃索引为空、归档题名页 `status: 已定性` + 结论 + 归档日期齐全；`tests/checks/research-lifecycle.test.ts` 3/3；`verify --gate 13,14,15,16` 全绿；相关相对链接修复。 |
| S2 Headless 整行替换文档 + canonical persona 生成源/Gate 8 + checks 守卫 | 已完成 | `personas/general.md` 单源 → `tools/build/gen-personas.ts` 生成两份 patch 标量块（`node tools/build/gen-personas.ts --check` 零 diff）；Gate 8 已接入 `generatedPersonaProblems`；`tests/checks/persona-generation.test.ts` 4/4（含头/源漂移负控与随包文档警告守卫）；`tests/host/cabinet-composition.spec.ts` + `headless-overlay-guard.spec.ts` 20/20；`pnpm typecheck` 5/5；Gate 8/13/14/15/16 绿。`_dist/安装手册.md` 随源更新留 S4 重导出。 |
| S3 当前 HEAD 全量验证、CI 推送、`e2e.yml` 真模型证据、发布冒烟 | 已完成 | 本地 `pnpm check:ci` 在 `c5347d1` 全绿（874/874、17/17、12/12 journeys、walk、pack-parity、release-smoke、upgrade-smoke）；当前源 `62ea128` CI [`49622507896`](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49622507896) success（877/877 across 114 files、17/17、12/12、walk:green、pack-parity、release-smoke、upgrade-smoke）；with-key E2E [`49623629654`](https://github.com/ethan-jiang-1/ai_dsh_assitant/actions/runs/49623629654) success；仓库 secret 已配置且未入库。新发现的 shallow-checkout 与 J9 竞态修复见收口补记。 |
| S4 重建 `_dist`/atlas、发布文档、结卡归档 | 已完成 | `_dist` tarball 与安装手册在 `4b30357` 干净树重导（manual 提交 `62ea128`，tarball sha `487b7448…`）；`pnpm dist-freshness`、`pnpm docs:atlas:check` 绿；源提交 `62ea128` 上 `pnpm typecheck` 5/5、lint 0；tag `0.4.0` 指向本收口提交；本卡归档、活跃索引清空、归档索引已加；`vendor/dsh` 零改动。 |

## 关闭条件

验收标准 1–5 全部有真跑证据；切片台账全部「已完成」；`审查：agent` 已记并写明实际跑过的命令和结果；工作树 clean，远端当前 SHA CI 绿，tag `0.4.0` 对齐本收口提交；`vendor/dsh` 零手工改动。满足后翻 `可关闭：是`，`git mv` 进 `_backlog/_archive/settled_issues/` 并更新两边索引。
