---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-824：`apply_patch` 的路径藏在 `input` 补丁文本里，`extractToolPathArgs` 看不到——开启 `tool-fs.applyPatch` 即绕过全部路径围栏

> 严重级别：P1（开启一个合法 DSH 配置项即可绕过 5a/5a-1/5a-2/5c/5d 全部路径围栏：`.ssh`、`shared/commitments.md`、`USER.md`、`shared/*.json`、只读知识库；出厂默认 `applyPatch:false`，可达性受限）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
