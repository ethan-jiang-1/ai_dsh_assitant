---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-983：`saveCabinetManifest` 缺失 `boundaries` 校验可写入 `<dshHome>/sessions`；`validateCabinetManifest` 拒绝包格式 `activePack`

> 严重级别：P1（写入期与加载期失步：合法写入后下次启动 `corrupt` 变砖；合法包格式 `activePack` 被校验器拒收）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Store）｜状态：排查中

## 抓法
RE-51 `store.ts` vs `pack.ts` 差分审计 + `pnpm exec tsx -e` 探针 `PROBE E` & `PROBE G`。

## 现象与现场证据
- `PROBE E`：`saveCabinetManifest(dataDirE, { ..., authorizedDirs: [{ path: join(dshHome, 'sessions'), mode: 'read-write' }] }, 0)` 写入成功；随后 `loadEffectiveCabinetManifest(dataDirE, { userHome, dshHome, dataDir: dataDirE })` 立即报 `corrupt: DSH sessions directory ... cannot be added to authorizedDirs`。
- `PROBE G`：`validateCabinetManifest({ ..., activePack: '@acme/my-cabinet:exec' })` 报 `corrupt: activePack must be a valid kebab-case identifier`，而 `pack.ts:154-206` 明确支持 `<pkg>` 与 `@scope/pkg:<pack-id>`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/store.ts:380-382,458-470` 中 `saveCabinetManifest` 无 `boundaries?: ExternalRootBoundaries` 参数，传给 `validateCabinetManifest`/`loadCabinetManifest` 的始终是 `undefined`；`validateCabinetManifest` 对 `activePack` 复用 `SEAT_ID_RE` 而未复用 `resolveBlueprintPackLocation` 的包规格解析。

## 复现
1. 调用 `saveCabinetManifest` 写入含 `<dshHome>/sessions` 的 `authorizedDirs` → 成功落盘。
2. 用完整边界调用 `loadEffectiveCabinetManifest` → 立即 `corrupt` 拒绝加载。
3. 对 `activePack: '@acme/my-cabinet:exec'` 调用 `validateCabinetManifest` → 被误拒。

## 修复方案（候选，未选定）
- 方案 A（推荐）：给 `saveCabinetManifest` 增加 `boundaries?: ExternalRootBoundaries`（至少默认 `{ dataDir: resolve(dataDir) }`）并透传给读写校验；导出复用 `parsePackagePackSpec`。（代价：小幅签名扩展，对称修复读写漂移。）
- 方案 B：宿主侧通过强制必传 `boundaries` 的包装函数写入。（代价：编译期杜绝漏传，调用点改动稍多。）
