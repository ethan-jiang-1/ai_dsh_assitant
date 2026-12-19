---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-711：机械门禁 Gate 3 / Gate 4 / Gate 8e / Gate 9 存在假绿绕过漏洞

> 严重级别：P1（四道核心安全/隔离门禁对典型违规输入返回空数组（假绿））｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本分别向 `presetIsolationProblems`、`sidebarPreservationProblems`、`dshHomeInheritanceProblems` 喂入未展平 `insert` 的 vendor row、`disabled: !!js "true"`、变量改名读 `DSH_HOME` 三组负例，实跑全部返回 `[]`；并读码发现 `CORE_SECURITY_REDLINE_OVERRIDE_IDS` 漏 6 条推荐链红线。

## 现象与现场证据
- 读码检查 [architecture-boundary.ts](../../checks/gates/architecture-boundary.ts#L163-L235)、[composition.ts](../../checks/gates/composition.ts#L138-L145) 与 [safety-isolation.ts](../../checks/gates/safety-isolation.ts#L14-L27)。
- 实跑 PoC（`P23_gates`）：`gate4InsertIgnored: []`（`vendorRows.some` 未展平 `insert`）、`gate3JsDisabled: []`（`disabled: !!js "true"` 绕过 `=== true`）、`gate9Rename: []`（`const h = process.env.DSH_HOME` 改变量名即绕过 `/const\s+dshHome\s*=/`）。
- 读码确认 Gate 8e：`CORE_SECURITY_REDLINE_OVERRIDE_IDS` 仅含 5 项，遗漏 [cabinet-core.patch.yml](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml#L360-L381) 标为 `[SECURITY/CONFIG RED-LINE]` 的 6 条 DSH 0.3.0 推荐链覆盖。

## 根因（读码确认）
- 门禁采用浅层字段相等或脆弱正则代替结构展平与 AST/语义检查，且红线清单未随 DSH 0.3.0 同步更新。

## 复现
1. 调用 `presetIsolationProblems`、`sidebarPreservationProblems`、`dshHomeInheritanceProblems` 传入上述对应负例输入，均返回 `[]`。

## 修复方案（候选，未选定）
- 方案 A：Gate 4 用 `collectCordisRows` 展平 vendor rows，Gate 3 用 `parseCordisYamlWithJsMarkers` 拒绝非 `false` 的 `disabled`，Gate 8e 补齐 6 条推荐链红线，Gate 9 扫描任意非白名单源码直接读取 `process.env.DSH_HOME`（代价：需核对并登记合法读取脚本白名单）。
- 方案 B：在 `tools/maintenance/probe-gates.ts` 加入上述 4 类变异负例探针并接入 CI（代价：轻微增加自检耗时）。
