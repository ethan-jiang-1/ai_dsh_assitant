---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-164：`probes/diagnose/diagnose-probe.mjs` 在脏 `matters.json` 下单会话诊断崩溃、0 字节 `.zstd` 遮蔽合法 `.jsonl`，且正则 `readManifestLite` 破坏合法 YAML

> 严重级别：P2（离线诊断工具在脏/边界 home 下崩溃或漏诊）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：排查中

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
