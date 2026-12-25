---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M9]
---

# BUG-1030：定时 L4 live eval 在 `actions/checkout` 默认浅克隆下必红——`prompt_sha` 不在对象库，pin 可达性检查 exit 1

> 严重级别：P1（S6 新接入的唯一定时真模型评测车道在 e2e.yml 的默认 `fetch-depth: 1` 下第一次触发即失败；`docs/testing.md` §一.4 的 L4 证据链不可用）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
用 `git fetch --depth 1 <sha>` 造一个真实浅克隆，复跑 `gitCommitExists` 依赖的两条 git 命令；再把 `promptPinReachable:false` 喂给 `evalPinStalenessProblems` 看报错文本。

## 现象与现场证据
```
$ git -C shallow2 log --oneline | wc -l
       1
$ git -C shallow2 cat-file -e 5ccaf320016dea985a82d88075d609db31094236^{commit}
fatal: Not a valid object name 5ccaf320016dea985a82d88075d609db31094236^{commit}
exit=128
$ git -C shallow2 rev-list --count 5ccaf320016dea985a82d88075d609db31094236..HEAD
fatal: Invalid revision range ...
exit=128
```
```
evalPinStalenessProblems(promptPinReachable=false):
["pins.prompt_sha (5ccaf320) is not a reachable git commit in this repository",
 "pins.code_sha (5ccaf320) is not a reachable git commit in this repository"]
```

`.github/workflows/e2e.yml:37` 的 `actions/checkout@v4` 没有 `fetch-depth`（默认只取单 commit），而 `.github/workflows/ci.yml:24-29` 明确写了 `fetch-depth: 0`；`.github/workflows/e2e.yml:91-94` 是 S6 新加的 eval 步骤。`checks/eval/run.ts:68-70` 的 `gitCommitExists` 是 `git cat-file -e <sha>^{commit}`，`82-83`、`272-275` 对任一 problem `process.exit(1)`；报错文案来自 `checks/eval/lib/config-audit.ts:313-315`。

## 根因（读码确认）
S6 把 pin staleness 检查接进了 e2e.yml，但该 workflow 的 checkout 保持默认深度 1；`gitCommitExists(promptSha)` 需要历史 commit 对象，浅克隆里没有 → `promptPinReachable=false` → 两条 problem → eval 在跑第一个 case 之前 exit 1。ci.yml 有 `fetch-depth: 0`，e2e.yml 没有。

## 复现
1. 按上表造 shallow fetch（或直接读 e2e.yml 的 checkout 缺省值）。
2. 按 `checks/eval/run.ts:78-119` 的顺序计算 `promptPinReachable`；再调用 `evalPinStalenessProblems`。
3. 观察两条 problem 与 exit 1。

## 修复方案（候选，未选定）
- 方案 A（推荐，一行）：在 e2e.yml 的 checkout 加 `with: { fetch-depth: 0 }`（与 ci.yml 对齐）。代价：拉全史（本仓不大），job 时长略增。
- 方案 B：只对 pin 的两个 sha 做 `git fetch --depth=1 origin <sha>`，或在 shallow 时 `git fetch --unshallow`。代价：多一步、失败时要有明确提示。
- 方案 C：pin staleness 仅在 `git rev-parse --is-shallow-repository` 为 false 时启用，浅克隆显式 BLOCKED（不能静默 skip，否则又变成假绿）。代价：小，但 CI 仍拿不到 pin 校验。

## 修好定义
- 值域：e2e.yml 的 `actions/checkout` 显式 `fetch-depth: 0`；浅克隆（depth 1）下 `git cat-file -e <prompt_sha>^{commit}` 失败的问题被消除。与 ci.yml 的 checkout 配置对齐。
- 表示：同一 `actions/checkout@v4` 的 fetch-depth 字段；`prompt_sha`/`code_sha` 是 40 位 commit 对象。
- 时序：定时 e2e 首次运行的生命周期中，历史对象必须在 pin 可达性检查前存在；`fetch-depth: 0` 在 checkout 时完成。
- 相反证据：ci.yml 早已有 `fetch-depth: 0`；e2e.yml 无测试/注释要求默认浅克隆。
- 升维：workflow 配置无类型/单测；只能对齐已工作的 ci.yml 配置。
- L1重构：两份 workflow 共享同一「全史 checkout」约定（e2e.yml 加注释并改 with）。
