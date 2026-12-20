---
status: 待落地
opened: 2026-12-20
---

# 收口：Round-1 复盘后的测试资产、门禁与流程加固

> 立卡：2026-12-20 ｜ 状态：待落地 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：做现在 ｜ 去向：none ｜ 授权：用户 2026-12-20 明示「…最终还是要出issue，然后落地…setup goal 来推动吧，静默自主执行，遇到困难自行克服」 ｜ 来源：[Round-1 复盘研究](../research/261220-round1-remediation-retro/README.md)

**问题与期望结果：** Round-1 43 项 P0/P1 由合同定向探索抓出，既有门禁 0 张；修复中 4 次全量 `pnpm check` 未一次通过（静态门禁/旧测试合同/命名/并发超时），且写进 docs 的矩阵行义务 43 张卡 0 张落地。期望把复盘候选变成 repo 的常设防线：缺陷卡填写点强制三轴与相反证据、门禁有结构变异负控且上游新面未归类即红、共享对抗语料、便宜的 check 早反馈、全量测试有界并发，以及收口状态翻转的单入口。

**当前情况：** 研究已定性（[复盘正文](../research/261220-round1-remediation-retro/261220-round1-remediation-retro.md)），7 个候选按严重性列出；尚未有代码或 templates 改动。

**未决问题：** 无。S1–S7 均按研究排序落地；若切片越小越早回报，按 S1 → S5 → S7 → S2 → S3 → S4 → S6 的次序也可。

**下一步：** 逐片红绿落地并填 ## 切片台账；全量 `pnpm check` 全绿后收口归档。

## 验收标准

1. S1–S7 七个候选逐个落地，每个有可复核的落点与负控/证据（不新增 Gate 13–16 词法门，不加长文空规约）。
2. 每一代码改动有修复前红/修复后绿证据；新增测试符合 `tests/checks/*.test.ts` 车道与五级台阶；不改 `vendor/dsh`。
3. `pnpm check` 全量 945+ 用例与 17/17 门禁全绿（记录实际命令与 worker 配置）；`pnpm probe:gates` 通过。
4. 收口后 research 的消费者/产出的卡与 issue 索引一致，issue 归档 `_backlog/_archive/settled_issues/`，活跃清单清空。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S1 修好定义三轴 | 待推进 | the bug card template + report-bug SKILL + docs/testing matrix obligation | |
| S2 门禁结构变异 | 待推进 | Gate 3/4/9 structural variants, probe entries, upstream preset classification | |
| S3 对抗语料 | 待推进 | shared adversarial input corpus + same-alias同判 table | |
| S4 相反合同搜索 | 待推进 | 修好定义/修复就绪 checklist: opposite evidence + old-test disposition | |
| S5 check 早反馈 | 待推进 | check:quick + lane preflight + docs commands | |
| S6 原子收口 | 待推进 | single-entry backlog bug closeout helper + test | |
| S7 有界并发 | 待推进 | vitest maxWorkers default + pin test | |
