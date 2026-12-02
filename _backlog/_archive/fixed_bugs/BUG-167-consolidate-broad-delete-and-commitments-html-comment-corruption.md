---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-167：后台记忆巩固 `delete` 凭子串误删多条无关记忆、`rewrite` 受 `$&` 污染，且 `commitments.md` 含 `<!--` 往返损坏 `sourceSessionId`

> 严重级别：P2（文件脑纯核数据保真缺陷：误删记忆、`$&` 展开损坏、承诺元数据损坏与代理对截断）｜发现：2026-12-02（RE-03 探索式测试 E3 与 E2 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在 `packages/cabinet-core/src/brain/` 文件脑纯核及记忆撤回路径中，实测发现四处相邻的数据保真与边界缺陷，均会在正常中文/含符号业务文本下造成静默误删或数据损坏。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-04-brain-memory-conflicts.ts`（第 5–7 节）与 `probe-05-inbox-watcher.ts`（Section C）实测输出：

1. **后台巩固 `delete` 子串误删多条独立记忆 + `rewrite` 受 `$&`/`$$` 污染**：
   - 初始记忆含 3 行：`- 研发预算上限 100 万`、`- 市场预算保持稳定`、`- 法务条款不变`；
   - 执行 `{ op: 'delete', targetText: '预算', importance: 3 }` 后，**两条含「预算」的独立记忆全部被删**，仅剩 `- 法务条款不变\n`；
   - 同函数 `rewrite` 直接调用 `working.replace(targetText, text)`，新文本中的 `$&` / `$$` 会被 JS 替换模式误展开。
2. **承诺账本 `commitments.md` 含 `<!--` 往返损坏 `sourceSessionId`**：
   - 写入 `text: '完成 `A` --> `B` 架构迁移 <!-- 备注 -->'`，经 `renderCommitmentsMarkdown` + `parseCommitmentsMarkdown` 往返后：`text` 被截断为 `'完成 `A` --> `B` 架构迁移'`，且 `sourceSessionId` 丢失损坏为 `'unknown'`（E2 `probe-02` CASE 7 经 `POST /api/cabinet.commitments { action: "edit" }` 同样独立复现）。
3. **`recall.ts` 截断 emoji 代理对**：`readAdvisorTopics` 摘要在第 160 码元处截断 `🔥` 产生孤立高代理 `0xd83d`（`isLoneHighSurrogate: true`，与 BUG-090 客户端同类）。
4. **`handleMemoryProposal` `revert` 假成功**：当对应记忆行已被用户手工编辑导致 `reverted.removed === false` 时，`POST /api/cabinet.memory-proposal { action: "revert" }` 仍返回 `200 ok: true` 并将提案标为 `status: 'reverted'`。

## 根因（读码确认）

1. [consolidate.ts:232, 239-242](../../packages/cabinet-core/src/brain/consolidate.ts#L232-L242)：`working.replace(targetText, text)` 未使用函数替换回调；`delete` 用 `.filter(line => !line.includes(targetText))` 误删全部包含子串的行。
2. [commitments.ts:56-58, 63](../../packages/cabinet-core/src/brain/commitments.ts#L56-L63)：`escapeMeta` 仅清理 `[\r\n|]+`，未处理 `<!--` / `-->`；解析正则的惰性 `(.+?)` 匹配到正文里的第一个 `<!--` 破坏后续字段解析。
3. [recall.ts:119](../../packages/cabinet-core/src/brain/recall.ts#L119)：`trimmed.slice(0, 160)` 按 UTF-16 码元切片。
4. [cabinet-routes.ts:733-738](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L733-L738)：未检查 `reverted.removed` 即标 `reverted` 并返回 `200`。

## 复现

1. 执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-04-brain-memory-conflicts.ts`，观察第 5、6、7 节输出。
2. 执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-05-inbox-watcher.ts`，观察 Section C 在行已改写时仍返回 `200 status: 'reverted'`。

## 修复方案（选定）

- **方案 A（推荐）**：`consolidate.ts` 中 `rewrite` 改用 `() => text` 回调、`delete` 改为仅删除首个精确匹配行（最多删 1 行）；`commitments.ts` 的 `escapeMeta` 同步清洗 `<!--`/`-->` 且解析正则从行尾匹配最后一个元数据注释；`recall.ts:119` 改用 `[...trimmed].slice(0, 160).join('')` 代理对安全切片；`handleMemoryProposal` 在 `!reverted.removed` 时返回明确提示或 `409`。代价：改动分散在 4 处小函数，均无接口破坏。
- **方案 B**：仅先修 `consolidate.ts` 与 `commitments.ts` 两处直接损毁用户数据的纯核缺陷，其余两项另单跟进。

## 修好定义

1. 记忆合并的 `rewrite` 用函数替换，替换文本里的 `$&`/`$1` 原样保留。
2. `delete` 只删除被寻址的那一行，不再误删所有包含该子串的行。
3. 承诺正文写入前清除 `<!--`/`-->`；解析按行内最后一个 `<!--` 取元数据，手改行不会破坏字段。
4. 记忆召回摘要按码点截断，不劈开 emoji/代理对。
5. `memory-proposal` 的 `revert` 只有在磁盘上真的删掉条目时才返回 200 并标 `reverted`，否则 409。
6. 测试：`tests/core/bug-167-consolidate-and-ledger.spec.ts` 覆盖 1–3。

## 验收证据

- 代码：`consolidate.ts` 的 rewrite 改函数替换、delete 改精确行匹配；`commitments.ts` 的 `escapeMeta` 清除注释标记、解析器从最后一个 `<!--` 取元数据；`recall.ts` 摘要按码点截断；`cabinet-routes.ts` 的 revert 检查 `reverted.removed`，未删到即 409。
- 单测：`tests/core/bug-167-consolidate-and-ledger.spec.ts`（$& 字面、精确删行、注释标记往返、最后标记解析）。
