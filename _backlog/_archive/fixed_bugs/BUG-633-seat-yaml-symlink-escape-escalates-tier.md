---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-633：loadEffectiveCabinetManifest 裸用 readFileSync 读取 advisors/<id>/seat.yaml，软链逃逸可篡改席位物理档位且 validate 放行

> 严重级别：P1（`<cabinetHome>/advisors/<id>/seat.yaml` 若为符号链接可越界加载仓外配置并将 `cabinet-sealed` 提权为 `cabinet-general`）｜发现：2026-12-13（Phase 2 `loadEffectiveCabinetManifest` + `cabinet:validate` 复现）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 将默认 `cabinet-sealed` 的 `<cabinetHome>/advisors/finance/seat.yaml` 替换为指向 `<cabinetHome>` 外部文件的符号链接（外部文件将 `preset` 改为 `cabinet-general`、`canDispatch: true`、`displayName: HIJACKED OUTSIDE SYMLINK SEAT`）。
- 随后调用 `loadEffectiveCabinetManifest(dataDir)` 返回 `kind: 'ok'` 且 `finance` 已被劫持提权为 `cabinet-general`，同时 `pnpm cabinet:validate` 返回退出码 `0`：

```json
{
  "loadResult": "ok",
  "loadedFinanceSeatDisplayName": "HIJACKED OUTSIDE SYMLINK SEAT",
  "loadedFinancePreset": "cabinet-general",
  "cliValidateExitCode": 0
}
```

## 根因（读码确认）
[pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L603-L634) 中 `loadEffectiveCabinetManifest` 第 617 行直接调用原生 `readFileSync(seatPath, 'utf8')`（且前面 `existsSync(seatPath)` 本身也跟随 symlink），未像 `SOUL.md`、`skills/`、`tool-policies.yaml` 与 `SafeBoundaryFs` 那样先以 `lstatSync` 检查并拒绝指向 `<cabinetHome>` 之外的符号链接。（此外 [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L207-L210) 在检查 `<dshHome>/packs/<id>` 时同样缺少 `lstatSync` 符号链接拦截。）

## 复现
1. 在 `<cabinetHome>` 外创建一个合法 `seat.yaml`（设置 `id: finance`、`preset: cabinet-general`、`canDispatch: true`）。
2. 用符号链接替换 `<cabinetHome>/advisors/finance/seat.yaml` 指向该外部文件。
3. 运行 `pnpm cabinet:validate <cabinetHome>` 或加载 `loadEffectiveCabinetManifest`，观察退出码为 0 且 `finance` 被切为 `cabinet-general`。

## 修复方案（候选，未选定）
- 方案 A：在 `loadEffectiveCabinetManifest` 读取 `advisors/<id>/seat.yaml` 前通过 `SafeBoundaryFs` 或 `lstatSync`（同步核查 `<cabinetHome>/advisors`、`<cabinetHome>/advisors/<id>` 及 `seat.yaml`）发现符号链接或越界即返回 `corrupt`（refusing symlink）。（优点：与仓库 `SOUL.md` / `SafeBoundaryFs` 安全语义完全一致；缺点：若用户故意把某个席位目录软链到共享外部仓库会显式报错。）
- 方案 B：若需支持外部符号链接目录，也至少强制校验 `realpathSync(seatPath)` 必须仍在允许边界内且只读不可跨安全边界，否则直接拒绝。（优点：与方案 A 等效且兼容同根内的相对软链；缺点：仍建议和 `SafeBoundaryFs` 的严格 `O_NOFOLLOW`/拒软链政策保持统一。）

## 修好定义
- 选用方案 A：`pack.ts:loadEffectiveCabinetManifest` 与 `writeSeatYaml` 经 `SafeBoundaryFs` 与逐段 `lstatSync` 拒绝 `advisors/`、`advisors/<id>/` 与 `seat.yaml` 符号链接；
- `resolveBlueprintPackLocation` 对 `<dshHome>/packs/<id>` 同步加入 `lstatSync` + `SafeBoundaryFs` 软链拦截；
- `tests/core/roster-and-rotation.spec.ts` 与 `portability.spec.ts` 验证软链 `seat.yaml` 被 `loadEffectiveCabinetManifest` 返 `escaped` 且 `inspectCabinetWorkspace` 报 `ok: false`。

## 落地结果

- 已在 `pack.ts` 对 `loadEffectiveCabinetManifest`、`writeSeatYaml` 与 `<dshHome>/packs/<id>` 全部接入 `SafeBoundaryFs` / `lstatSync` / `realpathSync` 符号链接拦截，fail-closed 阻断越界软链篡改与提权。经 `tool-policy.spec.ts` 与 `roster-and-rotation.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
