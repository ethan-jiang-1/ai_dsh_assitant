---
status: 排查中
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1007：`handoff-core.ts` 凭据与私钥文件名检查区分大小写，可被 `.ENV`、`.PEM`、`.CREDENTIALS.YAML` 绕过

> 严重级别：P1（在大小写不敏感文件系统（macOS 默认）上敏感文件可直接绕过发布泄漏守卫）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Release Gate）｜状态：排查中

## 抓法
`pnpm exec tsx` 实跑 `handoffPathProblems` 大小写对照探针。

## 现象与现场证据
- `lower .env: [".env is a credentials/env file"]`
- `upper .ENV: []`
- `upper server.PEM: []`
- `upper .CREDENTIALS.YAML: []`

## 根因（读码确认）
`checks/release/handoff-core.ts:41-49,83-85` 的 `ANY_FILES.includes(name)` 与 `.endsWith('.key')/.endsWith('.pem')` 未先做 `.toLowerCase()`。

## 复现
1. 调用 `handoffPathProblems('.ENV')`、`handoffPathProblems('server.PEM')`、`handoffPathProblems('.CREDENTIALS.YAML')`。
2. 全部返回 `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `handoffPathProblems` 中将文件名与目录名比较统一 `.toLowerCase()`。（代价：零误报风险。）
- 方案 B：同步核对 `handoff-scan.ts` 扩展名检查（55 行已 `.toLowerCase()`）保持一致。（代价：双端同规。）
