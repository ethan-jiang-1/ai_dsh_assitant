---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-746：shared/commitments.md 不在宿主写入围栏：普通席可用 write 直接改写注入全席热记忆的承诺账本

> 严重级别：P1（USER.md / shared/MEMORY.md 都禁止底层文件工具直写，唯独同样进入冻结热记忆（承诺 ≤1,500）的 shared/commitments.md 没被 hostOwned 列表覆盖；general 席 write 被 ALLOWED）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r4-security-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· 相邻 policy/taint suite 32/32 绿 ｜ 去向：none

## 抓法

合同定向探索：对同一 general 席，用 `checkHardGuardSync(ctx, 'write', {file_path})` 对比 `shared/MEMORY.md` 与 `shared/commitments.md`。探针：`runtime/tmp/scratch/round3/security-audit/probe.ts` 第 4 段。

## 现象与现场证据

- 实跑：
  ```
  cabinet-general write shared/commitments.md -> ALLOWED
  cabinet-external write shared/commitments.md -> DENIED
  write shared/MEMORY.md -> DENIED
  ```
- 读码 `core/ifc/guard.ts:663-676` 的 `hostOwned` 列表：control-plane、`skills/`、席位 `SOUL.md/MEMORY.md` 等；随后 `sameFile` 只保护 `USER.md` 与 `shared/MEMORY.md`。`shared/commitments.md` 不在任何一处。
- 合同面：`docs/contracts/data-model.md:10` 承诺账本带原话与来源锚点；`docs/contracts/presets.md:31` 把「承诺 ≤1,500」计入冻结热记忆头。宿主 `host/routes/brain-routes.ts:73-77` 只在 UI 路径校验承诺格式。

## 根因（读码确认）

- 该账本和 USER.md 一样会被注入所有席位的冻结 prompt（`buildFrozenPromptSnapshot`），但写入口有 UI/宿主校验；`write` 工具直写可以绕过格式校验、来源锚点与审计，直接污染每席的常驻上下文（提示注入面）。
- 同一份 `hostOwned`/`sameFile` 围栏明确把其它热记忆文件列为宿主拥有，这里是漏项。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/probe.ts`（第 4 段）
2. 对照 `shared/MEMORY.md -> DENIED` 与 `shared/commitments.md -> ALLOWED`。
3. 最小调用：`checkHardGuardSync(ctx('cabinet-general'), 'write', { file_path: '<dataDir>/shared/commitments.md' })` 返回 undefined。

## 修复方案（候选，未选定）

- 方案 A：把 `shared/commitments.md` 加入 `hostOwned`（与 `shared/*.json` 同列），拒绝底层文件工具直写，只走 `commitmentsOp` / 宿主 API（代价：极小）。
- 方案 B：把承诺账本纳入 `sameFile` 核心档案保护，与 USER.md 同样提示走 remember/commitments API（代价：要补中文拒绝文案）。
- 方案 C：改为由宿主派生的只读视图（不落盘可写文件）（代价：改数据模型）。

## 修好定义

- 值域：general 席 `write`/`edit` 指向 `shared/commitments.md` → `checkHardGuardSync` 返回拒绝；`USER.md` / `shared/MEMORY.md` 的既有拒绝不变；只读访问与宿主 API 路径不受影响。`tests/core/round3-r4-security-neighbors.spec.ts` 的 `it('BUG-746 shared/commitments.md is write-fenced like the other hot-memory files')`。
- 表示：`sameFile` canonical 判定，路径别名/符号链接同判（走既有 canonical 归一）。
- 时序：纯同步 guard、无状态；任何 write/edit 工具调用都过同一分支。
- 相反证据：`tests/host/ifc-taint-hardening.spec.ts` 16/16、`round1-s3-taint` 5/5 等既有写入围栏测试继续绿；不放松 USER.md 围栏。

## 修复落地（2026-12-21）

- 变更：`core/ifc/guard.ts` 的 isWrite 段在 USER.md/shared MEMORY.md 之前新增 `shared/commitments.md` 的 sameFile 拒绝分支，并提示走承诺面板/宿主 API。
- 回归：`tests/core/round3-r4-security-neighbors.spec.ts` 的 BUG-746 it（修前红 → 修后绿）。
