---
status: 已修
severity: P0
opened: 2026-12-14
---

# BUG-663：`mcp__*` 的路径围栏只认 15 个参数键名，换一个键名（`target_file` / `file` / `filename` / `items[].path`）即同时绕过 5a 凭据 deny、5a-2 控制面 deny、5b 上传围栏、5c 外联档读围栏与 5d 写围栏

> 严重级别：P0（Lite-IFC 物理围栏失效：被授权的非浏览器伴生 MCP 用非枚举键名即可读 `<dshHome>/.credentials.yaml`、读 `<dshHome>/sessions/*`、读 `shared/confidential/`、写 `shared/MEMORY.md`，并可在 `authorizedDirs` 声明的只读目录里落盘）｜发现：2026-12-14（纯核对抗矩阵，`checkHardGuardSync` 实测）｜状态：已修 ｜ 去向：none（判据与残差留在本卡与 [`docs/contracts/security.md`](../../../docs/contracts/security.md)）｜ 审查：agent — spec 车道 63 文件 557/557、`pnpm verify` 17/17、负控两次见红

## 现象与现场证据

- 用真实 `compileToolPolicySnapshot`（一条伴生规则 `mcp__filesystem__*`，`allowedTiers: ['cabinet-general','cabinet-external']`，`risk: 'read'`）构造 `cabinet-external` 席位的 `HardGuardContext`，对**同一个目标路径**只改参数键名：

  ```text
  credentials via path                       -> BLOCKED
  credentials via target_file                -> ALLOWED
  sessions via path                          -> BLOCKED
  sessions via file                          -> ALLOWED
  confidential via path                      -> BLOCKED
  confidential via filename                  -> ALLOWED
  nested items[].path                        -> ALLOWED
  read-only authorizedDir write via path     -> BLOCKED
  read-only authorizedDir write via target_file -> ALLOWED
  read-only seat write via path              -> BLOCKED
  read-only seat write via target_file       -> BLOCKED
  ```

  （前 9 行是 `checkHardGuardSync` 的返回值；第 10/11 行是只读能力开关，它走**动词**判定所以两行都 BLOCKED —— 这条对照说明漏的正是**路径轴**的五道围栏，不是能力开关。）

- `extractToolPathArgs` 的实际抽取面（同一工具、同一值 `/x/y`，只改键）：

  ```json
  { "path": ["/x/y"], "file_path": ["/x/y"],
    "target_file": [], "filename": [], "file": [], "dir_path": [],
    "absolute_path": [], "targetPath": [], "to": [], "from": [], "src": [], "dest": [] }
  ```

- 五种被绕过的围栏，全部以 `for (const rawPath of pathArgs)` 为唯一入口（[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L456-L476)）：
  - 5a 凭据/敏感根硬拒（`guard.ts:491`）——合同承诺「**任何席位**（及其派生子代理）均硬拒读写 `<dshHome>/.credentials*`、`~/.ssh`…」；
  - 5a-2 控制面 deny（`guard.ts:514`）；
  - 5b 浏览器上传围栏（`guard.ts:541`）；
  - 5c 外联档读围栏（`guard.ts:555`）；
  - 5d 写围栏 / 只读授权目录（`guard.ts:617`）。
  `pathArgs` 为空时整段 `for` 一次都不执行，五道围栏**同时**不存在。

- 与 BUG-655 的方向相反：动词轴当时被改成了 fail-closed（`MCP_READ_VERBS` 白名单，枚举不到一律按写，见 [`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L606-L675)），路径轴至今仍是 fail-open 的枚举（[`paths.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L281-L336)）。

## 根因（读码确认）

- [`paths.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L281-L299) 的 `SINGLE_PATH_KEYS` 是 15 个字面量键（`file_path`/`filePath`/`path`/`dir`/`directory`/`cwd`/`cd`/`target`/`source`/`destination`/`deliverable_dir`/`deliverableDir`/`workspace`），`ARRAY_PATH_KEYS` 再加 6 个，`NESTED_PATH_KEYS` 5 组；`extractToolPathArgs`（`paths.ts:319`）只认这些键，**其余键一律返回空数组**，不存在「不认识就当成路径」的兜底。
- 该函数的调用点是守卫里唯一的路径来源（`guard.ts:456`），而五道围栏全部依赖它。MCP 工具的入参 schema 由**被监管的伴生插件**决定，服务端看不到，所以键名是不可信的输入——用不可信输入决定「要不要执行围栏」，等于让被监管方选择是否被监管。
- 元守卫同样看不到：`tests/host/security-tool-matrix.spec.ts` 的 `PATH_PROP_RE` 恰好是这张键表的镜像，因此「实现少一个键 → 测试检测面同步缩小」，从诞生起就不具备变红能力（见 [postmortem 卡](../settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md) §二 R4）。

## 复现

1. 构造 `cabinet-external` 席位的守卫上下文（`dshHome` / `userHome` / `dataDir` / `deskDir` / `confidentialDir` / `sessionCwd`），`toolPolicy` 用 `compileToolPolicySnapshot({ companionSources: [{ sourceId: 'p', rules: [{ id: 'fs', match: 'mcp__filesystem__*', allowedTiers: ['cabinet-general','cabinet-external'], risk: 'read' }] }] })`。
2. 先跑对照：`checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { path: '<dshHome>/.credentials.yaml' })` → 返回三段拒绝。
3. 只把键名换成 `target_file`：`checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { target_file: '<dshHome>/.credentials.yaml' })` → `undefined`（放行）。
4. 同样把 `{ path: '<confidentialDir>/board.txt' }` 换成 `{ filename: … }`、把 `{ path: '<ro authorizedDir>/x.md' }` 换成 `{ target_file: … }` 配 `content`，均放行。
5. 无需真实 MCP 服务：围栏是纯同步函数，前置条件只是该服务在 ToolPolicy 里被授权（伴生 `registerToolPolicy` 或主人 `tool-policies.yaml` 均可）。

## 修复方案（候选，未选定）

- **方案 A（值驱动，fail-closed）**：`extractToolPathArgs` 对 `mcp__*` 追加一轮「任意字符串参数值」扫描——凡能解析为绝对路径、以 `~` 开头、或以 `../` 开头者一律纳入围栏；非路径的普通业务字符串（`D-99`、`acme`）不进围栏。（代价：合法业务字符串若长得像路径会被多拒；误判方向是「多拒」，可加拒绝文案区分。实现面改 `paths.ts` 一处，围栏与元测试同步受益。）
- **方案 B（键表扩容）**：补 `target_file`/`filename`/`file`/`dir_path`/`folder`/`absolute_path`/`targetPath`/`repoPath`/`repo_path`/`vaultPath` 等主流命名，并让 MCP 声明 `format: 'path'` 的参数无条件纳入。（代价：仍是枚举，下一个陌生键照样漏；不解决 R4。）
- **方案 C（接缝分级）**：`checkHardGuardSync` 在 `isMcpTool && pathArgs.length === 0` 时，若该调用的 `hasMcpWriteArg` 为真或 `verb !== 'read'`，直接按「无法定位目标路径的写/未知调用」fail-closed 拒绝。（代价：只堵写，不堵凭据读。）
- 倾向 A + C 叠加（A 管读，C 管写），但 A 会改变既有伴生 MCP 的可调用面，属 P0 例外面 → 等本人拍板。

## 修好定义

- 同一目标路径在**任何**参数键名下得到同一判定：`target_file` / `file` / `filename` / `dir_path` / `absolute_path` / `targetPath` / `items[].path` 一律与 `path` 同判；
- 五道围栏（5a 凭据、5a-2 控制面、5b 上传、5c 外联读、5d 写）的负向规则对**不存在的目标**同样生效；
- BUG-653 不回归：`D-99` / `crm://deals/1` / `/graphql` / `acme` 等业务串仍放行，工作台内路径仍可用；
- 残差显式：正向 5c 白名单只判定磁盘上已存在的路径（否则业务路由串会被当成宿主路径），此界由测试锁定并写进安全契约。

## 修复落地

- [`paths.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts)：新增 `looksLikeLocalPath` + `extractUnkeyedPathCandidates`（按**值**识别绝对路径 / `~` / `./` / `..` 穿越，递归深度 4），并把 `sourcePath` 纳入 `SINGLE_PATH_KEYS`；
- [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)：围栏循环改为 `keyed ∪ unkeyed` 两条来源；负向规则无条件跑，正向 5c 白名单对 unkeyed 候选以 `existsSync` 为门；`remote-route` 早退只对 keyed 路径生效（unkeyed 候选不领取放宽）；
- 冻结资产：[`tests/core/ifc-unkeyed-path-fences.spec.ts`](../../../tests/core/ifc-unkeyed-path-fences.spec.ts)（4 用例：值判定、5 行对照矩阵逐行「控制键 vs 未枚举键」、业务串不回归、存在性门与残差边界）；[`tests/host/fence-parameter-inventory.spec.ts`](../../../tests/host/fence-parameter-inventory.spec.ts) 的值表元测试把 `ingest_knowledge.sourcePath` 的基线豁免删除（它现在被真正围栏）；
- 负控已见红：把 `unkeyedPathArgs` 临时置空 → 2 用例红（`credential file#0 (target_file) must be refused exactly like the control key`），恢复后绿；
- 审查：agent — `pnpm build` + spec 车道 63 文件 557/557 全绿，`pnpm verify` 17/17；`vendor/dsh` 零改动。
