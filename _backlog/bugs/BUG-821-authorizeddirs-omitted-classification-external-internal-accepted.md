---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-821：省略 `classification` 的 external/internal 席 `authorizedDirs` 能过校验，但语义默认 confidential（合同禁止）

> 严重级别：P2（合同写「authorizedDirs 省略 classification 时默认按 confidential 处理」且 external/internal 硬拒 confidential 集合；validateAuthorizedDirs 只在显式 confidential 时拒绝 → 手写 cabinet.yaml 可带语义 confidential 的授权目录，一读就置 confidentialRead、之后自己的公网工具全被硬拒）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：同一 authorizedDir 分别省略 classification 与显式 confidential，对拍 validateSeatEntry；对照 service.ts 的默认 confidential 语义。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-authdir-class-default.ts
```

## 现象与现场证据

```
external seat with omitted-classification authorizedDir: ok
authorizedDirs[0] = {"path":"/tmp/ext-docs","mode":"read"}
explicit confidential: corrupt
```

- `core/roster/store.ts:105-114` 只在显式 `classification === 'confidential'` 时拒；`host/service.ts:806-808` 的 getConfidentialRootsForTaint 把 undefined 当 confidential（`d.classification === undefined || === 'confidential'`）。
- 合同 security.md:13 明确「省略 classification 默认 confidential」。
- 相反证据：`roster-and-rotation.spec.ts` 没有 authorizedDirs 缺省 classification 的用例。

## 根因（读码确认）

- 校验用显式值，语义默认值没代入；同一个字段缺省与显式 confidential 两条路径判定不同。

## 复现

1. `validateSeatEntry({...preset:'cabinet-external', clearance:'internal', authorizedDirs:[{path:'/tmp/ext-docs', mode:'read'}]})` → ok。
2. 同对象加 `classification:'confidential'` → corrupt。
3. 放进 cabinet.yaml 后 loadEffectiveCabinetManifest 也 ok；读该目录会走 undefined→confidential 分支。

## 修复方案（候选，未选定）

- 方案 A：检查前 `effective = classification ?? 'confidential'`，external/internal 拒绝（代价：既有手写文件变 corrupt，需迁移提示）。
- 方案 B：把 getConfidentialRootsForTaint 的 undefined 改成按 preset 宽松（代价：违反合同默认 confidential）。
- 方案 C：校验时把 omitted 默认值规范化写入 seat 并 warning（代价：写盘副作用）。
