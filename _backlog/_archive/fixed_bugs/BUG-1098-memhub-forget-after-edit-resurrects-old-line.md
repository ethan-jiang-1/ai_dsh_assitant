---
status: 已修
severity: P1
opened: 2026-12-27
source: e2e
classes: [M9, M11]
---

# BUG-1098：记忆行内改过后点「忘掉」会复活被改掉的旧内容

> 严重级别：P1｜发现：2026-12-27（e2e）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 2026-12-27，`pnpm e2e:ui` 起隔离 e2e home（`runtime/e2e/home`），用 `probes/cdp/cdp-driver.ts` 的
  headless Chrome 走真实 UI：记忆 → 它记得的 → 对「沟通偏好」点「改」→ 保存为
  `沟通偏好：改成更短的一句话（E2E-EDIT）` → 该条点「忘掉」。读 `api/cabinet.file?key=USER.md`
  看到旧文案被恢复。
- 合同对照：`docs/contracts/product.md` P3「支持行内两步改/忘」；按钮与 aria-label 都是「忘掉」。

## 最早可拦截层
- 层：client happy-dom。`tests/client` 已能挂 Memory Hub 并点 `dsha-memhub-user-forget-*`
  （`cabinet-ui-slots.spec.ts` 的 BUG-112 段甚至断言 applied 提案上的忘掉发 `revert`），
  但没有覆盖「applied 的 edit 提案 + 当前行已被改成新文案」这一格：断言点忘掉后发出的是删除当前行，
  而不是恢复被 edit 掉的旧行。只需一个带 edit proposal 的 client 测试即可打红。

## 现象与现场证据
- 编辑保存后 `USER.md` 行：`- 沟通偏好：改成更短的一句话（E2E-EDIT）`。
- 随后点这一条的「忘掉」，`USER.md` 行变回：
  `- **沟通偏好**：先给结论与关键依据，再展开细节；涉及数字必须给出计算过程与来源行号。`
  （旧文案复活，列表也重新显示旧文案，而不是把这条删掉）。
- 同一个 `api/cabinet.state` 的 `recentMemoryApplies`：最近一条 `manual_edit` 的
  `status` 从 `committed` 变 `reverted`；文件 sha 回到 edit 前。页面无 console error / 请求失败
  （除预期的 409 之外本次无）。

## 根因（读码确认 / 假设）
- `packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx` 的 `forgetEntry`
  先判 `if (matched?.status === 'applied') { resolveMemoryProposal(matched.id, 'revert') }`。
  host 的 `revert` 走 `undoApply` → `readDreamSnapshot(beforeSnapshot)` 整文件恢复；
  对「edit 后」的提案这会把 `beforeSnapshot` 里的旧行放回来，而不是删掉用户此刻看到的新行。
  同一分支对 append 提案刚好等价于删除，故旧测试/旧路径察觉不到。

## 复现
1. `pnpm e2e:ui`，打开交接的 URL；进「记忆」→「它记得的」。
2. 对一条 USER.md 记忆点「改」，改成新文案并保存。
3. 在新文案那一条点「忘掉」。
4. 实际：旧文案恢复（内容回滚 + proposal 标 reverted）；期望：该条被删掉，
   不发生「把已经忘掉修改前内容又放回来」。

## 修复方案（候选，未选定）
- 方案 A（最小）：`forgetEntry` 对 `matched?.status === 'applied'` 的 edit 不调用 `revert`，
  对当前行调用 `memoryItem({ action: 'delete', targetLine })`；apply 记录留作最近变化。
  代价：需要把「用户显式忘掉」与「撤销某次 applied 提案」分开；现有断言要重新裁决。
- 方案 B（结构性）：host 把 `revert` 的语义改成「撤销该次操作的行补丁」而不是整文件快照，
  edit revert 也只恢复被改行；`forget` 仍应是 delete。代价：大，需审历史快照恢复语义。

## 修好定义
- 值域：applied edit proposal（`previousLine` 存在或 `operation` 为 rewrite / merge）→「忘掉」调用 proposal `forget`（删除当前行并标 `reverted`，不恢复旧行）；applied append proposal（无 `previousLine`）→ 保持 `resolveMemoryProposal revert`；pending / 无匹配 → 保持现有 `memoryItem delete` 路径。
- 表示：「忘掉」是显式删除当前行；proposal `revert` 仍保留撤回语义，两条操作不混用；`forget` 与 `revert` 都只对 applied 提案开放。
- 时序：行内 edit 保存产生 applied edit proposal → 点忘掉 → 当前行被删除、旧行不复活、提案变 `reverted`（AmbientDock 不再显示可撤回的旧回执）；删除失败返回 409 并保留当前行，可重试。
- 相反证据：`tests/client/cabinet-ui-slots.spec.ts` BUG-112 段对 applied append proposal 断言 `revert`，保留（append 的 revert 等价于删除）；新增 `forgetting a line produced by an applied edit proposal deletes the current line instead of reverting to the old text (BUG-1098)` 与 host `forgetting an applied edit proposal deletes the current line and marks it reverted without restoring previousLine (BUG-1098)`。
- 升维：`revert` 的整文件快照撤销不能承担「忘掉」；host 新增 `forget` 动作在同一 brain 锁内删除当前行并退役提案，客户端按提案形状选择 forget / revert。
- L1重构：`handleMemoryProposal` 新增 `forget` owner（删除当前行 + 标 reverted，不读旧快照），`forgetEntry` 对 applied edit 调 `forget`，避免残留 applied 回执与快照复活。

## 修复关联
- 改动：`src/client/panels/memory-hub-panel.tsx` 新增 applied-edit 判定，edit 提案「忘掉」走 proposal `forget`（append 仍 `revert`）；`src/client/contract/api.ts` 扩展 action；`src/host/routes/brain-routes.ts` 新增 `forget` 分支（删除当前行、要求 linked committed apply、标 `reverted`）；`src/host/memory-write-facade.ts` 新增 `retireCommittedApplyLocked`，复用 `revertLinkedMemoryRecords` 退役 apply + proposal 并写 DREAM suppression。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增 BUG-1098 用例失败（忘掉发 `revert`，未发 `forget`）。
- 绿：5 个 B3 spec 文件 71 passed（含 client `forgetting a line produced by an applied edit proposal deletes the current line instead of reverting to the old text (BUG-1098)` 与 host `forgetting an applied edit proposal deletes the current line and marks it reverted without restoring previousLine (BUG-1098)`；host 测试用真实 `handleMemoryItem edit` 生成 linked apply，断言当前行与旧行都不在、proposal/apply 均 reverted）。
- 兄弟面：`tests/client/cabinet-ui-slots.spec.ts` BUG-112 applied append → `revert` 保持；AmbientDock applied 回执在 `forget` 后随 proposal `reverted` 消失；facade 的 apply ledger/suppression 与正常 undo 共用同一退役 helper。
