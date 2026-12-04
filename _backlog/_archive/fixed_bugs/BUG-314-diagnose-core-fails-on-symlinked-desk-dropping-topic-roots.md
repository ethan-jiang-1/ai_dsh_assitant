---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-314：`diagnose-core.mjs` 未对 `deskDir` 规范化 `realpath`，macOS `/tmp` 等软链工作台导致挑错会话桶并丢弃全部分话题根会话

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（DSH 运行时以规范真实路径登记会话工作目录 `cwd`，而诊断器按字面文本拼接桶名与比对 `cwd !== manifest.deskDir`，在 `--cabinet` 模式下静默漏诊话题会话）｜发现：2026-12-04（源码深度审计（`probes/diagnose/diagnose-core.mjs`））｜状态：排查中

## 现象与现场证据

1. [diagnose-core.mjs](../../../probes/diagnose/diagnose-core.mjs#L451-L460,L532-L539) 对 `deskDir` 直接执行 `encodeBucketDir(deskDir)`，找不到后第 457 行退化盲选 `dirs[0]`；第 537 行严格比对 `cwd !== manifest.deskDir` 跳过任何路径写法不一致的根话题会话。

## 根因（读码确认）

- 缺少 `realpathSync` 路径规范化与目录符号链接兼容比对。

## 复现

1. 在 macOS 将 `cabinet.yaml` 的 `deskDir` 指向 `/tmp/...`（真实为 `/private/tmp/...`）并产生至少 1 条分话题会话。
2. 执行 `buildDiagnosisReport({ home, cabinet: true })`：第 457 行可能选中错桶，且 `collectCabinetRoots` 漏收集分话题根。

## 修复方案（候选，未选定）

- **方案 A**：规范化 `deskDir`（支持不存在时递归向父目录解 `realpathSync`）并用规范路径同时尝试原路径与真实路径查找会话桶及匹配 `hdr.cwd`。
- **方案 B**：直接扫描读取全部含该 `deskDir` 规范路径 `session.cwd` 的目录桶（代价：略微多扫几个桶元信息但完全不丢根）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
