---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-164：`probes/diagnose/diagnose-probe.mjs` 在脏 `matters.json` 下单会话诊断崩溃、0 字节 `.zstd` 遮蔽合法 `.jsonl`，且正则 `readManifestLite` 破坏合法 YAML

> 严重级别：P2（离线诊断工具在脏/边界 home 下崩溃或漏诊）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在脏 home 或合法但非固定格式排版的 `cabinet.yaml` 下，`probes/diagnose/diagnose-probe.mjs` 存在三处健壮性缺陷：脏 `matters.json` 致单会话模式崩溃、损坏 `.zstd` 遮蔽同目录合法 `.jsonl`，以及手写正则 `readManifestLite` 误截含撇号 `deskDir` 与漏解乱序 YAML 席位。

## 现象与现场证据

运行 `node runtime/tmp/explore/e5-dirty-home-ops/probe3-diagnose-probe.mjs`（Test 3B、3C、3D）实测输出：

1. **脏 `matters.json` 致单会话诊断崩溃（Test 3B.1）**：`shared/matters.json` 含 `[null, {"matterId":"mtr-1"}]` 时，`diagnose-probe.mjs --home <home>` exit 1 抛出未捕获 `TypeError: Cannot read properties of null (reading 'sessionId') at probes/diagnose/diagnose-probe.mjs:253:42`（而同文件 `--cabinet` 模式正常 exit 0）。
2. **0 字节 `.zstd` 遮蔽同目录有效 `.jsonl`（Test 3D.4）**：同一会话目录并存 0 字节 `session.v4.jsonl.zstd` 与有效 `session.v4.jsonl` 时，exit 2 报 `diagnose: no sessions found`。
3. **手写正则 `readManifestLite` 破坏合法 YAML（Test 3C.2）**：合法 YAML 键序 `- displayName: 私人主理人\n  id: chief` 下，`diagnose-probe --cabinet --json` 漏读该席位，`seatId` 变为 `undefined`；当 `deskDir` 含单引号（如 `O'Brien's Desk`）时正则提前截断导致桶定位失败。

## 根因（读码确认）

1. [diagnose-probe.mjs:253, 257](../../probes/diagnose/diagnose-probe.mjs#L253-L257)：单会话分支未过滤 `matters` 中的 `null` / 非对象元素。
2. [diagnose-probe.mjs:126-132, 154-157](../../probes/diagnose/diagnose-probe.mjs#L126-L157)：`findSessionLogInDir` 仅返回首个存在的文件，若该 `.zstd` 解出 0 条记录则直接 `continue`，不回退尝试同目录内其他候选文件（如 `session.v4.jsonl`）。
3. [diagnose-probe.mjs:75-105](../../probes/diagnose/diagnose-probe.mjs#L75-L105)：`readManifestLite` 用正则 `/^deskDir:\s*['"]?([^'"\n]+)['"]?/m` 与 `.split(/\n\s*-\s+id:\s*/)` 硬解析 YAML，无法处理含撇号路径或 `id` 不在首行的合法 YAML。

## 复现

1. 在仓库根目录执行 `node runtime/tmp/explore/e5-dirty-home-ops/probe3-diagnose-probe.mjs`。
2. 观察 Test 3B.1（exit 1 `TypeError`）、Test 3C.2（`seatId: undefined`）与 Test 3D.4（exit 2 漏读同目录 `.jsonl`）。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：在 `diagnose-probe.mjs:209` 统一过滤 `matters` 非对象元素；`loadBucketSessions` 按优先级尝试目录内全部候选日志文件直至读出有效记录；`readManifestLite` 改用根 `node_modules` 已有依赖 `yaml`（`parse`）解析 `cabinet.yaml`（失败安全回退空表）。代价：零新增依赖，彻底消除正则解析脆弱性。
- **方案 B（保持零依赖手写解析）**：修复 `matters` 过滤与候选日志回退，改进引号剥离与按 `\n\s*-\s+` 拆块提取 `id:`。缺点：手写 YAML 仍难覆盖转义字符与块标量等合法语法。

## 修好定义

- `shared/matters.json` 中的 `null` / 字符串 / 数字 / 数组在进入诊断前被过滤为纯对象数组；`--home` 单会话诊断不再抛 `TypeError: Cannot read properties of null (reading 'sessionId')`，`seatId` 等席位绑定正常解析；`summarizeCabinetFederation` 对脏输入同样安全。
- 同一会话目录内 `.zstd` 若解出 0 条记录，按候选优先级回退尝试 `.jsonl` 等其余候选日志直至读出记录；不再出现 exit 2 `diagnose: no sessions found` 漏诊。
- `readManifestLite` 改为**零依赖容错逐行解析**（未采用方案 A 的 `yaml` 依赖）：`id` 不在首行、`deskDir` 含撇号（双引号、单引号 `''` 转义、未加引号三种合法写法）、`deskDir` 出现在 `seats` 之后、`canConsult` / `skills` / `authorizedDirs` 等嵌套列表、行内注释、缺失/损坏 manifest 均能正确处理并安全回退。
- 单会话 / 联邦两条 CLI 路径的 exit-2 契约由 `DiagnosisInputError` 保留；非预期异常仍按原样抛出（不吞错）。
- 回归测试全部落在 `tests/host/session-diagnose.spec.ts`（spec 车道禁止 `child_process`，因此把 home 读取收敛到 `buildDiagnosisReport` 以便进程内端到端验证），使用合成 home / 日志 / YAML 夹具。

## 验收证据

- 代码：
  - [diagnose-core.mjs](../../probes/diagnose/diagnose-core.mjs)：新增 `findSessionLogFilesInDir`（按候选顺序返回目录内全部日志）、`loadBucketSessions`（逐候选尝试，0 记录时回退）、`readManifestLite` 容错逐行解析 + `parseYamlScalar`（引号/撇号/行内注释）、`sanitizeMatters`（脏 matters 过滤）、`encodeBucketDir`、`collectCabinetRoots`、`buildDiagnosisReport`（把 home 读取从 CLI 收敛到可测核），并在 `summarizeCabinetFederation` 入口对 `matters` 再过滤一次。
  - [diagnose-probe.mjs](../../probes/diagnose/diagnose-probe.mjs)：只保留参数解析与输出，捕获 `DiagnosisInputError` 后按原契约打印 `diagnose: …` 并 exit 2。
  - [diagnose-core.d.mts](../../probes/diagnose/diagnose-core.d.mts)：补齐上述导出的声明类型（`CabinetManifestLite` / `CabinetManifestSeat` / `DiagnosisInputError` / `buildDiagnosisReport` 等）。
  - [session-diagnose.spec.ts](../../tests/host/session-diagnose.spec.ts)：新增三个回归用例 `parses a hand-edited cabinet.yaml tolerantly … (BUG-164)`、`tries every candidate log in a session directory when a shadowing .zstd file decodes to zero records (BUG-164)`、`filters null/non-object matters and diagnoses a dirty home end-to-end without crashing (BUG-164)`。
- 命令与结果：
  - `node checks/test/run.mjs --lane spec tests/host/session-diagnose.spec.ts` → `tests/host/session-diagnose.spec.ts (11 tests) 24ms`；`test: 11 executed (11 passed, 0 failed) across 1 file(s)`。
  - `pnpm typecheck` → exit 0（两包 `tsc --noEmit`、`tsconfig.test.json`、`tsconfig.scripts.json` 全部通过）。
- 断言内容：
  - YAML：`deskDir: "/Users/test/O'Brien's Desk"`、未加引号的 `O'Brien's Desk`、单引号双写 `O''Brien''s` 三种写法都解出 `O'Brien's Desk`；`- displayName:` 前置而 `id` 在次行时仍得到 `chief`；`canConsult` 嵌套列表不产生幽灵席位；`seats: []` 与缺失 manifest 回退为空席位。
  - `.zstd` 遮蔽：0 字节 `session.v4.jsonl.zstd` + 有效 `session.v4.jsonl` 并存时 `loadBucketSessions` 仍读出 `sess-shadow` 的 2 条记录（`findSessionLogFilesInDir` 同时断言两候选的优先级顺序）。
  - 脏 home：`matters.json = [null, 7, "junk", [], {…}]` + 0 字节 zstd 遮蔽 + 手写 YAML 的合成 home 经 `buildDiagnosisReport({ home })` 得到 `session.id = sess-dirty`、`seatId = chief`、`smells = []`；空 home 以 `DiagnosisInputError` 保留 exit-2 契约而非 null 崩溃。
