---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-123：取样范围层没有任何负例——core 测到了，取样没测到

> 严重级别：P2（门禁有效性，系统性）｜发现：2026-12-01（自主审计）｜状态：已修（授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — 探针 + vitest + 全门禁 ｜ 去向：none）

先把一个**误判**记在这里，防止它复活：本仓**有**闸门负例，[`tests/checks/v2-gates.test.mjs`](../../tests/checks/v2-gates.test.mjs) 共 553 行，确实在喂坏输入并断言具体问题串（如 `expect(problems.some(p => p.includes('ok.ts'))).toBe(false)`、`expect(problems).toHaveLength(5)`）。「本仓无负例」不成立。

真正的缺口是它测不到的那一层。

## 现象

那些测试喂的是 gate **core 纯函数**。而**入参**——扫哪些扩展名、扫哪些目录、看不看未跟踪文件、库外目标算不算存在——由 [`checks/verify/run.mjs`](../../checks/verify/run.mjs) 决定。core 再正确，取样一窄，闸门就静默放行，而测试仍然是绿的。

本轮挖出的三条 P2 里有两条长在这一层：

- [BUG-120](BUG-120-gate-11b-skips-untracked-files.md)：取样来自 `git ls-files`，未跟踪文件隐形；
- [BUG-121](BUG-121-gate-10-scans-only-mjs.md)：取样只走 `['.mjs']`。

## 根因（读码确认）

`run.mjs` 里每个 `check(...)` 都自带一段取样表达式（`walk(...)`、`git ls-files`、`readFileObjs(...)`），这些表达式没有任何测试覆盖；`checks/test/` 只有 `home.mjs` / `lanes.mjs` / `preload.mjs` / `run.mjs`，是跑器不是断言。抽查未见取样层负例（未穷举）。

## 为什么它比单条 gate bug 更值得先修

取样层是**所有 16 道门共用的地基**。它的失效方式是"红变绿"，不会自己暴露；只有像本轮这样人工造反例才能发现。单条 gate bug 修一条少一条，取样层不修，修完还会长出下一条。

## 修复方案（候选，未选定）

给取样层加一组**元负例**：对每道门造一个"只在该门取样范围内才可见的违规"，跑 `run.mjs` 断言变红。形态上等同 `CHARTER.md` §5 `EX-02` 里未移植的 `test_gates.py`，但落点应是 `checks/test/`（已有跑器）而不是新目录。

与 [BUG-118](BUG-118-gate-cores-silent-exit-zero-no-entry-guard.md) 是同一族的两种表现：一条是"跑了但没验"，一条是"验了但没看见"。

## 修好定义

- `tests/checks/gate-sampling.test.mjs` 存在并在 `pnpm test` 的 checks lane 中运行；
- 它端到端执行 `pnpm probe:gates` 并断言整表符合预期；
- `pnpm verify` 全绿。

## 修复结论

`tests/checks/gate-sampling.test.mjs` 把反向对照做成常驻测试：跑真实探针表，任一探针不符合预期即红。
新增探针时同时改 `tools/maintenance/probe-gates.mjs` 的 PROBES 与本测试的断言口径（表驱动，无需改测试体）。
已知代价：单次约 15s（克隆 + 7 次全门禁），比纯 core 负例慢一个量级，换来的是采样层第一次有了机械保护。
