---
status: 已修
severity: P2
opened: 2026-12-22
source: gate
---

# BUG-862：`nodeRuntimeProblems` 只比首个 major.minor：Node 24.22.2 / 25.0.0 / 26.13.0 都不满足 `engines.node` 却判绿

> 严重级别：P2（Gate 6 运行前提门漏判：低于 patch 下界或落在范围空洞的 Node 仍「ok gate 06」，全部 16 门结论失真）｜发现：2026-12-22（Round-5 门禁元验证）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s5-gate-meta.test.ts 20/20 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 门禁元验证（变异判据）：读 `package.json` 的 `engines.node` 真值（`^24.22.3 || >=26.13.1`），用 repo 自带 semver 算 `satisfies`，再喂 `nodeRuntimeProblems` 对照。

```
node --import tsx/esm runtime/tmp/scratch/round5/gates/probe-node-floor.ts
```

## 现象与现场证据

```
actual=24.22.2 satisfies(required)=false nodeRuntimeProblems=[]
actual=25.0.0 satisfies(required)=false nodeRuntimeProblems=[]
actual=26.13.0 satisfies(required)=false nodeRuntimeProblems=[]
actual=24.23.0 satisfies(required)=true nodeRuntimeProblems=[]
```

- 源码：`checks/gates/resolution.ts:30-36` `parseVersionFloor` 只捕获 `major[.minor]`（正则 `/(\d+)(?:\.(\d+))?/`），`:61-62` 只比 major/minor；整个 range 只取第一个数字 token，`||` 后的 `>=26.13.1` 被丢弃，patch 永不比较。`nodeRuntimeProblems` 在 `:47-68`，由 `checks/verify/run.ts:298-302` 接线。
- 合同：`docs/policy.md:14`「实际运行的 Node 满足 `engines.node` 下界（`nodeRuntimeProblems`：低于下界即红…）」。

## 根因（读码确认）

`parseVersionFloor` 把 range 当成一个「floor」而非 semver range 求值，既不读 patch，也不判断 `||` 分支成员关系。

## 复现

1. 读 `package.json` 的 `engines.node = "^24.22.3 || >=26.13.1"`。
2. 调 `nodeRuntimeProblems({ required, actual: '24.22.2' })`（或 25.0.0、26.13.0）——`semver.satisfies` 均为 false。
3. Gate 返回 `[]`；`run.ts` 在这三种 Node 上都会打印 `ok gate 06`。

## 修复方案（候选，未选定）

- 方案 A：直接用 semver 求值 `satisfies(actual, required, {includePrerelease:true})`（gates 已能 `createRequire` 到 semver，见 `vendor-release.ts:12`）。代价：range 解析失败要 map 成 problem。
- 方案 B：解析全部 disjunct、取 `semver.minVersion` 只比下界。代价：修不了 25.0.0（>=24.22.3 但不满足 range）。
- 方案 C：继续用正则但补 patch 比较。代价：仍忽略分支成员关系，只修 24.22.2。

## 修好定义

- 值域：`24.22.2` / `25.0.0` / `26.13.0` 对 `^24.22.3 || >=26.13.1` 全部报问题；`24.23.0` 通过。`it('BUG-862 值域: semver range 不满足的版本全部报红')`
- 表示：patch 与 `||` 分支参与判定；非法/空 range 仍报问题（不静默通过）。`it('BUG-862 表示: range 解析失败仍报问题')`
- 时序：当前 `process.versions.node` 在声明 range 内时 `nodeRuntimeProblems` 为空（现状保持）。`it('BUG-862 时序: 当前 Node 满足声明 range')`
- 相反证据：`docs/policy.md:14` 合同赢；既有 `>=24.9.0` 断言保留。
