---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-966：`detectSensitiveBriefPayload` 漏检中文冒号/括号/等号/`file://`/`.env` 敏感路径；`TaintTracker` 静默丢弃单条损坏会话污点

> 严重级别：P1（干净会话向 `cabinet-external` 发简报绕过 SHA-256 审批；`session-taint.json` 单条损坏时污点洗白）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/Taint）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 实跑 `detectSensitiveBriefPayload` 与损坏单条记录的 `TaintTracker`。

## 现象与现场证据
- `detectSensitiveBriefPayload` 返回 `undefined`：`"请看：shared/confidential/q4.md"`、`"路径:~/.ssh/id_rsa"`、`"path=/Users/alice/board.pdf"`、`"（shared/confidential/deal.md）"`、`"check file:///Users/alice/secret.txt"`、`"see .env for keys"`（对照组 `"请看 shared/confidential/q4.md"` 返回 `'restricted-path'`）。
- 写入 `{"version":1,"sessions":{"victim-sess":"corrupt-string-instead-of-object","victim-sess-2":{"untrustedInput":"true","confidentialRead":1}}}` 后，`TaintTracker.isStoreCorrupt === false` 且 `effective('victim-sess')` 全为 `false`。

## 根因（读码确认）
1. `packages/dsh-smart-assistant/src/core/ifc/taint.ts:116-123` 前置锚点仅允许 `(?:^|[\s"'`(])`，漏了 `：`, `:`, `（`, `=`, `file://`，且未覆盖 `.env`、`advisors/`、`shared/dream/`。
2. `taint.ts:340`（BUG-896 遗留）只检查顶层结构，遇到非对象或非布尔字段的单条会话记录直接 `continue` 静默跳过。

## 复现
1. 调用 `detectSensitiveBriefPayload('请看：shared/confidential/q4.md')` 返回 `undefined`。
2. 在 `session-taint.json` 损坏单个会话条目并实例化 `new TaintTracker({ path })`，观察 `isStoreCorrupt` 为 `false` 且会话污点归零。

## 修复方案（候选，未选定）
- 方案 A（推荐）：扩展前置锚点至 `(?:^|[\s"'`(（:：=,、，]|file:\/\/)` 并补 `.env`/`shared/dream/`/`advisors/`；在 `readPersistedTaint` 中遇任何非法单条会话值即置 `corrupt: true`。（代价：极小改动，补齐 BUG-896 半修复。）
- 方案 B：引入严格 schema 校验并在损坏时隔离备份后 fail-closed。（代价：统一防护版本/类型漂移，改动略大。）
## 修好定义
- 值域：中文冒号/括号/等号/`file://`/`.env`/`.env.example.secret`/反斜杠 `shared\confidential\` 全检出（保留 `.env.example`）；单条会话记录损坏（非对象/非布尔/`confidentialSources`/`updatedAt` 畸形）一律 `isStoreCorrupt === true`（`tests/core/ifc-s2-guards.spec.ts`、`tests/core/ifc-and-calc.spec.ts` BUG-896/966）。
- 表示：兼容 `/` 与 `\` 路径及常见中文标点锚点。
- 时序：损坏 `session-taint.json` 拒覆写并 fail-closed。
- 相反证据：同步更新 `tests/core/ifc-and-calc.spec.ts:718-757`（旧 BUG-896 允许跳过损坏单条记录，违背 fail-closed 契约）。
