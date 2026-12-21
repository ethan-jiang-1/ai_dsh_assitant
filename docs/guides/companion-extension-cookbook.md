# 伴生扩展与五阶定制 Cookbook

> 本指南面向继承本仓或基于 DSH 编写伴生插件的 **Coding Agent 与开发者**。先在 [`docs/reference/customization-atlas.generated.md`](../reference/customization-atlas.generated.md)（源码自动派生）查清工具、Schema、Patch 与 `SlotMap` 实况，再按变更半径选最低一阶动手；切忌在不理解 DSH 作用域机制前再造第二套插件系统。架构决策正本见 [显性单源图谱与壳核拆层 Note](../../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md) 与 [Sentinel ToolPolicy 与伴生扩展位 Note](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)。

## 五阶参与阶梯总览

| 阶位 | 你想做什么 | 改动面 | 是否需要改仓内 `.ts` | 最小验证命令 |
|---|---|---|---|---|
| **L0 对话态养成** | 教幕僚新规矩、经验技能或例程，不改仓库 | 运行态对话（`remember_preference` / `propose_skill` / `ingest_knowledge` / `/routine`） | 否 | 对话内确认提案卡 / `pnpm cabinet:inspect <cabinetHome>` |
| **L1 声明式蓝图包** | 新增/改编幕僚席位、技能、知识库、路由话术或客厅分发规则 | `packs/<id>/`（`pack.yaml`、`seat.yaml`、`SOUL.md`、`knowledge/`）与用户技能根 | 否 | `pnpm cabinet:validate` · `pnpm cabinet:preview-prompt <seat>` |
| **L2 Profile Overlay** | 为开发者/高级用户恢复原生生态 UI（Agent Teams / 插件管理 / 轨迹 / 终端），或覆盖本地环境项 | `--patch`（如 [`power-user.overlay.yml`](../../tools/dev/overlays/power-user.overlay.yml)）或 `<profile>/cordis.patch.yml` | 否 | `pnpm dsh --profile <p> --dump-config` · Gate 8 / Rung 4 组合校验 |
| **L3 外部 MCP 与伴生 Cordis 插件** | 接入外部系统工具/资源（Notion/Slack/SQL/自研服务）或扩展 Sentinel 策略、行业蓝图包与交付核验器 | Profile 配 `dsh-mcp-manager` + `<cabinetHome>/tool-policies.yaml`，或独立 npm Cordis 插件消费 `ctx.cabinetHost` 扩展位 | 否（独立包，零改本仓 `src/`） | 参照 [`reference-companion-bundle`](../../tests/fixtures/reference-companion-bundle/index.ts) 跑通 DSH Rung 1–4 组合与 `dispose()` 归零 |
| **L4 修改本仓核与适配层** | 新增核心安全规则、主机工具、Lite-IFC 污点规则或驱动级桌面 UI 槽位 | `packages/dsh-smart-assistant/src/{core,host,client}/` + `patches/` + 对应单测与门禁 | **是**（先按 Rule 6 立/锁 `_backlog/issues/` 卡） | `pnpm docs:atlas` → `pnpm check` → `pnpm probe:gates` → `pnpm e2e` → `pnpm install-parity` |

---

## 一、L1 · 声明式定制：一次看清行为面与 `[metadata-only / not injected]` 边界

完整目录操作见 [`docs/guides/customization.md`](customization.md)；此处只强调 Coding Agent 最易踩坑的四条：

1. **三档天花板不可越权**：`cabinet-general`（综合协调 + 调度 + 跨席派单）、`cabinet-external`（公网调研 + `web_*`，硬禁 `confidential` 与 `cabinet_calc`）、`cabinet-sealed`（离线机密核算 + `cabinet_calc`，硬禁外网与通用 Shell）。精细裁权用 `capabilities.tools.fsMode` / `disableNativeTools` 与 `capabilities.skills.mode: scoped` 向下裁剪。
2. **客厅多事项分流文案可配化**：若编队有专属业务分流规则，可在 `pack.yaml` 的 `organization.lobbyTriageGuidance` 声明（上限 2000 字），宿主与 `cabinet:preview-prompt` 会替换 `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE`；不填时逐字保持默认高管分流话术。
3. **认准 5 个 `[metadata-only / not injected]` 字段**：`pack.yaml` 的 `organization.groups` 与 `seat.yaml` 的 `routing.cannotHandle`、`routing.typicalOutputs`、`capabilities.modelProfile.modelHint`、`suggestedRhythm` **不会进入系统提示词**，仅作 Schema 校验与 `cabinet:inspect` / `cabinet:preview-prompt` 透视。要模型真正遵守的约束，必须写进 `advisors/<seat>/SOUL.md` 或 `capabilities`。
4. **28 字委派上限**：`routing.whenToConsult` 超过 `PEER_ROUTING_CUE_MAX_CHARS = 28` 个字符时会被截断后再注入主理人的 `Delegatable Peer Roster`（`cabinet:inspect` 会标出截断提示）。

---

## 二、L2 · 单包壳核 Patch 拆层与 `power-user.overlay.yml` 安全红线

[`packages/dsh-smart-assistant/package.json`](../../packages/dsh-smart-assistant/package.json) 通过 DSH 原生有序数组声明两层 Patch（[`vendor/dsh` `bundlePatchPaths`](../../vendor/dsh/packages/boot/app-boot/README.md#L52) 按序串联）：

1. **`patches/cabinet-core.patch.yml`（安全底座 + 能力档位 + 5 条红线）**：注册 `cabinet-host` / `cabinet-roster` 与三档 `preset-cabinet-*`，启用 `tool-fs` / `tool-skill` / `session-query-sqlite` / `locale` / `ui-chat`，并永久锁定 `disabled: true` 保护 **5 条安全/配置红线**：
   - `permission`（防 `/` 命令切换脱离三档隔离预设）；
   - `message-feedback`（防 `session-telemetry-otel` 外泄机密/离线会话前缀）；
   - `skill-office`（防向无 Shell 档位注入 Python/Shell 脚本文案，且上游自带复杂 `config`）。
   - `cua-runtime` / `ui-cua`（Computer Use 整机桌面控制不是幕僚台能力，见已否决路线）。
2. **`patches/executive-shell.patch.yml`（纯零配置高管 UI 降噪；全量行见文件）**：只藏开发入口、插件管理、设置技术页与 `/skill` 等界面；**绝不**禁用 `ui-sidebar`（Gate 3 硬守），也**绝不**混入安全红线。

开发者想恢复原生插件管理器、Agent Teams 开关、轨迹调试或终端等入口，直接叠加 [`tools/dev/overlays/power-user.overlay.yml`](../../tools/dev/overlays/power-user.overlay.yml)：

```sh
pnpm dsh --profile dev --patch "$PWD/tools/dev/overlays/power-user.overlay.yml" --port 0
```

> **覆盖两不碰铁律**：(a) **不碰红线**：Gate 8（`powerUserOverlaySafetyProblems`）机械阻断 `power-user.overlay.yml` 触及上述 5 条红线或 `ui-sidebar`；(b) **不乱写局部 `config:`**：DSH 对裸 `- id:` 的 `config` 做整块替换而非深合并，任何带 `config:` 的覆写必须抄齐上游同名行全部键。

---

## 三、L3 · 外部 MCP 与伴生 Cordis 插件怎么写才合拍

当需求超出声明式蓝图，但又不需要改本仓 `src/core` / `src/host` 时，写独立 **伴生 Cordis 插件**（或接外部 MCP server + `<cabinetHome>/tool-policies.yaml`）：

1. **接外部 MCP 工具与共享资源走 Sentinel `ToolPolicy` 四面围堵**：
   - **认证与连接复用 DSH 原生 `dsh-mcp-manager`**：凭据采用 `${credential:REF}` 引用，严禁在本仓或伴生包写死明文密钥；
   - **默认 fail-closed 围堵**：未授权的 `mcp__*` 工具会自动被 Sentinel `tools.restrict({ allow })` 从受限档隐藏、同步剔除 `mcp:<server>` / `mcp-resource-servers` 提示段，并在 `ctx.tools.guard` / `'tools/pre-execute'` 钩子硬拒越权调用与共享 MCP 资源工具（`list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`）；
   - **用户级策略收敛**：不写伴生插件也可直接在 `<cabinetHome>/tool-policies.yaml`（[`schema/tool-policies.schema.json`](../../packages/dsh-smart-assistant/schema/tool-policies.schema.json)）按规则声明 `allowedTiers`、`taint`（`producesUntrusted` / `readsConfidential` / `requiresCleanOrigin`）与 `risk`（`external-approval` 自动路由 DSH 原生 `ctx.approval`）。
2. **伴生 Cordis 插件消费 `CabinetHostService` 三类自吃狗粮扩展位**（完整运行样例见 [`tests/fixtures/reference-companion-bundle/`](../../tests/fixtures/reference-companion-bundle/index.ts)）：
   - **纯具名导出 + 类型导入**：入口仅具名导出 `name`、`inject: ['cabinetHost']`、`apply`（禁 `export default`），从 `dsh-smart-assistant` 经 `export type` 引入扩展类型并通过 `ctx.effect(...)` 返回全部卸载函数，确保 HMR 与卸载零残留：

```ts
import type { Context } from '@deepseek-ai/cordis'
import type {} from 'dsh-smart-assistant'

export const name = 'my-legal-companion'
export const inject = ['cabinetHost'] as const

export function apply(ctx: Context): void {
  const host = ctx.get('cabinetHost')
  if (host === undefined) return
  ctx.effect(() => {
    const offPolicy = host.registerToolPolicy('my-legal-companion', [{
      id: 'crm-read',
      match: 'mcp__crm__lookup',
      mcpServer: 'crm',
      allowedTiers: ['cabinet-general', 'cabinet-external'],
      taint: { producesUntrusted: true },
      risk: 'read',
    }])
    const offPack = host.registerPackSource({
      id: 'my-legal-companion:legal-brief',
      displayName: 'Legal Brief Pack',
      packDir: '/abs/path/inside/package/packs/legal-brief',
      packageName: 'my-legal-companion',
    })
    const offVerifier = host.registerDeliverableVerifier({
      id: 'legal:governing-law-check',
      priority: 50,
      match: v => v.targetFile.endsWith('.legal.md'),
      verify: v => ({ issues: v.markdown.includes('## Governing Law') ? [] : ['missing Governing Law section'] }),
    })
    return () => { offVerifier(); offPack(); offPolicy() }
  }, 'my-legal-companion.seams')
}
```

   - **Day-0 伴生蓝图首启**：因 `CabinetHostService` 构造期早于伴生插件 `apply()` 执行首启种子，如需在安装新 Profile 时直接种出伴生包内蓝图，只需在 Profile `cordis.patch.yml` 将 `cabinet-host.config.activePack` 设为 `<pkgName>[:<pack-id>]`（如 `@cabinet-test/reference-companion:legal-brief`），宿主会在构造期经 `SafeBoundaryFs` 安全解析包内 `packs/<pack-id>/`。
   - **按 Rung 1–4 验证**：参照 [`docs/testing.md`](../testing.md) 用真 `Loader` + `boot()` 测通导出、行为、`dispose()` 卸载与真实 `bundlePatchPaths` 组合。

---

## 四、L4 · 修改本仓源码的刷新闭环

1. 新增或调整受管工具 / 策略分类：只改单一真源 [`tool-catalog.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)（禁引入 `@deepseek-ai/*` 或参数属性，确保 Gate 1 与 bare Node 24 兼容）。
2. 修改 `pack.yaml` / `seat.yaml` 结构键：同步更新 `src/core/roster/{pack,store,capabilities}.ts` 与 `packages/dsh-smart-assistant/schema/*.json`（由 `schema-sync.spec.ts` 锁步）。
3. 改完后跑满刷新与验收链：

```sh
pnpm docs:atlas       # 重新派生 docs/reference/customization-atlas.generated.md
pnpm check:quick      # 便宜门禁预检（build/typecheck/lint/dup/verify:fast/车道语法）
pnpm check            # build + typecheck + lint + dup + 车道语法 + vitest (含 Rung 1–5) + verify (17 项门禁)
pnpm probe:gates      # 确认全量门禁负控探针仍能抓红
pnpm e2e              # 12 条真浏览器冻结旅程
pnpm install-parity   # real tarball 打包 + 干净 Web profile 安装与 --dump-config 验证
```
