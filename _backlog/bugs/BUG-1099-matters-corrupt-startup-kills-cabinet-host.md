---
status: 排查中
severity: P1
opened: 2026-12-27
source: e2e
classes: [M4, M11]
---

# BUG-1099：matters.json 损坏后重启：cabinet-host 构造抛错拒绝激活，整插件失活且 API 404

> 严重级别：P1｜发现：2026-12-27（e2e）｜状态：排查中

## 抓法
- 2026-12-27，在 `runtime/e2e/runs/cdp-journeys-*` 隔离 home 上，用 `startProbeService` 真启 DSH 服务，
  先 `cabinet/shared/matters.json` 写为 `{"broken": [1,2,`（此前已停在 host 之后），再重启并
  `launchCdpBrowser` 打开交接 URL。读服务 stderr、`/api/cabinet.state` 响应与页面文本。
- 合同对照：`docs/contracts/product.md` P1「左栏手头的事」+ `_backlog/_archive/fixed_bugs/BUG-1088`
  的既定修复（state 200 + `mattersError: true` + 看板错误态）；`docs/testing.md`「验证真实世界」。
- 上一轮补的 `matters-state-projection-invariants.spec.ts` 只在 host **已启动后**写坏文件，没覆盖重启路径。

## 最早可拦截层
- 层：host **启动/组装** 层。`createRealCabinetHarness` / in-process `boot()` 在 `boot` 前写坏
  `shared/matters.json`，断言 cabinet-host 仍 ACTIVE 且 `/api/cabinet.state` 返回 200 带
  `mattersError: true`（或至少给出可见的启动错误而不是 404）。现有 spec 只测运行中损坏，看不到
  `reloadMattersAndBindings` 的构造期 throw。

## 现象与现场证据
- 服务 stderr：
  `cabinet-host (dsh-smart-assistant): Error: refusing to collapse the file is corrupt: matters.json: invalid JSON: Unexpected end of JSON input into an absent value`
  `cabinet-roster (dsh-smart-assistant/roster): pending (waiting for services: cabinetHost, cabinetBrain)`
  `dsh: warning: 2 entries did not activate`。
- 浏览器 `/api/cabinet.state` → **404 `not found`**（host 未激活，路由不存在）；
  `failedRequests: http 404 .../api/cabinet.state`。页面只剩
  「看板数据加载失败，当前可能不是最新。/ 重试加载」的通用 board notice（`dsha-board-error`），
  无「事项账本读取失败」的专用 `dsha-board-matters-error`，记忆/例行/幕僚等 cabinet 状态全空。
- 修复前（`8713db9` 之前）此路径是 `loaded.kind === 'ok' ? loaded.value : []`：host 能激活，
  state 200，上一轮 BUG-1088 的 `mattersError` 才能被看到。现在重启路径把它关了门。
- 复现：损坏 `cabinet/shared/matters.json` → 重启 host → 日志见上 → 打开 UI 看 404 与通用报错。

## 根因（读码确认）
- `packages/dsh-smart-assistant/src/host/service.ts:626` 的 `reloadMattersAndBindings()` 用了
  `readValueOrAbsent(loaded, [])`（`src/core/safety/result.ts:112`：`corrupt` / `unreadable` /
  `escaped` 一律 `throw`）；该函数由构造函数 `service.ts:360` 直接调用，无 try/catch。
- `8713db9`（S2 fail-open 清零）把这行从 `loaded.kind === 'ok' ? loaded.value : []` 换成
  `readValueOrAbsent`，于是构造抛错 → Cordis 插件激活失败 → 路由 404。运行中损坏（写路由
  re-read 并 409）仍可，损坏后**重启**不可；`mattersError` 的 UI 修复（8763505）也永远走不到。

## 复现
1. 在隔离 home（`pnpm e2e:ui` 的 `runtime/e2e/home` 或 `pnpm cdp:journeys --keep-tmp` 的 run home）
   停掉 host，把 `cabinet/shared/matters.json` 写成非法 JSON（如 `{"broken": [1,2,`）。
2. 重新起服务（`pnpm e2e:ui` 或 `startProbeService`）。
3. 看服务日志：`dsh: warning: 2 entries did not activate` + 上面那条 `refusing to collapse`。
4. 打开 UI：`/api/cabinet.state` 404；页面只有通用「看板数据加载失败」通知；所有 cabinet 面不可用。

## 修复方案（候选，未选定）
- 方案 A（推荐，保 UX）：启动读取改用能保留失败状态的路径（如 `readValueOrUndefined` + 记录
  `mattersCorrupt`），让 host 仍激活；state 的 `loadMatters` 继续给出 `mattersError: true`，
  上一轮加的看板错误态自然出现。代价：需确认所有读 `mattersCache` 的内部路径在 corrupt 时仍安全。
- 方案 B：坚持「拒绝启动」的话，必须把错误做成插件级可见状态（而不是 404 + 通用 board 报错），
  并在 boot 前 preflight 提示可修复位置。代价：改起来大，且上一轮 BUG-1088 的 `mattersError`
  投影变成不可达死代码，需明确裁决。

## 修好定义
- 值域：`matters.json` absent → 空列表正常；`corrupt` / `unreadable` / `escaped` 重启后
  host 仍激活、state 200 + `mattersError: true`（或一个明确的可见错误），不得 404 / 悄无声。
- 表示：同一份损坏文件无论 boot 前损坏还是运行中损坏，都有同一可见错误态。
- 时序：损坏 → 重启 → 修复文件 → retry/再次刷新可恢复（不需要重启）。
- 相反证据：`matters-state-projection-invariants.spec.ts` 的运行中损坏断言保持绿；
  `8713db9` 的「不静默折叠」契约不靠插件失活来实现。
- 升维：构造期 throw 是所有 fail-closed 站点的同类风险；让 `readValueOrAbsent` 在**启动路径**
  有显式 catch/降级，比在单一调用点加 try 更合适。
