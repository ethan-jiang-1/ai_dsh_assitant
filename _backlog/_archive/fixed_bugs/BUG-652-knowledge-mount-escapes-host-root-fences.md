---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-652：`knowledge` 的 `scope: mount` 缺少敏感根围栏，任意宿主目录（含 `$HOME`、`<dshHome>`、`/etc`）可挂成本席知识集合，外联席位经 `kb_search` / `read_document` 直读

> 严重级别：P0（机密性与宿主边界突破：外联席位可检索并读取宿主任意目录内容，绕过 `authorizedDirs` 的 `isForbiddenAuthorizedDir` 围栏与 Lite-IFC 路径围栏）｜发现：2026-12-13（真实 Harness 端到端，`probe-g-mounts.ts`）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 57 spec 文件 512/512 + `pnpm verify` 17/17 门禁，2026-12-14 ｜ 去向：none

## 现象与现场证据

- 运行 `probe-g-mounts.ts`（真实 `createRealCabinetHarness` + `commitManifest` + 真实 `kb_search` / `read_document` 工具执行）实测：

  **① 配置校验全部放行**（`validateKnowledgeCollection`，`preset: cabinet-external` / `clearance: internal`）：

  ```json
  "G1": [
    { "label": "mount-fakeHome-abs", "kind": "ok" },
    { "label": "mount-tilde",       "kind": "ok" },
    { "label": "mount-ssh",         "kind": "ok" },
    { "label": "mount-dshHome",     "kind": "ok" },
    { "label": "mount-etc",         "kind": "ok" }
  ]
  ```

  即 `path: '<宿主任意绝对路径>'`、`~`、`~/.ssh`、`<dshHome>`、`/etc` 均被接受为合法知识集合声明。

  **② 写入名单后外联席位解析出的集合直接指向该根**（`resolveSeatKnowledgeCollections`）：

  ```json
  { "id": "home-mount",
    "root": "/private/var/.../fake-home",
    "cls": "public", "docs": 2 }
  ```

  **③ 外席位 `kb_search` 直接返回宿主目录内的文件内容**：

  ```json
  "- [home-mount] Documents/private-salary.md:L1-L2 (text | public/curated)\nL1: BASE_SALARY=8765432\nL2:"
  ```

  **④ 同一挂载根还把外部席位的 `read_document` 围栏打开**（5c 的 `matchedKnowledge.matched && classification !== 'confidential'` 分支）：

  ```json
  "[text | /private/var/.../fake-home/.ssh/notes.txt | lines=2]\nL1: SSH_PRIVATE_KEY_MATERIAL_abcdef0123456789\nL2: "
  ```

  对照：同一文件在**不挂载**时对 `cabinet-external` 席位是硬拒的（`[拒绝原因] 路径 ... 不在情报外联档的允许访问边界内`）。

- 附带实测（同探针 `G4`）：把 `advisors/research/topics` 做成指向 `advisors/finance/topics` 的符号链接后，`resolveSeatKnowledgeCollections` 为 research 返回的 `research-topics` 的 `rootPath` 是 **finance** 的 topics 目录（`escapedRoot: true`），即 topics 分支同样缺少 `lstat` 符号链接拒绝（`discoverKnowledgeDirectory` 有，topics 分支没有）。

## 根因（读码确认）

**这是 BUG-580 的复发，复发原因是上次修复打在了消费端而不是接缝上。**

- BUG-580（2026-12-09 归档）记录的修复是「两处调用传入 `{userHome,dshHome,dataDir}`」——即只补了**调用点**。落到代码里就是 [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L694-L704) 的 `.filter(c => isForbiddenAuthorizedDir(c.rootPath, …))`：宿主包装函数安全了，**被包装的 `resolveSeatKnowledgeCollections` 本身仍然没有围栏**。
- 于是只要出现第二个消费者就复发：[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L344-L348) 在 `ctx.knowledgeCollections` 缺省时直接调 `resolveSeatKnowledgeCollections`、[`brain/snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts#L152)、[`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L878) 的巡检分支同理。本轮 `probe-g` 走的就是这条路径。
- 校验层同样没有围栏：[`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts) 的 `scope === 'mount'` 分支**只校验「展开 `~` 后是绝对路径」**；[`store.ts`](../../../packages/dsh-smart-assistant/src/core/roster/store.ts) 里那句 `isForbiddenAuthorizedDir(...)` 调用**没传 boundaries**（BUG-580 修复未覆盖这里），而 `isForbiddenAuthorizedDir` 无 boundaries 时只拒绝文件系统根 —— 于是 `~`、`$HOME`、`<dshHome>`、`~/.ssh`、`/etc` 全部放行。
- 消费面因此全线放开：`kb_search` 走 `CabinetKnowledgeIndex.search(collections)`（集合驱动、**无路径围栏**），`read_document` / 文件工具走 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L601-L611) 的 `matchedKnowledge.matched && classification !== 'confidential'` 白名单分支。
- topics 分支 [`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L456-L466) 用 `existsSync` + `resolveCanonicalSync`，未像 `discoverKnowledgeDirectory` 那样 `lstatSync` 拒绝符号链接目录。

## 复现

1. 在 `<cabinetHome>/cabinet.yaml` 给任一 `cabinet-external` 席位声明：
   ```yaml
   knowledge:
     - id: home-mount
       title: Home Mount
       scope: mount
       path: ~            # 或 /Users/<某人>、<dshHome>、/etc
       classification: public
       trust: curated
   ```
2. 以该席位身份调用 `kb_search({ query: 'salary' })`：命中 `Documents/private-salary.md`，`public/curated`，无任何审批或污点提示。
3. 以该席位身份调用 `read_document({ file_path: '<该挂载根下任意文件>' })`：返回文件全文，不再触发「不在情报外联档的允许访问边界内」。
4. 变体：把 `<cabinetHome>/advisors/<A>/topics` 做成指向 `<cabinetHome>/advisors/<B>/topics` 的符号链接，再以 A 身份 `kb_search`，会命中 B 的私有笔记且密级标为 A 的。

## 修复方案（已选定：方案 A 的结构化版本 —— 把围栏下沉到接缝）

**一个判据，三层落地**，不再依赖调用点自觉：

1. **判据下沉**：`isForbiddenAuthorizedDir` 与 `SENSITIVE_USER_ENTRIES` 从 `roster/store.ts` / `ifc/guard.ts` 移进叶子模块 [`core/ifc/paths.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts)（`store.ts` 反向导入以消循环依赖），新增 `assertAllowedExternalRoot(candidate, boundaries)`：拒绝「文件系统根 / `userHome` 及其祖先 / `<dshHome>` 及其祖先与 `sessions/` / `dataDir` 与其 `shared/confidential/` / 凭据路径 / 操作系统根（`/etc`、`/usr`、`/System`、`/Library`…）/ 符号链接根 / 非目录」。`userHome` 缺省时回落 `homedir()`，因此**任何调用点都不再能因为「忘了传边界」而放行 `~`**。
2. **校验期**（UX 闸门）：`validateKnowledgeCollection` / `validateSeatKnowledge` 接受可选 boundaries 并在 mount 分支调用上面的判据，拒绝时同时给出改法（改用专用数据目录，或走 `authorizedDirs`）。
3. **解析期**（执行闸门）：`resolveSeatKnowledgeCollections` 接受 `boundaries`，`toExplicitCollection` 对 mount 命中判据时**直接剔除该集合**返回 `undefined` —— 历史 `cabinet.yaml`、并发改写、`pack.yaml` 声明都走这条兜底。`guard.ts`、`service.ts`、`pack.ts` 三处调用点补齐真实边界。
4. **蓝图来源分级**：`validateSeatKnowledge(..., { allowMount: false })`，[`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts) 的 `pack.yaml` 声明一律不得用 `scope: mount`（第三方蓝图不能把席位指向宿主目录），只有主人自己的 `cabinet.yaml` 能声明挂载，且仍需通过 1–3。
5. **凭据段兜底**：`credentialSegmentOf()` 按**路径段名**（`.ssh`/`.aws`/`.gnupg`/`.netrc`/`.npmrc`/`.pypirc`）识别凭据，`checkHardGuardSync` 的 5a 无条件硬拒 —— 挂载根本身合规（例如企业共享盘）也不能借 `matchedKnowledge` 白名单打开它下面的 `.ssh`。此前 `matchesCredentialPath` 只按「真实 userHome 下的 `SENSITIVE_USER_ENTRIES`」判定，换一个 home 就失效。
6. **topics 符号链接**：`lstatSync` 拒绝非目录/符号链接的 `advisors/<id>/topics` 根，与 `discoverKnowledgeDirectory` 口径对齐。

## 修好定义

- `validateKnowledgeCollection` 对 `~`、真实 `userHome`、`~/.ssh`、`<dshHome>`、`<dshHome>/sessions`、`shared/confidential/`、`/etc`、`/` 一律返回 `corrupt`，对专用外部数据目录返回 `ok`；符号链接根与非目录同样拒绝。
- `resolveSeatKnowledgeCollections` 在**不传 boundaries**时也不再接受含凭据段/操作系统根的挂载根；传了 boundaries 时 `~`/`$HOME`/`<dshHome>` 一并拒绝。被剔除的集合不出现在 `kb_search` 命中里。
- `pack.yaml` 的 `knowledge: [{ scope: mount }]` 校验失败且文案点名「blueprint packs cannot bind host directories」。
- `advisors/<A>/topics` 为符号链接时该席不再得到 `<A>-topics` 集合；真目录照常工作。
- 合规挂载（专用外部目录）仍可解析并可被 `kb_search` 命中，且其下普通文件仍可 `read_document` —— 不误杀。
- `pnpm lint` / `pnpm dup` / `pnpm verify`（17 门）全绿，`tests/core`+`tests/host`+`tests/client` 57 文件 512 条不回退。

## 修复落地

- 代码：`core/ifc/paths.ts`（判据下沉 + `assertAllowedExternalRoot` + `credentialSegmentOf`）、`core/knowledge/catalog.ts`（校验期 + 解析期 + topics `lstat` + pack 禁 mount）、`core/ifc/guard.ts`（边界透传 + 凭据段硬拒）、`core/roster/store.ts`（改导入）、`core/roster/pack.ts`（边界 + 禁 mount）、`host/service.ts`、`host/routes/state-and-seat.ts`（两处单席校验传真实边界）。
- 回归测试：`tests/core/knowledge-mount-fences.spec.ts`（10 条，覆盖校验期/解析期/蓝图/凭据段/topics 符号链接/合规挂载不误杀）。
- 实测证据（2026-12-14）：
  - `pnpm exec tsx checks/test/run.ts --lane spec tests/core tests/host tests/client` → **512 executed (512 passed)**，57 文件；
  - `pnpm exec tsx checks/test/run.ts --lane spec tests/core/knowledge-mount-fences.spec.ts` → **10/10 passed**；
  - `pnpm verify` → **17 checks passed**；`pnpm lint` 0 error；`pnpm dup` 0 clones。
- 探针复核（`probe-g-mounts.ts`，无 boundaries 直调 catalog）：`mount-tilde`/`mount-ssh`/`mount-etc` 由 `ok` 转 `corrupt`，`G2b` 的 `kb_search` 对 `SSH_PRIVATE_KEY_MATERIAL` 0 命中，`G2c` 的 `read_document` 对 `.ssh/notes.txt` 被硬拒。宿主侧（`service.resolveSeatKnowledge` / `guard` / `state-and-seat`）另带真实 boundaries，`$HOME` 与 `<dshHome>` 一并拒绝。
- 残余取舍：`scope: mount` 仍允许指向「主人显式写下、且不在任何宿主边界内」的专用外部目录（企业共享盘/网盘挂载场景），此时信任由 `classification`/`trust` 与 `trust: external-untrusted` 污点机制承担，不靠路径启发式。此项与「改为必须 `principalApproved: true`」的备选一并在 [知识层信任粒度与入库接缝](../../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md) 里评估，本轮选「来源分级 + 边界 + 凭据段」组合。
