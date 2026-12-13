---
status: 已修
severity: P0
opened: 2026-12-14
---

# BUG-664：`authorizedDirs` 的加载接缝（`validateSeatEntry`）没有边界参数，配合一个指向 `$HOME` 的符号链接即可通过「UI 保存」→「加载 realpath 落到 `$HOME`」→「外联席位读全家目录（含 Chrome Cookies）」

> 严重级别：P0（宿主边界突破 + 机密可外送：`cabinet-external` 席位读到 `<userHome>` 下任意非白名单文件——含浏览器 Cookies 与个人文档——再用 `web_fetch` 外发；这是 BUG-581 经**加载接缝**的复发）｜发现：2026-12-14（纯核链路 + `checkHardGuardSync` 运行期读判）｜状态：已修 ｜ 去向：none（判据与迁移注意留在本卡与 [`docs/contracts/security.md`](../../../docs/contracts/security.md)）｜ 审查：agent — spec 车道 63 文件 557/557、`pnpm verify` 17/17、负控见红

## 现象与现场证据

三段链路，逐段实测：

```json
{
  "routeCheckOnLexical": "ACCEPTED",
  "routeCheckOnRealHome": "userHome or its ancestor \"/Users/<me>\" cannot be added to authorizedDirs",
  "loadResult": { "storedPath": "/Users/<me>", "isRealHome": true },
  "runtimeRead": {
    "homeDocuments": "ALLOWED",
    "chromeCookies":  "ALLOWED",
    "sshStillBlocked": true,
    "writeStillBlocked": true
  }
}
```

- **第 1 段（保存）**：HTTP 保存路径的边界检查跑在**词法**路径上。`isForbiddenAuthorizedDir('<biz>/shared-links', boundaries)`（该路径是指向 `$HOME` 的符号链接）→ `ACCEPTED`；同一函数吃真实 home → 正确拒绝。即符号链接这一跳让保存侧围栏失效。
- **第 2 段（加载）**：`validateSeatEntry({ … authorizedDirs: [{ path: '<biz>/shared-links', mode: 'read' }] })` → `kind: 'ok'`，且**落盘/内存里的路径已被 realpath 成 `/Users/<me>`**（`canonicalizeExistingPath`），围栏仍未响——因为加载侧的 `isForbiddenAuthorizedDir` 没有边界。
- **第 3 段（运行期）**：用这条 `authorizedDirs` 建 `HardGuardContext` 调 `checkHardGuardSync`：`<userHome>/Documents/private.pdf` 与 `<userHome>/Library/Application Support/Google/Chrome/Default/Cookies` 均返回 `undefined`（放行）；`.ssh`（按段名硬拒）与写操作仍被拦——**漏的正是读围栏的根集合**。

- 同一加载接缝还接受另外四类被 HTTP 侧拒绝的根（纯核实测，`validateSeatEntry` 全 `accepted: true`）：`<dshHome>`、`<dataDir>`、`shared/confidential/`、`<deskDir>`。用 `<dshHome>` 那条在运行期实测：其它会话的附件 `<dshHome>/attachments/sess-other/pasted-private.md` 与 `<dshHome>/agents/*` 均可读（`<dshHome>/sessions/` 因 5c 单列仍拦住）。

## 根因（读码确认）

- 边界校验存在**两份**，且各自只覆盖对方漏掉的一半：
  - 保存侧 [`state-and-seat.ts:79`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts#L79) `isForbiddenAuthorizedDir(resolvedPath, boundaries)` —— **有边界**，但输入是 `resolve(expanded)` 的**词法**路径，不做 realpath；
  - 加载侧 [`store.ts:121-122`](../../../packages/dsh-smart-assistant/src/core/roster/store.ts#L121-L122) `canonicalizeExistingPath(resolve(entry.path))` 之后 `isForbiddenAuthorizedDir(resolved)` —— **做了 realpath**，但**没有 boundaries**（无边界时该函数只拒绝文件系统根，见 [`paths.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L166-L205)）。
  两半拼起来没有任何一条路径同时满足「realpath + boundaries」。`validateSeatEntry` 的签名 [`store.ts:222`](../../../packages/dsh-smart-assistant/src/core/roster/store.ts#L222) `(row, label, extraAllowedKeys?)` 根本不接收边界，所以加载路径**在结构上不可能**完成该校验。
- 运行期不为配置兜底：[`guard.ts:355-359`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L355-L359) 直接对 `seat.authorizedDirs` 逐条 `resolveCanonicalSync` 后当作可信根使用（`matchAuthorizedDir` → 5c 的 `matchedAuth !== undefined` 白名单分支），没有任何 forbidden-root 过滤。
- 与 BUG-580→652 同构：修复打在**消费方/单侧入口**，接缝本身不设防，于是换一个入口（这里是从 YAML/UI 落盘再重新加载）即复发。

## 复现

1. `mkdir -p <biz> && ln -s "$HOME" <biz>/shared-links`。
2. 判定保存侧围栏：`isForbiddenAuthorizedDir('<biz>/shared-links', { userHome: homedir(), dshHome, dataDir })` → `undefined`（接受）；换成 `homedir()` → 拒绝。
3. 判定加载侧：`validateSeatEntry({ id:'research', displayName:'研究', roleSummary:'p', preset:'cabinet-external', clearance:'internal', canDispatch:false, canConsult:[], authorizedDirs:[{ path:'<biz>/shared-links', mode:'read' }], skills:[], badge:'R', color:'#112233' }, 'advisors/research/seat.yaml')` → `kind:'ok'`，`value.authorizedDirs[0].path === homedir()`。
4. 运行期：以该 seat 建 `HardGuardContext`（`sessionCwd = <deskDir>`），`checkHardGuardSync(ctx, 'read', { file_path: join(homedir(), 'Documents', 'private.pdf') })` → `undefined`。
5. 生产入口同理：在「我的幕僚」里把某席 `authorizedDirs` 设为上述符号链接并保存（保存侧检查按第 2 步放行），重新加载后 seat 的根即 `$HOME`。

## 修复方案（候选，未选定）

- **方案 A（接缝收口，推荐）**：`validateSeatEntry` / `validateAuthorizedDirs` / `validateSeatKnowledge` 的 `boundaries` 改为必传（或提供 `CabinetBoundaries` 必填参数），加载器 [`pack.ts:518`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L518) 与 [`pack.ts:886`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L886) 的调用点补传 `{ userHome, dshHome, dataDir }`；`src/core` 公开签名变更，需同步所有调用点与 typecheck。（代价：公开面 breaking，`core` 之外的调用点都要改；收益：一份校验、两个入口同判。）
- **方案 B（运行期兜底）**：在 `buildHardGuardContext` 里对 `seat.authorizedDirs` 逐条先过 `isForbiddenAuthorizedDir(canonical, {userHome,dshHome,dataDir})`，命中即整条丢弃并落一条审计。（代价：配置错误被静默降级成「不可读」，用户不知为何授权无效；且不修 `validateSeatEntry` 的公开语义。）
- **方案 C（保存侧 realpath）**：只把 `state-and-seat.ts:79` 的入参改成 realpath 后再判边界。（代价：只堵 UI 入口，pack.yaml / 手改 seat.yaml 照样进；不解决本次复发。）
- A + B 叠加最稳（A 管新配置，B 管既有脏配置）。因触及 `src/core` 公开面与安全合同、且为 P0，按 P0 例外面**不自授权**，等本人拍板。

## 修好定义

- 加载接缝在拿到宿主边界时**拒绝**并报出字段：`validateSeatEntry(..., boundaries)` 与 `loadEffectiveCabinetManifest(dataDir, boundaries)` 对覆盖 `userHome`/`dshHome`/`dataDir`/`shared/confidential/` 或其祖先的 `authorizedDirs` 返回 `corrupt`，且 reason 含 `authorizedDirs`；
- 符号链接按**真实目标**判定：保存侧的词法检查放过、加载侧 realpath 后必须拒绝；
- 执行点兜底：即便 seat 从未过校验（手搓 spec、已加载的脏配置），`checkHardGuardSync` 也会把命中禁止根的授权目录丢掉，外联席位读 `$HOME` 下文件被拒；
- 合法授权不回归：普通目录、`<deskDir>`、`mode: read` 的只读语义（可读不可写）都照旧。

## 修复落地

- [`store.ts`](../../../packages/dsh-smart-assistant/src/core/roster/store.ts)：`validateSeatEntry(row, label, extraAllowedKeys?, boundaries?)`、`validateAuthorizedDirs(..., boundaries)`、`validateCabinetManifest(raw, boundaries?)`、`loadCabinetManifest(dataDir, boundaries?)` 全链补边界；`knowledge` 的 mount 检查同样改吃边界（与 BUG-652 同一条接缝）；
- [`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts)：`parseAndValidateSeatYaml(..., boundaries?)`、`loadEffectiveCabinetManifest(dataDir, boundaries?)`（默认 `{ dataDir }`）、`compilePackDirectory` 以包根为边界；
- [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts)：宿主启动加载时传全三边界 `{ dataDir, dshHome, userHome }`；
- [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)：`authorizedDirs` 在 canonical 之后再过一次 `isForbiddenAuthorizedDir`，命中即丢弃（fail-closed）；
- 冻结资产：[`tests/core/authorized-dirs-boundaries.spec.ts`](../../../tests/core/authorized-dirs-boundaries.spec.ts)（4 用例：禁止根逐条拒绝、符号链接 laundering、`loadEffectiveCabinetManifest` 整链 fail-loud、执行点兜底 + 合法授权不回退）；
- 负控已见红：删掉 guard 的边界过滤 → `the guard must not honour a home-covering authorizedDirs entry` 变红，恢复后绿；
- **迁移注意**：已有脏配置（`authorizedDirs` 覆盖 `$HOME`/`<dshHome>`/`<dataDir>`）会在下次启动被 `refusing to start with invalid cabinet.yaml` 拦下并指名该条目——这是 fail-loud 的预期行为，删掉该条目即可启动；
- 审查：agent — `pnpm build` + spec 车道 63 文件 557/557 全绿，`pnpm verify` 17/17；`vendor/dsh` 零改动。
