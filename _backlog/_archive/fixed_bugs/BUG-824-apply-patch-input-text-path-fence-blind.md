---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-824：`apply_patch` 的路径藏在 `input` 补丁文本里，`extractToolPathArgs` 看不到——开启 `tool-fs.applyPatch` 即绕过全部路径围栏

> 严重级别：P1（开启一个合法 DSH 配置项即可绕过 5a/5a-1/5a-2/5c/5d 全部路径围栏：`.ssh`、`shared/commitments.md`、`USER.md`、`shared/*.json`、只读知识库；出厂默认 `applyPatch:false`，可达性受限）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r2-*.spec.ts + tests/checks/round4-r2-gate4-ask-user.test.ts 14/14 绿（修前 11 红） ｜ 去向：none

## 抓法

合同定向：`apply_patch` 唯一参数是 `{input: patchText}`（vendor `tool-fs/src/apply-patch.ts:31-33`），`extractToolPathArgs` 只认已知键；用含凭据/commitments 路径的补丁直调 checkHardGuardSync，并和 edit 对照。

```
pnpm exec tsx runtime/tmp/scratch/round4/ifc/probe-apply-patch.ts
```

## 现象与现场证据

```
extractToolPathArgs(apply_patch) = []
guard apply_patch -> ALLOWED (undefined)
guard edit ssh -> [拒绝原因] 所有席位均禁止访问或递归检索凭据敏感路径（命中 ~/.ssh credentials directory）
guard edit commitments -> [拒绝原因] 承诺台账 shared/commitments.md 禁止通过底层文件工具（edit）直接改写
guard apply_patch relative -> ALLOWED (undefined)
```

- `core/ifc/paths.ts:370-449`：只认 SINGLE_PATH_KEYS / ARRAY_PATH_KEYS / NESTED_PATH_KEYS，`PATH_DEFAULTING_TOOLS` 无 apply_patch → `input` 无键命中 → found=[]。
- `core/ifc/guard.ts:527-732` 的 5a/5a-1/5a-2/5c/5d 全在 `for (const {raw} of fenceTargets)` 循环里，fenceTargets 空 → 整段不执行。
- `core/ifc/tool-catalog.ts:210-219`：apply_patch 是 catalog 已知、tags write、restrictable；`patches/cabinet-core.patch.yml:317-323` 的 applyPatch:false 才关掉它。
- `tests/host/fence-parameter-inventory.spec.ts` 只扫 live surface；applyPatch:false 时 apply_patch 不在 surface，`input` 永远没进清单。

## 根因（读码确认）

- 路径在补丁文本里而非 JSON 键；围栏循环只遍历 fenceTargets；evaluateToolPolicy 的 known-native 默认放行。

## 复现

1. 用户 profile 覆盖 `tool-fs` config `applyPatch: true`。
2. cabinet-general 席调 apply_patch，input 含 `*** Update File: ../shared/commitments.md`（或 `~/.ssh/config`）。
3. `extractToolPathArgs('apply_patch', {input}) === []`，guard 返回 undefined，写盘发生；同目标 edit 被 5d 拒。

## 修复方案（候选，未选定）

- 方案 A：解析补丁头 `*** Add/Update/Delete File:` / `*** Move to:`，逐条入 fence（解析失败 fail-closed）（代价：写补丁头解析器）。
- 方案 B：在补丁路径解析完成前把 apply_patch 列 guard 红线 / 从 catalog 删除（代价：失去一个合法工具）。
- 方案 C：PATH_DEFAULTING_TOOLS 加 apply_patch（只止血，cwd 内凭据仍绕）。
- 方案 D：把 apply_patch 的 input 路径纳入 fence-parameter-inventory（applyPatch:true 组合）。

## 修好定义

- **值域**：`apply_patch` 的 `input` 为多文件补丁、`*** Add File:` / `*** Update File:` / `*** Delete File:` / `*** Move to:` 路径（绝对、相对、`~`）逐条入 fence；空/错类型/缺 `*** Begin Patch` / `*** End Patch` 的输入 fail-closed。→ `tests/core/round4-r2-apply-patch.spec.ts` 的 `BUG-824 值域: add, update, delete and move path headers are all extracted and fenced`。
- **表示**：同一目标 `../shared/commitments.md` / 绝对路径 / `~/.ssh/config` / heredoc 包装 / CRLF 与 `edit {file_path}` 得同一拒绝；`extractToolPathArgs('apply_patch', …)` 不再返回 `[]`。→ 同文件 `BUG-824 表示: relative, absolute, tilde and heredoc spellings get the same refusal as edit`。矩阵行：能力=apply_patch × 档位=cabinet-general × 能力开关=applyPatch 开启 × 入口=checkHardGuardSync（tools/pre-execute 与 ctx.tools.guard 共用）× 文件位置=~/.ssh / shared/commitments.md / ../shared/commitments.md / heredoc × 参数拼写=Add/Update/Delete/Move 头 → 与 edit 同拒。
- **时序**：`checkHardGuardSync` 在任何写盘前同步拒绝畸形补丁，磁盘原文件逐字节不变。→ 同文件 `BUG-824 时序: malformed apply_patch input fails closed and leaves the disk untouched`。
- **相反证据**：`tests/core/ifc-and-calc.spec.ts`、`tests/core/ifc-unkeyed-path-fences.spec.ts`、`tests/host/fence-parameter-inventory.spec.ts`、`tests/host/security-tool-matrix.spec.ts` 必须继续绿；新增 `BUG-824 相反证据: a desk-local apply_patch stays allowed while edit fences stay green` 保证 desk 内合法补丁不被误杀。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/ifc/paths.ts` 新增 `scanApplyPatchPaths(input)`（镜像 DSH fs-patch 的 `*** Add File:` / `*** Update File:` / `*** Delete File:` / `*** Move to:` 头与 `<<EOF` heredoc 包装；缺 Begin/End 边界、空路径、非字符串 `input` 标 `malformed`），`extractToolPathArgs` 对 `apply_patch` 并入这些路径；`core/ifc/guard.ts` 在 `apply_patch` 的 `input` 解析失败时同步 fail-closed 返回三段式拒绝，成功解析的每条路径走既有 5a/5a-1/5a-2/5c/5d 围栏。
- 回归：`tests/core/round4-r2-apply-patch.spec.ts` 的 `BUG-824 值域: add, update, delete and move path headers are all extracted and fenced`、`BUG-824 表示: relative, absolute, tilde and heredoc spellings get the same refusal as edit`、`BUG-824 时序: malformed apply_patch input fails closed and leaves the disk untouched`、`BUG-824 相反证据: a desk-local apply_patch stays allowed while edit fences stay green`。修前 `extractToolPathArgs('apply_patch', …) === []` 且 `checkHardGuardSync` 返回 `undefined`（ALLOWED），该文件 4 tests 全红；修后 4/4 绿。
- 相邻 suite：`tests/core/ifc-and-calc.spec.ts`、`tests/core/ifc-unkeyed-path-fences.spec.ts`、`tests/core/ifc-round1-s1-path-fences.spec.ts`、`tests/host/fence-parameter-inventory.spec.ts`、`tests/host/security-tool-matrix.spec.ts` 全绿（含在上 12 core / 3 host 汇总）；全量 core 50 files / 347 tests 绿。
