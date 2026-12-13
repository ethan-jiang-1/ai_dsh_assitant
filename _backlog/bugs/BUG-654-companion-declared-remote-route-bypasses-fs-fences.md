---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-654：`pathSemantics: 'remote-route'` 由被约束的伴生插件自行声明即可关闭 5c/5d 全部本地路径围栏，写能力 MCP 可越界写宿主任意不存在的路径

> 严重级别：P1（容器化围栏被「被监管方自定义豁免」绕过：违反 Sentinel 规则的 tighten-only 不变式；只读席位与外部席位的写围栏同样失效）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A（收紧合法性）**：`pathSemantics: 'remote-route'` 只允许**用户 `tool-policies.yaml`** 声明（`sourceKind === 'user'`），伴生源一律按 `local-fs` 钳制；并把它纳入 `clampToPhysicalCeiling` 的 tighten-only 逻辑（伴生声明 remote-route 时反而强制 `local-fs`）。（代价：真正需要虚拟路由的伴生插件无法再自证豁免，需主人在 `tool-policies.yaml` 显式放行 —— 与「伴生默认被围栏」的既有口径一致。）
- **方案 B（收紧豁免范围）**：保留伴生声明但把豁免收窄到「纯读取且路径不落在任何已知受保护根/敏感前缀」：对**写能力**工具（`isMcpMutatingToolName || hasMcpWriteArg || risk !== 'read'`）一律不豁免，对读也要求路径不含 `..`、不以 `/etc`、`/Library`、`/Users`、`~` 等宿主前缀开头。（代价：仍需维护宿主前缀启发式清单，且 `/tmp` 类写入依旧被放行；比方案 A 弱。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
