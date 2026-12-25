---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1015：`asset-discipline.baseline.json` 缺失时资产棘轮整段被跳过，删基线即关掉守卫

> 严重级别：P1（新装的测试资产棘轮只在 `existsSync(baselinePath)` 内运行；删掉基线或漏提交该文件不会红，`roundN-*` 套件与 BUG 标题测试整段放行）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在 `--root` 临时工作区放一个 `tests/checks/round9-new.test.ts`、不带 `checks/test/asset-discipline.baseline.json`，跑真实跑器；再读 `checks/test/run.ts` 确认唯一调用点被 `existsSync` 包住；`grep` 确认没有任何「基线必须存在」的断言。

## 现象与现场证据
- `checks/test/run.ts:626-634`：

  ```ts
  const baselinePath = path.join(workspaceRoot, 'checks', 'test', 'asset-discipline.baseline.json')
  if (fs.existsSync(baselinePath)) {
    ...
    const discipline = assetDisciplineProblems(workspaceRoot, baseline, { requireMeta: true, today: ... })
    if (discipline.length > 0) { fail(...); return }
  }
  ```

  缺文件时直接跳过，没有 else 报错。
- 实跑（本卡建卡前已复跑）：

  ```
  $ node checks/test/run.ts --root runtime/tmp/scratch/round8/r8-gate-meta/ws-no-baseline --lane checks --quiet
  ✓ test: 1 passed across 1 file(s) (checks=1) in 1.1s
  exit=0
  ```

  该工作区里有 `tests/checks/round9-new.test.ts`。同一文件在基线存在时会被 `assetDisciplineProblems` 报 `a suite filename must name the domain it guards, not an audit round`。
- 其它棘轮（raw-fs / fail-open / unknown-cast）在 `checks/verify/run.ts` 里是 `JSON.parse(read(...))`，缺文件会抛错；只有 `asset-discipline` 这一道是 fail-open。`pnpm verify` 的 16 门也不读这个基线。

## 根因（读码确认）
资产棘轮的运行被 `if (fs.existsSync(baselinePath))` 包裹，缺文件走静默跳过分支。`--root` 临时工作区无基线是测试的合法用法，但它与「真实仓库基线被删」走同一条静默分支，没有 `nonEmptyCorpusProblems` 式的「语料为空必须红」。

## 复现
1. `mv checks/test/asset-discipline.baseline.json /tmp/x`（只读审计里用 `--root` 临时工作区等价复现，不改仓库）。
2. 新建 `tests/checks/round9-new.test.ts`。
3. `node checks/test/run.ts --lane checks` → 不报资产纪律问题（实测 `--root` 版本 exit 0）。
4. `git diff --stat` 只显示删了一个 json；`pnpm verify` 仍全绿。

## 修复方案（候选，未选定）
- 方案 A（推荐）：对默认仓库根（`workspaceRoot === ROOT`）强制要求基线存在，缺失就 `fail('checks/test/asset-discipline.baseline.json missing — ...')`；保留 `--root` 测试工作区可缺省（或加 `--allow-missing-asset-baseline` 显式开关）。代价：改 `checks/test/run.ts` 一处 + 更新「`--root` 无基线」相关测试预期。
- 方案 B：把 `asset-discipline` 搬进 `checks/verify/run.ts` 的 Gate 2（与 raw-fs / fail-open 同处，`read()` 缺文件即抛），runner 只留一条引用。代价：需要给 Gate 2 增加文件系统读并更新相关测试。
- 方案 C：在 `tests/checks/protection-floor.test.ts` 加「baseline 文件必须存在且非空」的断言。代价：只防删除，不防 runner 在别的工作区静默跳过。

## 修好定义
- 值域：默认仓库根下 `asset-discipline.baseline.json` 缺失 → fail；存在 → 正常跑 `assetDisciplineProblems`；`--root` 临时夹具缺基线仍允许（不破坏既有测试夹具）。`tests/checks/test-runner.test.ts` 的「requires the asset-discipline baseline on the default repo root ...」覆盖三态。
- 表示：以 `options.root === undefined` 判定默认根，不依赖 cwd/相对路径。
- 时序：不适用（静态启动检查）。
- 相反证据：既有 `--root` 测试工作区均不带基线，本修保留该合法用法；无旧断言要求默认根缺基线可放行。
- 升维：`existsSync` 包住的调用点在运行时测试跑器，类型/编译层看不见「缺文件即跳过」；需在跑器启动路径 fail-closed。
- L1重构：把「基线必须存在」抽成 `missingAssetDisciplineBaselineProblems` 单源，`checks/test/run.ts` 在跑资产纪律前统一调用。
