---
status: 待落地
opened: 2026-12-24
---

# 落地：测试 flake 治理 —— 观测仪表、等待面收敛与时间预算复测

> 立卡：2026-12-24 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否
> 授权：用户 2026-12-24 确认「可以的」启动，并要求所有想做的收在同一张 issue 内。
> 去向说明：只改测试跑器、测试资产与 CI artifact，不引入持久架构契约；证据住本卡。

**问题与期望结果：** [测试资产 flake 与 CI 成本评估](../research/261224-test-asset-flakiness-cost/261224-test-asset-assessment.md) 测得 202 文件 / 1494 用例 / 一次全量 436.56s，并用已知事故和静态扫描指出：这套测试的防线强，但 flake 没有仪表（无 repeat、无失败 JSON 留档、无耗时趋势），当前时间预算（`maxWorkers: 2`、60s/600s/30s）是 2026-12-20 负载事故后的补偿。期望得到：**下一次 CI 红或抖动时，能回答“是不是 flake、哪个用例、第一次与重复跑的结果、谁在什么时候到期前修掉”**；同时不牺牲本仓已经成立的“无 retry、skip 不绿、空跑不绿”底线。

**当前情况：** 评估已定性；外部同题调研（用户提供 topic-07，2026-12-24）已吸收 quarantine 的 owner/数量/期限边界、first-attempt 通过率优先、运行态证据与按簇修根因。探索到此为止——本卡不再留待答问题，下面全是已定决策与实施切片。

**下一步：** 从 S1 开始按切片台账推进；每片完成写证据、再开下一片。

## 已定决策（探索结束，2026-12-24）

- **先观测，不改默认判定**：加 `--repeat N` 的显式 opt-in 诊断入口；默认 `pnpm test` 仍只跑一次、`retry` 仍为 0、skip 仍判 fail。`--repeat` 是诊断器，不是让红变绿的机制。
- **失败 JSON 留档**：失败时把 Vitest JSON report 写到稳定路径并上传 CI artifact；成功时只把 top-N 慢文件摘要写日志，不新增数据库。
- **quarantine 本卡不做**：现在没有 real flake 条目；将来若出现，按新 BUG/issue 处理，且必须同时有 owner、数量上限与到期日（turn `skip` 当绿）。本卡不为“万一”放行 `.skip`。
- **按簇、限范围地条件化等待**：只处理 5 个固定睡眠热点文件的 57 处；不一键改动全部 88 行 `setTimeout`。
- **时间预算用数据复测**：S1/S2 后跑 3 次暖机全量，记中位数与 top-N；再决定 `maxWorkers`/timeout 是否动。不得把 timeout 调大当修复。
- **CI 成本只做查账后的确定项**：查清 `Prepare vendor/dsh artifacts` 在 cache hit 后仍花 81–111s 的 stage；不先拆 job。`live` 车道默认保持现状（CI 无 key 自跳；本地实测一次 3.36s 真模型调用）。PTS/DeFlaker/PFS/LLM 分诊暂缓（无历史数据）。

## 已知与未决

- 历史 ADR / 禁区已核：`docs/testing.md` §八「全层禁 retry」与「不做覆盖率 KPI」；[261220-round1-retro-hardening](../_archive/settled_issues/261220-round1-retro-hardening.md) 已用 `maxWorkers: 2` + 等待余量止血；[为缩短墙钟拆探针车道被否决](../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) 的重启条件（连续 3 次暖跑中位数 ≥50% 墙钟且 ≥15s）本次实测未满足（`gate-sampling` 占 20.8%，且无三次中位证据），不得重提。
- 外部同题证据（用户提供 topic-07，2026-12-24）：隔离必须同时有 owner/数量上限/期限；first-attempt 起步，不先上选测模型；E2E 需要运行态证据；按共现簇修根因；确定性 flake 与 `checks/eval` 的概率方差分轨。本仓的 `checks/eval` 已独立 opt-in，这条不改变它的门禁地位。
- **未决问题：无。** 新的 flake 事实 → 开新 BUG 卡（带现场），不改变本卡的既定边界。

## 方案与取舍

- **S1 观测仪表**：`checks/test/run.ts` 失败时保留 Vitest JSON report（并上传 CI artifact），成功时输出 top-N 慢文件；加显式 `--repeat N`（手动/夜间，不进 PR 门）并输出 first-attempt 与 `pass^k`；给上述行为补红绿测试与负控。
- **S2 等待面收敛**：`companion-and-provenance`（19）、`cabinet-host-and-roster`（15）、`round2-r1-archive-ownership`（11）、`coordinator-failure-matrix`（7）、`cabinet-routes`（5）的固定 `await sleep` → 条件等待；保留原来的状态断言，不放大 timeout。
- **S3 时间预算复测**：3 次暖机 `pnpm test` 记录墙钟中位数与 top-N，再决定 `maxWorkers` / `testTimeout` / wait 预算是否维持；只留读数，不直接调大。
- **S4 CI 成本查账与收口**：查 `Prepare vendor/dsh artifacts` 81–111s 的 stage（cache hit 后）；确为可省则修，无证据则记"不动作"；对齐 `docs/reference/commands.md` / `docs/testing.md` 的入口说明，完成收口证据。
- **不做**：加 retry、覆盖率 KPI、拆 `gate-sampling` 车道、把 `checks/eval` 的 `pass^k` 搬到确定性测试上当豁免、全局 timeout 放大、PTS/DeFlaker/PFS。
- **quarantine（不在本卡）**：若出现真实 flake，单开卡按 owner + 上限（如 ≤8 条）+ 到期（如 ≤1 周）+ fail-closed 登记；本卡不建白名单。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 观测仪表 | 已完成 | 失败 JSON 留档 + top-N 慢文件 + `--repeat` 诊断 + CI artifact + 红绿测试 | `b9a350d`；`pnpm test` 1496/1496（435.7s，slowest 输出生效）、`typecheck` 5/5、lint/dup、`verify` 17/17；新增 `--repeat`/报告守卫 25 用例通过 |
| S2 等待面收敛 | 已完成 | 5 文件 57 处固定睡眠 → 条件等待，不做全仓替换 | `0af5b68`；五文件 `setTimeout/sleep` 命中 57→14、`await setTimeout` 44→9（剩下的是 5 处负向安静窗口、2 处模拟延迟与 timer 拦截）；五文件 87/87 通过，typecheck 5/5、lint |
| S3 时间预算复测 | 待推进 | 3 次暖机全量的中位数与 top-N，再裁预算 | — |
| S4 CI 成本查账与收口 | 待推进 | `Prepare` 81–111s 的 stage；文档对齐；收口 | — |

## 验收标准

1. 失败时保留可追溯的 Vitest JSON（用例名、时长、状态）并可从 CI run 下载；成功时至少有 top-N 慢文件耗时写入日志/summary（不新增数据库、不把成功当失败）。
2. 存在显式 opt-in 的 repeat 入口，报告 first-attempt 与 `pass^k`；默认 `pnpm check` 仍只跑一遍、`--retry` 仍为 0、`.skip` 仍判 fail；任何一个 repeat 轮次失败都不能被总判定洗绿。
3. S2 的 5 个文件字面量 sleep 数量显著下降，同一状态断言仍成立；全量 `pnpm test` 绿。
4. S3 不少于 3 次暖机全量的墙钟读数与中位数落卡，预算调整有读数依据或明确不动。
5. S4 给出 `Prepare` 时间的 stage 归因（修或明确不动作）；相关文档更新且 `pnpm verify` 17/17；不改 `vendor/dsh`。
6. quarantine 明确不做并写在本卡；若引入，必须有 owner、数量上限、到期日与失效 fail-closed 的测试证明（并在新卡）。

## 关闭条件

S1–S4 全片完成、`pnpm verify` 与相关全量测试绿、切片台账全部有证据后归档；如果某片被实测否掉，写明"不做"及读数即可。
