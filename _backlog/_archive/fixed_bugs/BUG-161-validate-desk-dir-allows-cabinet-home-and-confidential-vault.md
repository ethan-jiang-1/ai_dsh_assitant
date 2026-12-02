---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-161：`validateDeskDir` 与 `/api/cabinet.desk` 允许将工作台搬家至 `<cabinetHome>/shared/confidential` 或 `<cabinetHome>` 根目录，致机密区被 `/api/cabinet.source` 越权读取

> 严重级别：P1（工作台安全边界缺口：可将机密目录或幕僚数据根设为工作台）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑路由确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[data-model.md](../../docs/contracts/data-model.md) §一严格区分 `<cabinetHome>`（含 `cabinet.yaml`、`shared/confidential/`、`advisors/`、`audit/`）与干净工作台 `<deskDir>`。实测表明 `validateDeskDir` 未拦截 `<cabinetHome>` 自身及其内部机密/控制子目录，允许用户或接口直接将工作台搬家至 `<cabinetHome>/shared/confidential`，随即全席 `sessionCwd` 与 `/api/cabinet.source` 均可直接读取机密文件。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-04-fuzz-and-consistency.ts`（TEST B）实测输出：

1. `POST /api/cabinet.desk { action: "validate", deskDir: "<cabinetHome>/shared/confidential" }` → HTTP **`200 { ok: true, warnings: [] }`**；
2. `POST /api/cabinet.desk { action: "relocate", deskDir: "<cabinetHome>/shared/confidential" }` → HTTP **`200 ok: true`**，成功将 `host.deskDir` 切换至机密区并在其中写入 `.cabinet-desk`；
3. 随后调用 `GET /api/cabinet.source?target=payroll.txt` → HTTP **`200`**，直接输出机密文件内容 `"CEO_SALARY=9999999\n"`；
4. `POST /api/cabinet.desk { action: "validate", deskDir: "<cabinetHome>" }` → 同样返回 HTTP **`200 { ok: true }`**。

## 根因（读码确认）

- [store.ts:318-382](../../packages/cabinet-core/src/roster/store.ts#L318-L382)：`validateDeskDir` 的 `forbiddenRoots` 仅含 `<dshHome>/sessions`、`~/.ssh`、`~/.aws`、`~/.gnupg` 与 `packageDir`，缺少 `dataDir`（`<cabinetHome>`）上下文与对其根目录及保留子目录（`shared/`、`shared/confidential/`、`advisors/`、`audit/`、`skills/`）的硬拒规则；
- [cabinet-routes.ts:472-476](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L472-L476) 与 [roster-bridge.ts:1601-1605, 1699-1703](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1601-L1605) 调用 `validateDeskDir` 时也未传入 `host.dataDir`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-04-fuzz-and-consistency.ts`。
2. 观察 TEST B：`validate` 与 `relocate` 均接受 `<cabinetHome>/shared/confidential`，且随后 `GET /api/cabinet.source?target=payroll.txt` 返回 HTTP `200` 并读出 `"CEO_SALARY=9999999\n"`。

## 修复方案（候选，未选定）

- **方案 A（推荐：在 `ValidateDeskDirContext` 增加可选 `dataDir` 并拦截保留目录）**：调用方传入 `dataDir: host.dataDir`；当目标真实路径等于 `canonicalDataDir`、或其祖先包含 `canonicalDataDir`（如 `dshHome`）、或落入 `shared`/`advisors`/`audit`/`skills` 任一保留子目录时，返回 `{ ok: false, errorCode: 'forbidden_root' }`，同时继续放行默认 `<cabinetHome>/desk` 与独立目录。代价：需更新 3 处调用方传参。
- **方案 B（仅从 `dshHome` 推导默认 `<dshHome>/cabinet/{shared,advisors,audit}` 禁止列表）**：零签名改动；缺点：用户自定义 `cabinet-host.dataDir` 时无法保护非默认数据根。

> 落地：采用 **方案 A** 的签名与保留目录规则（`ValidateDeskDirContext` 新增可选 `dataDir`），并叠加方案 B 的默认推导作为兜底：未传 `dataDir` 的调用方按 `<dshHome>/cabinet` 判定。
>
> 偏离说明：方案 A 的代价写明「需更新 3 处调用方传参」，本次只更新了 `/api/cabinet.desk`（`handlePostDesk`）这一处；`roster-bridge.ts` 的两处调用不在本次允许改动的文件边界内。为不留下默认安装缺口，`validateDeskDir` 在 `dataDir` 缺省时回退到 `<dshHome>/cabinet`，因此默认安装下 `roster.rotateSeat` / `roster.relocateDeskDir` 仍能拦住 `<cabinetHome>/shared/confidential`。残余风险：显式配置了非默认 `cabinet-host.dataDir` 且绕过 `/api/cabinet.desk` 直接调用 `roster.relocateDeskDir` 的路径，仍缺少自定义数据根的保留目录保护；经路由发起的 validate/relocate 已闭合。

## 修好定义

- **数据根硬拒**：`validateDeskDir` 的目标 canonical 路径等于 `<cabinetHome>`、是 `<cabinetHome>` 的祖先（如 `dshHome`、仓库根），或落在保留子目录 `shared/`、`advisors/`、`audit/`、`skills/`（`shared/confidential` 自然包含）之内时一律拒绝：数据根与保留目录返回 `{ ok: false, errorCode: "forbidden_root" }`，`dshHome` 仍走既有 `root_home`；`<cabinetHome>/desk` 这一默认干净工作台与非 cabinet 目录继续放行。
- **路由一致**：`POST /api/cabinet.desk` 的 `validate` 与 `relocate` 共用同一判定并传入 `host.dataDir`；`relocate` 到机密区返回 `422`，`host.deskDir` 不变，机密目录不出现 `.cabinet-desk`。
- **读取闭环**：拒绝搬家后 `GET /api/cabinet.source?target=<机密文件名>` 返回 `404`，响应体不含机密内容（工作台没有被换成机密区）。
- **默认安装兜底**：调用方未传 `dataDir` 时按 `<dshHome>/cabinet` 判定，`<dshHome>/cabinet/shared/confidential` 仍被拒绝；原 `root_home`、`~/.ssh`、DSH sessions、插件目录等规则与警告语义不变。

## 验收证据

- 代码改动：
  - `packages/cabinet-core/src/roster/store.ts`：`ValidateDeskDirContext` 增加可选 `dataDir`；新增 `RESERVED_CABINET_SUBDIRS`，在 forbidden roots 之后拦截 `<cabinetHome>` 自身、其祖先与保留子目录；`dataDir` 缺省时回退 `<dshHome>/cabinet`。
  - `packages/dsh-smart-assistant/src/host/cabinet-routes.ts`：`handlePostDesk` 调用 `validateDeskDir` 时传入 `dataDir: host.dataDir`。
- 测试命令（本仓根目录）：

  ```sh
  node checks/test/run.mjs --lane spec tests/host/cabinet-routes.spec.ts tests/core/roster-and-rotation.spec.ts
  ```

- 断言内容：
  - `tests/core/roster-and-rotation.spec.ts` → `BUG-161: refuses <cabinetHome>, its ancestors and its reserved subdirectories ...`：`<cabinetHome>`、`<cabinetHome>/shared`、`shared/confidential`、`advisors`、`advisors/<seat>`、`audit`、`skills`、`dshHome`、仓库根全部拒绝（数据根与保留目录为 `forbidden_root`，`dshHome` 为 `root_home`）；`<cabinetHome>/desk` 与非 cabinet 目录仍通过；未传 `dataDir` 的旧调用方仍拒绝 `shared/confidential`。
  - `tests/host/cabinet-routes.spec.ts` → `BUG-161: desk validation refuses <cabinetHome> and its reserved subdirectories ...`：6 个敏感目标 `validate` 均 `ok:false`/`forbidden_root`；`relocate` 到 `shared/confidential` 返回 `422` 且 `host.deskDir` 不变、机密区无 `.cabinet-desk`；随后 `GET /api/cabinet.source?target=payroll.txt` 返回 `404` 且不含 `CEO_SALARY`；默认 `<cabinetHome>/desk` 仍 `ok:true`。
- 实跑结果：`2 passed (27 tests)`（`tests/host/cabinet-routes.spec.ts` 13 tests + `tests/core/roster-and-rotation.spec.ts` 14 tests）。
