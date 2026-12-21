---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-821：省略 `classification` 的 external/internal 席 `authorizedDirs` 能过校验，但语义默认 confidential（合同禁止）

> 严重级别：P2（合同写「authorizedDirs 省略 classification 时默认按 confidential 处理」且 external/internal 硬拒 confidential 集合；validateAuthorizedDirs 只在显式 confidential 时拒绝 → 手写 cabinet.yaml 可带语义 confidential 的授权目录，一读就置 confidentialRead、之后自己的公网工具全被硬拒）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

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

## 修好定义

- **值域**：external 席 / internal clearance 席的 `authorizedDirs` 省略 `classification` → `validateSeatEntry` 返回 `corrupt`；显式 `classification: internal` / `public` → ok；general + confidential clearance 省略 → 仍 ok（默认 confidential 被允许）。→ `tests/core/round4-r6-roster-config.spec.ts` 的 `BUG-821 值域: omitted classification defaults to confidential and is rejected for external/internal seats`。
- **表示**：同一个授权目录，省略 `classification` 与显式 `confidential` 得到同一判定（都 `corrupt`）。→ 同文件 `BUG-821 表示: omitted and explicit confidential classifications get the same verdict`。
- **时序**：不适用——`validateSeatEntry` 是纯同步校验（无状态、无落盘副作用，不把默认值写回 seat）。
- **相反证据**：`tests/core/authorized-dirs-boundaries.spec.ts` 原先把 external 席「省略 classification 的授权目录」断言为可准入（把 bug 写成期望）——已改为显式 `classification: internal` 后继续断言越界路径被边界缝拒绝；同文件两条既有用例仍绿。`tests/core/ifc-and-calc.spec.ts` / `tests/host/ifc-taint-hardening.spec.ts` 等 confidential authorizedDirs 用例继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/store.ts` 的 `validateAuthorizedDirs` 引入 `effectiveClassification = classification ?? 'confidential'`，external/internal 的拒绝改为基于有效分类（原先只在显式 `classification === 'confidential'` 时拒绝）。
- 回归：`tests/core/round4-r6-roster-config.spec.ts` 的 2 个 `BUG-821 …` it（修前红 → 修后绿）；`tests/core/authorized-dirs-boundaries.spec.ts` 的 fixture 补显式 `classification: internal` 后 4/4 绿。修前 5 文件 24 红 / 7 绿，修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
