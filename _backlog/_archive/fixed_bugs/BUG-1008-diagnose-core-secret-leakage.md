---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-1008：`diagnose-core.ts` 泄漏原始命令参数 `c.args` 与 JSON 格式的 `token`/`api_key` 明文

> 严重级别：P1（违反自身脱敏承诺（214 行），运行诊断报告可能直接向终端或导出文件打印凭据明文）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Probes/Diagnose）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
脱敏审计 + `pnpm exec tsx` 实跑 `summarizeCabinetSession` / `formatDiagnosisText` / `redactDiagnosticText`。

## 现象与现场证据
- `--- Native Plugin Traces (1) ---\n- plugin:cabinet/ifc-gate: {"token":"SECRET_JSON_TOKEN_999","api_key":"SECRET_API_KEY_888"}`
- `--- Native Commands (1) ---\n- /login --token=SUPER_SECRET_TOKEN sk-1234567890abcdef -> ok (10ms)`
- `redactDiagnosticText JSON token: {"token":"SECRET_JSON_TOKEN_999","api_key":"SECRET_API_KEY_888"}`

## 根因（读码确认）
1. `probes/diagnose/diagnose-core.ts:1719` 直接插值 `${c.args}` 未调用 `redactDiagnosticText`。
2. `redactDiagnosticText`（174-176,215-227 行）仅匹配 `token=`、`Bearer `、`sk-`，漏了 JSON 键值（`"token":"..."`/`"api_key":"..."`）、`api_key=`、`password=`、`secret=`、`ghp_`、`AKIA` 与私钥块（而 `dev-probe-core.ts:23-26` 已覆盖）。

## 复现
1. 构造含 `command/run`（`args: '--token=SUPER_SECRET_TOKEN sk-1234567890abcdef'`）与插件迹线（`{ token: 'SECRET_JSON_TOKEN_999', api_key: 'SECRET_API_KEY_888' }`）的会话。
2. 运行 `summarizeCabinetSession()` + `formatDiagnosisText()`，明文直接输出。

## 修复方案（候选，未选定）
- 方案 A（推荐）：1719 行与存储层统一经 `redactDiagnosticText(c.args)`，并补全 JSON/冒号/前缀/私钥块脱敏正则。（代价：极小改动，兼顾文本与 `--json`。）
- 方案 B：抽共享 `redactSecretText()` 给 `diagnose-core.ts` 与 `dev-probe-core.ts` 共用。（代价：根除两份脱敏规则漂移。）

## 修好定义
- 值域：命令参数 `c.args`、JSON/KV（含转义引号）敏感值及 `pluginTraces[i].data` 在文本与 `--json` 输出中均脱敏（`tests/host/session-diagnose.spec.ts` BUG-1008）。
- 表示：新增带 `WeakSet` 环保护的递归 `redactDiagnosticValue()`，`KV_SECRET` 覆盖转义引号。
- 时序：在 `summarizeCabinetSession` 落库前即完成脱敏，杜绝原始对象外泄。
- 相反证据：既有 `session-diagnose.spec.ts` 全绿，非敏感字段保留。
