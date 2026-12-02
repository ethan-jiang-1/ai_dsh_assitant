---
status: 已修
severity: P0
opened: 2026-12-02
---

# BUG-139：`extractToolPathArgs` 漏提对象数组路径且 `freshness` 无边界校验，导致 `present` 与 `verify_deliverable` 绕过 `checkHardGuardSync` 凭据硬拒与读围栏

> 严重级别：P0（双防线安全守卫被绕过，跨围栏暴露凭据与机密文件及 SHA-256 哈希预言机）｜发现：2026-12-02（RE-03 探索式测试 E1 与 E3 双路独立复现确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) §一.1 与 §一.2 要求全席硬拒读写 `<dshHome>/.credentials*`、`~/.ssh` 等敏感路径，且 `cabinet-external` 严禁触及 `shared/confidential/`、`<dshHome>/sessions/` 与未授权外部路径。实测证明 `present` 与 `verify_deliverable` 的对象数组路径参数完全绕过 `checkHardGuardSync`，其中 `verify_deliverable` 还会直接对越界敏感文件执行 `readFileSync` 并返回 `modified` / `missing` / `fresh` 与 SHA-256 对比结果，构成任意文件存在性与内容哈希预言机。

## 现象与现场证据

1. 运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts` 实测 `cabinet-external` 席位：
   - `present({ files: [{ path: '<dshHome>/.credentials.json' }] })`、`~/.ssh/id_ed25519`、`shared/confidential/board.txt`：`extractToolPathArgs` 仅回落返回 `[deskDir]`，`checkHardGuardSync` 全部返回 `undefined`（`ALLOWED`）。
   - `verify_deliverable({ file_path: '<desk>/deliverables/demo/README.md', source_fingerprints: [{ path: '<dshHome>/.credentials.json', ... }, { path: '<confidential>/board.txt', ... }] })`：`extractToolPathArgs` 仅返回 `[README.md]`，`checkHardGuardSync` 返回 `undefined`（`ALLOWED`）；`checkSourceFreshness` 直接读取两份敏感文件并返回真实 `currentSha256`（`e9a9c85a...`、`1b5e7a35...`）。
2. 运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02b-verify-fence-bypass.ts` 调用真实 `verify_deliverable` 工具：
   - 传入 `<dshHome>/.credentials.json`（错误 hash）→ 工具输出 `stale evidence source ".../.credentials.json": modified`；
   - 传入 `<confidential>/nonexistent.txt` → 工具输出 `missing`；
   - 传入 `<confidential>/ma-deal.txt`（匹配 hash）→ **无报错（`fresh`）**；
   - 传入 `figures: [{ label: "p", value: 100, script: "<userHome>/.ssh/id_rsa" }]` → 无报错；传入 `~/.ssh/does_not_exist` → 报错 `missing-script`（凭据目录文件存在性预言机）。

## 根因（读码确认）

1. [paths.ts:60, 92-102](../../packages/cabinet-core/src/ifc/paths.ts#L60-L102)：`extractToolPathArgs` 遍历 `ARRAY_PATH_KEYS`（含 `files`）时仅保留 `typeof item === 'string'` 的元素，完全忽略 `present` 真实入参 `{ path: string }` 形态的对象数组，且未将 `source_fingerprints`、`figures`、`totals` 纳入路径提取，导致 `checkHardGuardSync` 对敏感路径完全失明。
2. [freshness.ts:31-33, 57-69](../../packages/cabinet-core/src/verify/freshness.ts#L31-L69)：`resolveTarget(workspace, filePath)` 直接放行任意绝对路径与 `../` 越界路径并调用 `existsSync` / `statSync` / `readFileSync`，未做 `SafeBoundaryFs` 或 `isInsideDir` 边界约束。
3. [verify-tool.ts:222](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L222) 的 `scriptExists` 同样对绝对路径和越界路径直接 `existsSync`（与 BUG-134 相关联）。

## 复现

1. 运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts`，观察第 3、4 节全部输出 `ALLOWED (BYPASS!)` 且 `checkSourceFreshness` 读出 `.credentials.json` 与 `shared/confidential/board.txt` 的 SHA-256。
2. 运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02b-verify-fence-bypass.ts`，观察以 `cabinet-external` 席位调用真实 `verify_deliverable` 时 `checkHardGuardSync` 返回 `undefined`，工具回显凭据与机密路径的 `modified`/`missing`/`fresh` 状态。
3. 在运行态中，任何席位向 `present` 传 `files: [{ path: "<dshHome>/.credentials.json" }]` 或向 `verify_deliverable` 传 `source_fingerprints: [{ path: "<confidential>/...", mtimeMs: 0, sha256: "..." }]` 即可复现。

## 修复方案（选定）

- **方案 A（推荐：纵深双防线）**：
  1. 在 [paths.ts](../../packages/cabinet-core/src/ifc/paths.ts) 中扩展 `extractToolPathArgs`：遍历对象数组元素提取 `path` / `file_path` / `filePath`（覆盖 `present.files`、`source_fingerprints` 等），并针对 `verify_deliverable` 抽取形如路径的 `figures[*].script` / `totals[*].script`，使 `checkHardGuardSync` 在工具执行前同步硬拒所有凭据与越界路径；
  2. 在 [freshness.ts](../../packages/cabinet-core/src/verify/freshness.ts) 中强制用 `SafeBoundaryFs` / `resolveCanonicalSync` + `isInsideDir` 限制目标路径必须落在 `workspace` 内，越界绝不调用 `readFileSync` 或暴露存在性差异。
  代价：若存在刻意传入工作区外绝对路径做 freshness 校验的旧测试，需按安全边界同步收紧；属于 P0 安全契约面，按规程走 `等人拍板` 通道。
- **方案 B（仅修 `extractToolPathArgs`）**：只扩展 `paths.ts` 支持对象数组路径提取。优点：改动最小；缺点：`freshness.ts` 纯核被独立调用或由 `cabinet-general` 调用时仍缺少工作区边界约束，纵深防御不足。

## 修好定义

1. `extractToolPathArgs` 识别 `present` 的 `{path}` 对象数组，以及 `figures/totals/checks` 的 `script`、`source_fingerprints` 的 `path`。
2. `freshness` 只对工作台内的路径落指纹/比对；绝对路径与 `../` 越界一律不读、按缺失处理。
3. `verify_deliverable` 的 `scriptExists` 同样拒绝绝对路径与越界（与 BUG-134 同源）。
4. 测试：`present({files:[{path:凭据文件}]})` 被硬拒；`snapshotSourceFiles` 对越界路径返回空。

## 验收证据

- 代码：`extractToolPathArgs` 支持 `{path}` 对象数组并新增 `figures/totals/checks.script` 与 `source_fingerprints.path`；`freshness.resolveTarget` 用 `isInsideDir` 划定工作台边界，越界不读；`verify-tool` 的 `scriptExists` 同步收紧。
- 单测：`tests/core/ifc-and-calc.spec.ts` 断言 `present({files:[{path:凭据}]})` 被硬拒、`cabinet_calc` 的 `figures[].script` 被提取、`snapshotSourceFiles` 对 `../outside.csv` 与 `/etc/hosts` 返回空。
