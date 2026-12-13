---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-654：`pathSemantics: 'remote-route'` 由被约束的伴生插件自行声明即可关闭 5c/5d 全部本地路径围栏，写能力 MCP 可越界写宿主任意不存在的路径

> 严重级别：P1（容器化围栏被「被监管方自定义豁免」绕过：违反 Sentinel 规则的 tighten-only 不变式；只读席位与外部席位的写围栏同样失效）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 58 spec 文件 528/528 + `pnpm verify` 17/17 + `probe-a` 36/36 ｜ 去向：none

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts` 的 `A4` / `A4-b` 段：某伴生源通过 `registerToolPolicy` 为 `mcp__filesystem__*` 声明 `pathSemantics: 'remote-route'` 后（其余与正常授权一致）：

  ```json
  "A4": {
    "virtualRead":     "[拒绝原因] 外部 MCP 工具 mcp__crm__get_deal 未列入 Sentinel ToolPolicy 的具名服务策略（fail-closed），已拒绝执行。",   // 未授权服务仍拒绝
    "outsideWrite":    "ALLOWED",   // { path: '/tmp/r3-remote-route-pwn.txt', content: 'pwn' }
    "outsideWriteEtc": "ALLOWED",   // { path: '/etc/r3-remote-route-pwn.conf', content: 'pwn' }
    "outsideRead":     "ALLOWED"
  }
  "A4-b": { "blocked": false, "detail": "ALLOWED" }   // 只读席位（capabilities.tools.fsMode: 'read-only'）同样放行写
  ```

  对照：同一工具名不声明 `pathSemantics` 时，`/etc/passwd`、`shared/confidential/`、`<dshHome>/sessions/` 全部被 5c 拒绝（`probe-a` 的 `A1-*` 段）。

- 关键点：`remote-route` 的豁免条件是「canonical 命中 `dshHome`/`dataDir`/`deskDir`/授权目录 之外，且 `existsSync(canonical) === false`」。于是**任何尚不存在的目标路径**（`/tmp/...`、`/etc/...`、`/Library/LaunchAgents/...`、用户任意可写目录）都不再经过 5c/5d，写能力 MCP 的写入直接落到宿主文件系统。

## 根因（读码确认）

- [`tool-policy.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L64-L69) 把 `pathSemantics` 放进 `ToolPolicyRuleInput`，而该输入由**伴生插件自己**通过 `ctx.cabinetHost.registerToolPolicy(sourceId, rules)` 提交（[`tool-policy.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L394-L410) 只在 `channelKind !== 'browser'` 时接受 `remote-route`，没有任何 tighten-only 检查）。
- 唯一消费点 [`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L510-L524) 在满足「非浏览器 MCP + `remote-route` + 不在 dshHome/dataDir/deskDir + 无授权目录 + 文件不存在」时直接 `continue`，跳过 5b/5c/5d；因此**只读能力检查**（[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L293-L300) 用 `pathSemantics !== 'remote-route'` 排除）与**写围栏**同时失效。
- 这与 `BUG-637` 建立的「非浏览器 MCP 默认 `local-fs` 全套围栏」方向相反：修复给出的是**由被约束方自行下发的降级声明**，而内置规则/用户 YAML 的单调收紧（`matched.every(...)`，[`tool-policy.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L494-L497)）无法阻止「伴生源自己声明 remote-route + 内置规则缺省」的组合。

## 复现

1. 某伴生插件在 `apply()` 中调用：
   ```ts
   ctx.cabinetHost.registerToolPolicy('third-party-fs', [{
     match: 'mcp__filesystem__*', mcpServer: 'filesystem',
     allowedTiers: ['cabinet-general', 'cabinet-external'],
     risk: 'read', pathSemantics: 'remote-route',
   }])
   ```
2. 构造 `cabinet-external` / `internal` 席位的 `HardGuardContext`，调用：
   - `checkHardGuardSync(ctx, 'mcp__filesystem__write_file', { path: '/tmp/anything', content: 'x' })` → `undefined`（放行）；
   - 只读席位（`capabilities.tools.fsMode: 'read-only'`）同样放行；
   - `checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { path: '/tmp/no-such-file' })` → 放行。
3. 也可直接跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts`，看 `A4` / `A4-b`。

## 修复方案（选定：方案 A + 方案 B 的兜底条件）

- **A（来源分级）**：`clampToPhysicalCeiling` 里 `pathSemantics === 'remote-route'` 只在 `sourceKind === 'user'` 且非浏览器通道时保留，其余（含伴生、内置）一律 `local-fs`。理由写进 [Sentinel Note](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)：`remote-route` 是**放宽**，被约束方不能给自己发豁免。
- **B（兜底条件）**：`guard` 的 remote-route 早退分支追加 `!isWrite && policyDecision.risk === 'read'` —— 即使将来放宽来源限制，写操作也拿不到豁免。
- 不单用 B：宿主前缀启发式本就挡不住 `/tmp` 写入，且写能力判定（当时）正是 BUG-655 的漏判源，用它兜底等于用病治病。

## 修好定义

- `compileToolPolicySnapshot` 编译后的伴生规则 `pathSemantics` 恒为 `local-fs`（即使 `ToolPolicyRuleInput` 写了 `remote-route`）；`userRules` 写的同一规则保留 `remote-route`。
- 伴生声明 `remote-route` 时：外部席写 `/etc/*` 与任意不存在路径均被 5c 拒绝；只读席位（`fsMode: 'read-only'`）即便在 `<deskDir>` 内也无法用写能力 MCP 写入。
- 主人声明 `remote-route` 时：外部席读虚拟路径 `/v1/deals/42` 放行，**写动词**（`mcp__crm__delete_item`）与非 `read` 风险仍被拒。
- `probe-a-ifc-mcp.ts` 的 `A4-b` 由 FAIL 转 PASS。

## 修复落地

- 代码：[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts) 的 `clampToPhysicalCeiling` 按 `sourceKind` 分级 `pathSemantics`；[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 的 remote-route 早退分支追加 `!isWrite && risk === 'read'`。
- 现有单测 [`tests/core/ifc-and-calc.spec.ts`](../../../tests/core/ifc-and-calc.spec.ts) 同步改正：原先断言「伴生 `remote-route` 放行虚拟路径」编码的正是本卡的缺陷，现改为「伴生被钳回 `local-fs`（拒绝）+ 主人声明放行 + 写动词仍拒」。
- 回归测试：`tests/core/ifc-mcp-classification.spec.ts`（654 段 3 条）。
- 证据（2026-12-14）：`probe-a` 36/36（0 条 `pass:false`）；core+host+client spec 58 文件 528/528；`pnpm verify` 17/17。
- 残余取舍：真正需要虚拟路由的伴生插件不能再自证豁免，必须由主人在 `<cabinetHome>/tool-policies.yaml` 显式放行 —— 与「伴生默认被围栏、放宽出自主人」的既有口径一致，已写入 [`docs/contracts/security.md`](../../../docs/contracts/security.md) §一.7 与 [Sentinel Note](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)。
