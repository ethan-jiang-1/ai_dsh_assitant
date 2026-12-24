---
status: 推敲中
opened: 2026-12-24
---

# 推敲：测试 flake 治理的第一步 —— first-attempt 观测、repeat 诊断、有期限的 quarantine

> 立卡：2026-12-24 ｜ 状态：推敲中 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：未定

**问题与期望结果：** [测试资产 flake 与 CI 成本评估](../research/261224-test-asset-flakiness-cost/261224-test-asset-assessment.md) 测得 202 文件 / 1494 用例 / 一次全量 436.56s，并用已知事故和静态扫描指出：这套测试的防线强，但 flake 没有仪表（无 repeat、无失败 JSON 留档、无耗时趋势），当前时间预算（`maxWorkers: 2`、60s/600s/30s）是 2026-12-20 负载事故后的补偿。期望得到：**下一次 CI 红或抖动时，能回答“是不是 flake、哪个用例、第一次与重复跑的结果、谁在什么时候到期前修掉”**；同时不牺牲本仓已经成立的“无 retry、skip 不绿、空跑不绿”底线。

**当前情况：** 评估已定性；用户 2026-12-24 提供了外部同题调研 topic-07（flaky & CI cost governance），其中可直接吸收的是 quarantine 的 owner/数量/期限边界、first-attempt 通过率优先、运行态证据（CDP 现场）与按簇修根因；不吸收 PTS/DeFlaker/PFS（本仓没有历史数据）与 Playwright retry/shard、Testcontainers reuse。评估建议的首步（保留失败 JSON、opt-in repeat）尚未实现。

**未决问题：** ① 观测只做“诊断层”，还是同时做 `--repeat`？② quarantine 是否要在本仓引入——本仓现行门禁把 skip 判 fail，引入的话必须回答 owner、上限、到期与自动归还；③ 失败 JSON / 耗时保留多久、放 artifact 还是只在失败时保留，避免产生新存储成本。先答 ①，② 等有真实 flake 数据后再答。

**下一步：** 等用户确认是否启动 P0 观测层；确认后先在 [评估报告的 P0 项](../research/261224-test-asset-flakiness-cost/261224-test-asset-assessment.md) 上拆切片（不先加门禁、不改默认 `retry = 0`）。

## 已知与未决

- 历史 ADR / 禁区已核：`docs/testing.md` §八「全层禁 retry」与「不做覆盖率 KPI」；[261220-round1-retro-hardening](../_archive/settled_issues/261220-round1-retro-hardening.md) 已用 `maxWorkers: 2` + 等待余量止血；[为缩短墙钟拆探针车道被否决](../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) 的重启条件（连续 3 次暖跑中位数 ≥50% 墙钟且 ≥15s）本次实测未满足（`gate-sampling` 占 20.8%，且无三次中位证据），不得重提。
- 外部同题证据（用户提供 topic-07，2026-12-24）：隔离必须同时有 owner/数量上限/期限；first-attempt 起步，不先上选测模型；E2E 需要运行态证据；按共现簇修根因；确定性 flake 与 `checks/eval` 的概率方差分轨。本仓的 `checks/eval` 已独立 opt-in，这条不改变它的门禁地位。
- 未决：本仓暂无任何 flake 实例登记；在出现前不建 quarantine 白名单，也不要为“万一”放行 `.skip`。

## 方案与取舍

- **A（先做，观测层）**：`checks/test/run.ts` 保留失败时的 Vitest JSON report，汇总 per-test duration / failed case 作为 CI artifact；加显式 `--repeat N`（夜里/手动，不进 PR 门），输出 first-attempt 与 `pass^k`。不改默认判定、不改 retry。
- **B（有真实 flake 后再议，quarantine）**：一份小而可审的登记，条目含 test id / owner / opened / expires / 链接的失败证据；到期或超过上限即 fail-closed（由跑器检查，不靠 reviewer 记）。与“skip 必 fail”的现行契约冲突，实现前必须先改 `docs/testing.md` 或此卡裁掉。
- **C（暂缓）**：PTS / DeFlaker / PFS / LLM 根因分诊；缺历史数据，先有 A 的 1–2 周数据再说。
- **不做**：加 retry；全局调大 timeout；按墙钟拆 `gate-sampling` 车道；把 `checks/eval` 的 `pass^k` 搬到确定性测试上当豁免。

## 验收标准

1. 失败时保留可追溯的 Vitest JSON（用例名、时长、状态）并可从 CI run 下载；成功时至少有 top-N 慢文件耗时写入日志/summary（不新增数据库）。
2. 存在一个显式 opt-in 的 repeat 入口，报告 first-attempt 与重复后结果；默认 `pnpm check` 仍只跑一遍且 `--retry` 仍为 0，`.skip` 仍判 fail。
3. 若引入 quarantine（仅在 B 被拍板后）：有 owner、数量上限、到期日与失效 fail-closed 的测试证明；否则本卡应明确写“不做”，并允许关闭。
4. 以上改动有先红后绿/负控证据，`pnpm verify` 与相应 `pnpm test:checks` 绿；`docs/testing.md` 如改契约须同一改动对齐，且没有扩 Gate 13–16 词法门禁。

## 关闭条件

用户决定做现在 → 转 `待落地` 并拆切片实施；决定不做/以后做 → 写明去向并归档。没有决定前保持 `推敲中`，不得从卡自行开工。
