---
status: 已结
opened: 2026-12-20
---

# 收口：Round-1 复盘后的测试资产、门禁与流程加固

> 立卡：2026-12-20 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — S1–S7 有落盘 + 负控，`pnpm check` 953/953 + 17/17，`pnpm probe:gates` 29/29 ｜ 结案：2026-12-20 ｜ 授权：用户 2026-12-20 明示「…最终还是要出issue，然后落地…setup goal 来推动吧，静默自主执行，遇到困难自行克服」 ｜ 来源：[Round-1 复盘研究](../../research/261220-round1-remediation-retro/README.md)

**问题与期望结果：** Round-1 43 项 P0/P1 由合同定向探索抓出，既有门禁 0 张；修复中 4 次全量 `pnpm check` 未一次通过（静态门禁/旧测试合同/命名/并发超时），且写进 docs 的矩阵行义务 43 张卡 0 张落地。期望把复盘候选变成 repo 的常设防线：缺陷卡填写点强制三轴与相反证据、门禁有结构变异负控且上游新面未归类即红、共享对抗语料、便宜的 check 早反馈、全量测试有界并发，以及收口状态翻转的单入口。

**当前情况：** 研究已定性（[复盘正文](../../research/261220-round1-remediation-retro/261220-round1-remediation-retro.md)）。S1–S7 已全部落地（见切片台账）：缺陷卡模板/`report-bug`/`docs/testing.md` 四轴；Gate 3/4/9 结构变体负控 + 29/29 探针 + Gate 8 上游 preset 未归类即红；共享对抗语料；`check:quick` + 车道预检；`backlog:close-bug` 单入口收口；Vitest `maxWorkers: 2` 与负载等待余量。最终 `pnpm check` → 953/953 + 17/17，`pnpm probe:gates` → 29/29。

**未决问题：** 无。S1–S7 均按研究排序落地；若切片越小越早回报，按 S1 → S5 → S7 → S2 → S3 → S4 → S6 的次序也可。

**下一步：** 已收口归档；后续复发/新缺陷引用本卡另开新卡。

## 验收标准

1. S1–S7 七个候选逐个落地，每个有可复核的落点与负控/证据（不新增 Gate 13–16 词法门，不加长文空规约）。
2. 每一代码改动有修复前红/修复后绿证据；新增测试符合 `tests/checks/*.test.ts` 车道与五级台阶；不改 `vendor/dsh`。
3. `pnpm check` 全量 945+ 用例与 17/17 门禁全绿（记录实际命令与 worker 配置）；`pnpm probe:gates` 通过。
4. 收口后 research 的消费者/产出的卡与 issue 索引一致，issue 归档 `_backlog/_archive/settled_issues/`，活跃清单清空。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 修好定义三轴 | 已完成 | 缺陷卡模板 + report-bug + docs/testing matrix | `_backlog/bugs/README.md`、`.agents/skills/report-bug/SKILL.md`、`docs/testing.md`、`_backlog/methods/adversarial-fence-matrix.md` 四轴就位；`pnpm verify` 17/17 |
| S2 门禁结构变异 | 已完成 | Gate 3/4/9 variants + probes + 上游 preset 归类 | `round1-retro-gate-variants.test.ts` 4/4；`pnpm probe:gates` 29/29（+3 结构探针）；`v2-gates`+`round1-s9-gates`+`round1-retro` 65/65；Gate 8 加 `upstreamPresetCoverageProblems` |
| S3 对抗语料 | 已完成 | shared adversarial input corpus + same-alias同判 | `tests/fixtures/adversarial-input-corpus.ts`（5 路径别名、7 数字形）+ `round1-retro-adversarial-corpus.spec.ts` 2/2 |
| S4 相反合同搜索 | 已完成 | 修好定义/修复就绪的相反证据 checklist | 同 S1 三个填写点 + `docs/testing.md` 三轴/相反证据段；旧断言处置写入 `## 修好定义` |
| S5 check 早反馈 | 已完成 | check:quick + lane preflight + docs | `package.json` `check:quick` 与 `check` 的 `--list` 预检；`pnpm check:quick` exit 0；`docs/reference/commands.md` / README / pre-push-evidence |
| S6 原子收口 | 已完成 | `backlog:close-bug` 单入口收口 | `tools/maintenance/backlog-close-bug.ts` + `tests/checks/backlog-close-bug.test.ts` 2/2；验证 修复落地/审查/去向/修好定义 → 翻两处状态 → 搬卡 → 两索引 |
| S7 有界并发 | 已完成 | Vitest 有界并发 + 负载等待余量 | `vitest.config.ts` `maxWorkers: 2` / `testTimeout: 60s`；`test-runner.test.ts` 9/9；最终 `pnpm check` 953/953 + 17/17（445.4s） |
