---
status: 待落地
opened: 2026-12-16
---

# 推敲：接手体检 GAP 修复与 12 维绿色收口

> 立卡：2026-12-16 ｜ 状态：待落地 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：做现在 ｜ 去向：none ｜ 授权：用户本轮点名（2026-12-16：「好的，GAP有了，接下来你就得弥补这些GAP，你setup一个goal 修复所有已知的问题, 让所有维度回到绿色，让整个repo的质量变到最高 静默自主执行，遇到困难自行克服」）

**问题与期望结果：** 只读体检给出 33/36（三项 2 分黄项）：headless overlay 的整行 config 替换语义未进入随包用户文档、persona 在通用预设与 headless 之间手抄双份；升级调研已无活消费者但仍留在活跃研究区且 Gate 15 不检查生命周期；当前 HEAD 落后远端 61 个提交、没有 CI 覆盖，定时真模型作业因缺仓库 secret 长期红。目标：把这三项修到可验证的绿色，补齐当前 HEAD 的全量测试、浏览器旅程、发布冒烟与可追溯 CI 证据，使 12 维全部有绿色证据且开发/发布判断一致。

**当前情况：** 当前 `master@914ab86` 工作树 clean，`vendor/dsh` 钉在 `dsh-v0.3.0-rc.2@3c8592f`，本机 DSH `0.3.0-rc.2`，Node `v24.23.0`。上一轮只读体检确认：typecheck 5/5、14/16 门禁通过；`_dist` tarball 与当前发包输入 54/55 字节一致；未跑 Gate 7/12、全量测试、clean-profile 安装与浏览器；当前 HEAD 无 CI run。本机 DSH 凭据库已有 `DEEPSEEK_API_KEY`（不读取、不打印值）。仓库的 CI 触发合同要求 `e2e.yml` 保持 `schedule` + `workflow_dispatch` 与 fail-loud preflight（[2026-12-13 CI Note](../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)），因此优先补配置 secret，而不是删掉诚实信号。

**未决问题：** 无待拍板路线；实现中若本机凭据不能配置为仓库 secret，再按 `e2e.yml` 自带的「disable until real-model evidence is wanted again」选项降级并在卡上记录契约变更。

**下一步：** 按切片台账推进 S1–S4，全部本地证据通过后推送并获得当前 SHA 的 CI 绿；最后收口归档本卡。

## 已知与未决

- **历史 ADR 与否决边界核对**：已按 `docs/README.md` 查 `docs/contracts/{product,presets,security}.md`、活跃 `notes/implemented/`、`notes/rejected/` 与 `_backlog/triggers.md`。相关现行决定：① Headless overlay 只作 config override 与 fail-closed（[2026-12-15 DSH 0.3.0 Note](../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md)）；② `e2e.yml` 的 `schedule + workflow_dispatch + fail-loud preflight`（[2026-12-13 CI Note](../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)）；③ 活跃 research 必须至少有一个活消费者（[research/README.md](../../_backlog/research/README.md)）。未命中任何否决禁区；本任务不修改 `vendor/dsh`，不调整钉位，不把凭据写入仓库。
- **待验证事实**：上游 0.3.0 的 patch `- id:` 整块替换 config（仓内 [product.md](../../docs/contracts/product.md) 已实测记录，CLI reference 也明确）；本任务新增的用户文档警告必须与该事实一致。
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
| S3 当前 HEAD 全量本地验证、CI 推送、`e2e.yml` 真模型证据、发布冒烟 | 待推进 | 待补 |
| S4 重建 `_dist`/atlas、发布文档、结卡归档 | 待推进 | 待补 |

## 关闭条件

验收标准 1–5 全部有真跑证据；切片台账全部「已完成」；`审查：agent` 已记并写明实际跑过的命令和结果；工作树 clean，远端当前 SHA CI 绿；`vendor/dsh` 零手工改动。满足后翻 `可关闭：是`，`git mv` 进 `_backlog/_archive/settled_issues/` 并更新两边索引。
