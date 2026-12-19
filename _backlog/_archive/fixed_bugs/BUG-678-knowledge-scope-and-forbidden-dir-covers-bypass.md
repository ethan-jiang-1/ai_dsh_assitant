---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-678：isForbiddenAuthorizedDir 未判 covers 且显式 shared/seat 知识路径无边界校验允许越权索引机密区

> 严重级别：P0（cabinet-external 可将 shared/confidential 等禁区作为 public 集合索引外泄）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S2 回归 6/6 绿 · 相关 knowledge/ingest 7 文件 35/35 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本调用 `isForbiddenAuthorizedDir(<dataDir>/shared)` / `<dataDir>/advisors`，并以 `cabinet-external` 声明 `scope: shared, path: shared/confidential`，实跑观察 `resolveSeatKnowledgeCollections` 放行。

## 现象与现场证据
- 读码检查 [paths.ts](../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L170) 与 [catalog.ts](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L402-L477)。
- 实跑 PoC（`P6_forbidden_covers`）：`isForbiddenAuthorizedDir("/fake/dsh/cabinet/shared", b6)` 返回 `undefined`，`isForbiddenAuthorizedDir("/fake/dsh/cabinet/advisors", b6)` 返回 `undefined`，尽管 `shared/confidential`、`shared/dream` 与 `advisors/<sealed>` 位于其内部。
- 实跑 PoC（`PoC4a/4b`）：在 `seat.knowledge` 声明 `{ scope: "shared", path: "shared/confidential", classification: "public" }` 时，`resolveSeatKnowledgeCollections` 为 `cabinet-external` 放行该机密目录作为 `public` 集合；且显式 `seat.knowledge` 条目直接置 `untrustedFiles: []`，抹掉磁盘 `index.yaml` 已登记的不可信文件清单。

## 根因（读码确认）
- `isForbiddenAuthorizedDir` 仅检查候选目录是否位于禁区内部（`insideOrEqual`），未检查候选目录是否包含（covers）禁区或 `advisors/` 根；同时 `resolveSeatKnowledgeCollections` 对 `scope: "shared" | "seat"` 未约束前缀与软链，也未合并磁盘 `index.yaml` 的更严密级与 `untrustedFiles`。

## 复现
1. 调用 `isForbiddenAuthorizedDir("<dataDir>/shared", boundaries)` 与 `isForbiddenAuthorizedDir("<dataDir>/advisors", boundaries)`，观察均返回 `undefined`。
2. 为 `cabinet-external` 席位配置 `knowledge: [{ scope: "shared", path: "shared/confidential", classification: "public" }]`，调用 `resolveSeatKnowledgeCollections` 观察被当作 `public` 放行。

## 修复方案（候选，未选定）
- 方案 A：在 `isForbiddenAuthorizedDir` 中对 `shared/confidential`、`shared/dream`、`advisors` 及 `sessions` 双向检测 `insideOrEqual || covers`，并收紧 `scope: "shared"` 必须在 `shared/knowledge/` 内、`scope: "seat"` 必须在 `advisors/<seat.id>/knowledge/` 内且合并磁盘 `index.yaml` 的更严密级与 `untrustedFiles`（代价：需更新可能指向 `shared/` 根的旧夹具）。
- 方案 B：在加载期与 `kb_search` 执行期双检每条知识集合的 canonical 根不得覆盖任何受保护子树（代价：多处校验须共用单一核心函数防漂移）。

## 修好定义

1. isForbiddenAuthorizedDir 对 shared/confidential、shared/dream、advisors 根（covers，候选=其父目录）与 sessions covers 也拒绝。
2. resolveSeatKnowledgeCollections 拒绝 scope shared 不在 shared/knowledge 下、scope seat 不在 advisors/<id>/knowledge 下；同根显式声明合并磁盘 index 的更高 classification / trust / untrustedFiles（不重置 []）。
3. 回归覆盖 PoC4a/4b 与 P6。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/paths.ts` `isForbiddenAuthorizedDir` 对 shared/confidential、shared/dream、advisors 根与 sessions 补 covers 判；`src/core/knowledge/catalog.ts` `toExplicitCollection` 限制 shared 只能在 `shared/knowledge/` 内、seat 只能在 `advisors/<id>/knowledge/` 内，并合并 discovered 的更高 classification/trust/`untrustedFiles`。
- 回归：`tests/core/knowledge-round1-s2.spec.ts` BUG-678：shared、advisors 父目录被拒；`scope: shared` path `shared/confidential` 被滤掉；显式 seat knowledge 仍保留磁盘 untrustedFiles。
