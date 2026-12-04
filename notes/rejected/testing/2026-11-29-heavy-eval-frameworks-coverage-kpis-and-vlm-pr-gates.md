# Agent Note: 引入重型外部 Eval 框架、行覆盖率 KPI / CI 重试与在线浏览器/VLM 进 PR 阻断门

Status: rejected — 外部重 Eval 框架带默认缓存与吞错重试陷阱且违背硬规则 8；行覆盖率 KPI 与 CI retry 制造假绿；在线 Browser Agent 与未校准 VLM 截屏自判精度远不足以作 PR 阻断门

## Problem

在构建 `dsh-smart-assistant` 的自动化测试与 Agent 行为评测体系时，最常被工程评审或新介入的 Coding Agent 提议的四项「行业常见最佳实践」分别是：
1. 引入第三方主流 Eval 框架（`promptfoo` / `deepeval` / `ragas` / `inspect_ai`）跑模型评测；
2. 照搬上游 `vendor/dsh` 的 per-file 100% 行覆盖率 KPI 与 e2e `retry: 2`；
3. 将在线自主 Browser Agent 或 VLM 截屏自判接入 PR 阻断门验证 WebUI；
4. 用单次试跑（`n = 1`）或聚合均分放行 Prompt / 技能 / 底座模型变更，或用 LLM-as-a-Judge 直接阻塞 PR。

这些做法在表面上显得「更专业、更严密」，但经工程实证与本仓双重身份（DSH 插件仓 + 有状态多席 AI Agent 应用）对照，全部会系统性引入假绿、成本爆炸或维护失控。

## Proposal

（被否决的方案原样保留。）
1. 在仓内安装 `promptfoo` / `deepeval` / `ragas` / `inspect_ai` 作为行为评测底座，替代基于 `vendor/dsh` 原生套件的轻量 `checks/eval/`；
2. 开启全仓行覆盖率硬阈值门禁（考核 PR 覆盖率百分比）并在 e2e/CDP 车道配置自动 `retry: 2` 消化偶发失败；
3. 用在线 Browser Agent 探索或 VLM 看截图打分充当 WebUI PR 阻断门，替代冻结确定性回放旅程；
4. 以单次运行均分或含惩罚倍数词的同家族 LLM Judge 自动放行/阻断 Prompt 与模型升级，或引入形式化证明（TLA+/Rocq）/ 多 SaaS 数字孪生（DTU）等 L3 重型基础设施。

## 否决理由与一手实证数据

1. **重型外部 Eval 框架（`promptfoo` 等）结构性失真且违背硬规则 8**：实证审计暴露外部重框架普遍存在默认 14 天响应缓存（掩盖模型漂移）、静默自评、宿主机直跑无隔离沙箱、以及高达 10× 吞错重试陷阱；且会把评测底座本身变成第二个需要长期维护的重型外部产品。而本仓钉住的 `vendor/dsh` 已经自带 `dsh-sdk-client`、`dsh-llm-replay`、`dsh-session-snapshot`、`dsh-session-stats`、`dsh-token-meter`，直接复用零外部重依赖。
2. **行覆盖率 KPI 与 CI `retry` 制造系统性假绿**：实证表明 `60.9%` 行覆盖仅对应约 `25.2%` 变异分，把行覆盖率当 KPI 只会倒逼刷水测、锁死私有实现；`retry: 2` 则会用重试掩盖真实竞态与非确定性退化，破坏「首试 vs 终态」诚实度（本仓明确全层禁 retry，改以 `repeat >= 3` 并列报 `pass@k` 与 `pass^k`）。
3. **在线 Browser Agent 与 VLM 截屏自判远未达到 PR 阻断门可靠性**：实证基线显示在线 Browser Agent 单次成本 `$15–30`、同路径一致率仅 `~20%`、缺陷检出 F1 `<30%`；VLM 截屏自判隐式推理得分 `IRS < 5%`、有状态副作用精确率仅 `6.6%–14.1%`；且 UI 确认页绝不等价于后端磁盘落盘。
4. **单跑均分与未校准 Judge 掩盖致命红线退化**：`n = 1` 与聚合均分上涨会遮蔽高达 `24.9%` 的单实例退化与 `10.1%–55.2%` 的条件负翻转（旧对新错 Conditional NFR）；未校准或含惩罚倍数词的同家族 Judge 存在显著奉承偏置，放入 PR 阻断门只会制造高频误报与盲目调参。

## Alternatives considered

- **四平面正交 + DSH-First 底座 + Opt-in 行为评测与冻结确定性 CDP 旅程**——**采纳**。Plane 1/2 全走 `vendor/dsh` 原生测试原语（`agent-loop-testkit`、`llm-replay`、`session-snapshot`、`client-test-runtime`）实现 0 LLM 成本秒级 PR 硬门；Plane 3 用无 Key 回放冻结 5 条 CDP 旅程（`pnpm cdp:journeys`）同验 DOM 与磁盘落盘；Plane 4 在 [`checks/eval/`](../../../checks/eval/README.md) 保持 Opt-in，强制三重 SHA 钉死、`cache: false`、上岗前 no-op FAIL / gold PASS 自检、`repeat >= 3` 并列报 `pass@k` / `pass^k` / Conditional NFR、1998 蜕变触发回归与离线异源校准评委（永不作 PR 阻断门）。完整契约见 [`docs/testing.md`](../../../docs/testing.md) §一与 §八，实施正本见 [四平面 DSH-First 测试工程](../../implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)。

## 重启条件

1. **`packages/cabinet-core/src` 局部覆盖率死代码探测**：仅针对纯核 `packages/cabinet-core/src` 可单独评估 per-file 覆盖率作「未执行死代码探测器」（如 [`docs/testing.md`](../../../docs/testing.md) §八已登记），但仍绝不作全仓 KPI 或行为正确性代理；
2. **外部 Eval 工具**：仅当存在可完全离线运行在隔离 `DSH_HOME` 内、零隐式缓存与吞错重试、且接入后能净删除本仓 `checks/eval/` 大部分自研代码与维护成本的极轻标准工具时再重议；
3. **LLM Judge 进阻断门**：仅当跨模型版本持续证明异源校准评委在全量错题集上具备稳定的 `Youden J`、`TPR/TNR` 与可接受零误报上限时，才考虑从离线建议队列升格。

## Consequences

PR 车道保持秒级、确定性、零 LLM 费用且拒绝假绿；代价是行为评测与探索走查需要维护自研轻量 `checks/eval/` 与冻结回放剧本，且每次底座模型或 Prompt 重大升级时必须人工触发 Opt-in 评测并审阅退化明细，不能指望外部框架一键代劳。
