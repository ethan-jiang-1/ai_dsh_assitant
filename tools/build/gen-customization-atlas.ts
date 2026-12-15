#!/usr/bin/env node
/**
 * Generate (or `--check` freshness of) `docs/reference/customization-atlas.generated.md`
 * directly from live source of truth:
 *   1. `src/core/ifc/tool-catalog.ts` (tool × 3-tier × Lite-IFC matrix & Gate 4 forbidden slugs)
 *   2. `src/core/brain/snapshot-defaults.ts` & `schema/*.schema.json` (model-visible vs metadata-only)
 *   3. `package.json` `dsh.bundle.patch`, `patches/*.patch.yml`, `headless.patch.yml`,
 *      `tools/dev/overlays/power-user.overlay.yml` & `docs/contracts/product.md`
 *   4. `src/client/` AST `SlotMap` targets & `--dsw-*` theme tokens
 *
 * Pure Node 24 ESM + erasable TS (imported directly by `checks/verify/run.ts` under bare Node).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  CORE_SECURITY_REDLINE_OVERRIDE_IDS,
  extractClientSlotTargets,
  extractReferencedDswTokens,
} from '../../checks/gates/composition.ts'
import { parseCordisYaml, walk } from '../../checks/gates/shared.ts'
import {
  DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE,
  PEER_ROUTING_CUE_MAX_CHARS,
} from '../../packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts'
import {
  HOST_OWN_TOOLS,
  RESTRICTABLE_NATIVE_TOOLS_BY_TIER,
  TIER_FORBIDDEN_PLUGIN_SLUGS,
  TOOL_CATALOG,
} from '../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts'
import { BUILTIN_TOOL_POLICY_RULES } from '../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts'

export const ATLAS_REL_PATH = 'docs/reference/customization-atlas.generated.md'

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

function tierCoverageCell(entryTiers: readonly string[] | 'all' | 'none'): string {
  if (entryTiers === 'all') return '`general` / `external` / `sealed`'
  if (entryTiers === 'none') return '*(disabled / guarded)*'
  return entryTiers.map(t => `\`${t.replace('cabinet-', '')}\``).join(' / ')
}

interface SchemaFieldRow {
  readonly file: string
  readonly field: string
  readonly kind: string
  readonly description: string
}

function collectMetadataOnlyFromSchema(
  node: unknown,
  schemaFile: string,
  prefix: string,
  out: SchemaFieldRow[],
): void {
  if (!isRecord(node)) return
  if (typeof node.description === 'string' && node.description.includes('[metadata-only / not injected]')) {
    out.push({
      file: schemaFile,
      field: prefix,
      kind: 'metadata-only',
      description: node.description.replace(/^\[metadata-only \/ not injected\]\s*/u, ''),
    })
  }
  if (isRecord(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) {
      collectMetadataOnlyFromSchema(child, schemaFile, prefix === '' ? key : `${prefix}.${key}`, out)
    }
  }
  if (isRecord(node.items)) {
    collectMetadataOnlyFromSchema(node.items, schemaFile, `${prefix}[]`, out)
  }
}

interface OverrideLedgerEntry {
  readonly action: string
  readonly reason: string
}

function parseProductOverrideLedger(productDoc: string): Map<string, OverrideLedgerEntry> {
  const map = new Map<string, OverrideLedgerEntry>()
  for (const line of productDoc.split('\n')) {
    const match = /^\|\s*`([a-z0-9-]+)`\s*\|\s*([^|]+)\|\s*(.+?)\s*\|\s*$/.exec(line)
    if (match?.[1] === undefined) continue
    map.set(match[1], {
      action: (match[2] ?? '').trim(),
      reason: (match[3] ?? '').trim(),
    })
  }
  return map
}

function extractBareOverrides(yamlText: string): Array<{ readonly id: string; readonly disabled?: unknown; readonly hasConfig: boolean }> {
  const parsed = parseCordisYaml(yamlText)
  if (!Array.isArray(parsed)) return []
  const out: Array<{ readonly id: string; readonly disabled?: unknown; readonly hasConfig: boolean }> = []
  for (const row of parsed) {
    if (isRecord(row) && typeof row.id === 'string' && !('insert' in row)) {
      out.push({
        id: row.id,
        disabled: row.disabled,
        hasConfig: 'config' in row,
      })
    }
  }
  return out
}

function extractInsertedIds(yamlText: string): string[] {
  const parsed = parseCordisYaml(yamlText)
  if (!Array.isArray(parsed)) return []
  const ids: string[] = []
  for (const row of parsed) {
    if (isRecord(row) && Array.isArray(row.insert)) {
      for (const item of row.insert) {
        if (isRecord(item) && typeof item.id === 'string') ids.push(item.id)
      }
    }
  }
  return ids
}

function extractOverriddenDswTokens(themeTsText: string): Set<string> {
  const out = new Set<string>()
  for (const m of themeTsText.matchAll(/['"](--dsw-[a-z0-9-]+)['"]\s*:/g)) {
    if (m[1]) out.add(m[1])
  }
  return out
}

/**
 * Render the complete deterministic Customization Atlas Markdown directly from live repository sources.
 */
export function renderCustomizationAtlas(repoRootInput: string): string {
  const repoRoot = resolve(repoRootInput)
  const pkgDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
  const pkgManifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    readonly dsh?: { readonly bundle?: { readonly patch?: string | readonly string[] } }
  }
  const rawPatchDecl = pkgManifest.dsh?.bundle?.patch
  const bundlePatchRels = (typeof rawPatchDecl === 'string' ? [rawPatchDecl] : (Array.isArray(rawPatchDecl) ? rawPatchDecl : []))
    .map(p => String(p).replace(/^\.\//, ''))

  const corePatchRel = 'patches/cabinet-core.patch.yml'
  const shellPatchRel = 'patches/executive-shell.patch.yml'
  const corePatchText = readFileSync(join(pkgDir, corePatchRel), 'utf8')
  const shellPatchText = readFileSync(join(pkgDir, shellPatchRel), 'utf8')
  const headlessText = readFileSync(join(pkgDir, 'headless.patch.yml'), 'utf8')
  const powerUserText = readFileSync(join(repoRoot, 'tools', 'dev', 'overlays', 'power-user.overlay.yml'), 'utf8')
  const productDoc = readFileSync(join(repoRoot, 'docs', 'contracts', 'product.md'), 'utf8')
  const ledger = parseProductOverrideLedger(productDoc)

  const lines: string[] = [
    '<!-- AUTO-GENERATED by `pnpm docs:atlas` (`tools/build/gen-customization-atlas.ts`). DO NOT EDIT MANUALLY. -->',
    '# 定制全景图谱（Customization Atlas）',
    '',
    '> 本图谱直接从源码、Schema、Bundle Patch 与客户端 AST 自动派生（由 Gate 8 校验新鲜度；源码变更后运行 `pnpm docs:atlas` 同步）。分阶实操路线见 [伴生扩展与五阶定制 Cookbook](../guides/companion-extension-cookbook.md)，蓝图操作细则见 [幕僚定制与蓝图包指南](../guides/customization.md)。',
    '',
    '## 一、工具 × 三档天花板 × Lite-IFC 策略矩阵',
    '',
    `真源：[\`tool-catalog.ts\`](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)（\`TOOL_CATALOG\` 共 ${String(TOOL_CATALOG.length)} 项，含 ${String(HOST_OWN_TOOLS.size)} 个宿主自带工具；由 \`capabilities.ts\` / \`guard.ts\` / \`budget.ts\` / \`write-approver.ts\` / \`ifc-hooks.ts\` / Gate 4 共同消费）。`,
    '',
    '| 工具 | 层级 | 适用档位 | `disableNativeTools` 可禁 | 策略标签 | 可用条件与守卫摘要 |',
    '|---|---|---|---:|---|---|',
  ]

  const layerOrder = new Map<string, number>([
    ['host-own', 0],
    ['native-common', 1],
    ['native-tier', 2],
    ['mcp-shared', 3],
    ['forbidden-runtime', 4],
    ['unsafe-mcp', 5],
  ])
  const sortedTools = [...TOOL_CATALOG].sort((a, b) => {
    const la = layerOrder.get(a.layer) ?? 9
    const lb = layerOrder.get(b.layer) ?? 9
    return la !== lb ? la - lb : a.name.localeCompare(b.name)
  })
  for (const tool of sortedTools) {
    const tagsText = tool.tags.length > 0 ? tool.tags.map(t => `\`${t}\``).join(', ') : '—'
    lines.push(
      `| \`${tool.name}\` | \`${tool.layer}\` | ${tierCoverageCell(tool.tiers)} | ${tool.restrictable ? 'yes' : 'no'} | ${tagsText} | ${escapeCell(`${tool.availabilityRule}. ${tool.guardSummary}`)} |`,
    )
  }

  lines.push(
    '',
    '### 三档物理天花板与 Gate 4 禁用包',
    '',
    '| 档位 | `RESTRICTABLE_NATIVE_TOOLS_BY_TIER` 数量 | Gate 4 禁止原生插件（`@deepseek-ai/<slug>`） |',
    '|---|---:|---|',
    `| \`cabinet-general\` | ${String(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-general'].size)} | 无（仅禁通用 \`tool-subagent.agentPreset\`） |`,
    `| \`cabinet-external\` | ${String(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-external'].size)} | ${[...TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external']].map(s => `\`${s}\``).join(', ')} |`,
    `| \`cabinet-sealed\` | ${String(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-sealed'].size)} | ${[...TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-sealed']].map(s => `\`${s}\``).join(', ')} |`,
    '',
    '## 二、模型可见 Prompt 组装面与 Schema `[metadata-only / not injected]` 口径',
    '',
    '- **冻结头常量**（真源：[`snapshot-defaults.ts`](../../packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts)）：',
    `  - \`PEER_ROUTING_CUE_MAX_CHARS = ${String(PEER_ROUTING_CUE_MAX_CHARS)}\`（\`seat.yaml\` 的 \`routing.whenToConsult\` 在注入主理人 \`Delegatable Peer Roster\` 时按字符数硬截断上限）；`,
    `  - \`DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE\`（长度 ${String(DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE.length)} 字符；未配置 \`pack.yaml\` 的 \`organization.lobbyTriageGuidance\` 时逐字注入）。`,
    '',
    '| Schema 文件 | 字段路径 | 消费方式 | 说明 |',
    '|---|---|---|---|',
  )

  const schemaRows: SchemaFieldRow[] = [
    {
      file: 'pack.schema.json',
      field: 'organization.lobbyTriageGuidance',
      kind: 'model-visible (opt-in override)',
      description: 'Overrides DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE for primary/canDispatch Lobby snapshots (<= 2000 chars).',
    },
    {
      file: 'seat.schema.json',
      field: 'routing.whenToConsult',
      kind: `model-visible (clamp ${String(PEER_ROUTING_CUE_MAX_CHARS)} chars)`,
      description: 'Compiled into primary seat Delegatable Peer Roster; remaining text excluded past PEER_ROUTING_CUE_MAX_CHARS.',
    },
  ]
  for (const schemaName of ['pack.schema.json', 'seat.schema.json', 'knowledge-index.schema.json']) {
    const schemaJson: unknown = JSON.parse(readFileSync(join(pkgDir, 'schema', schemaName), 'utf8'))
    collectMetadataOnlyFromSchema(schemaJson, schemaName, '', schemaRows)
  }
  for (const row of schemaRows) {
    lines.push(`| \`${row.file}\` | \`${row.field}\` | \`${row.kind}\` | ${escapeCell(row.description)} |`)
  }

  const insertedIds = extractInsertedIds(corePatchText)
  const coreOverrides = extractBareOverrides(corePatchText)
  const shellOverrides = extractBareOverrides(shellPatchText)
  const powerUserIds = new Set(extractBareOverrides(powerUserText).map(r => r.id))
  const headlessDisabledIds = extractBareOverrides(headlessText).filter(r => r.disabled === true).map(r => r.id)
  const redlineSet = new Set(CORE_SECURITY_REDLINE_OVERRIDE_IDS)

  lines.push(
    '',
    '## 三、单包壳核 Patch 拆层与 Vendor Override 归属表',
    '',
    `- \`package.json\` \`dsh.bundle.patch\` 有序序列：${bundlePatchRels.map(r => `\`${r}\``).join(' → ')}`,
    `- \`${corePatchRel}\` 插入节点（\`- insert:\`）：${insertedIds.map(id => `\`${id}\``).join(', ')}`,
    `- \`headless.patch.yml\` 禁用节点（${String(headlessDisabledIds.length)}）：${headlessDisabledIds.map(id => `\`${id}\``).join(', ')}`,
    `- ${String(CORE_SECURITY_REDLINE_OVERRIDE_IDS.length)} 条安全/配置红线（禁止进入 \`executive-shell.patch.yml\` 或 \`tools/dev/overlays/power-user.overlay.yml\`）：`
      + `${CORE_SECURITY_REDLINE_OVERRIDE_IDS.map(id => `\`${id}\``).join(', ')}（外加 Gate 3 保护的 \`ui-sidebar\`）。`,
    '',
    '| Vendor 行 ID | 归属 Patch 层 | `power-user.overlay.yml` | 覆写动作 | 理由（同步自 `docs/contracts/product.md`） |',
    '|---|---|---|---|---|',
  )

  const combinedOverrides: Array<{
    readonly id: string
    readonly layer: string
    readonly disabled?: unknown
  }> = [
    ...coreOverrides.map(r => ({
      id: r.id,
      layer: redlineSet.has(r.id) ? '`cabinet-core` **[REDLINE]**' : '`cabinet-core`',
      disabled: r.disabled,
    })),
    ...shellOverrides.map(r => ({
      id: r.id,
      layer: '`executive-shell`',
      disabled: r.disabled,
    })),
  ]

  for (const ov of combinedOverrides) {
    const entry = ledger.get(ov.id)
    const powerFlag = redlineSet.has(ov.id)
      ? '*(blocked)*'
      : (powerUserIds.has(ov.id) ? '`disabled: false`' : '*(unchanged)*')
    const action = entry?.action ?? (ov.disabled === true ? '`disabled: true`' : (ov.disabled === false ? '`disabled: false`' : '`config`'))
    const reason = entry?.reason ?? '—'
    lines.push(`| \`${ov.id}\` | ${ov.layer} | ${powerFlag} | ${escapeCell(action)} | ${escapeCell(reason)} |`)
  }

  // Section 4: Client SlotMap targets & --dsw-* theme tokens via shared Gate 8 AST helpers.
  const clientDir = join(pkgDir, 'src', 'client')
  const clientTsPaths = walk(clientDir, ['.ts', '.tsx'])
  const clientStylePaths = walk(clientDir, ['.ts', '.tsx', '.css'])
  const slotMap = new Map<string, Set<string>>()
  for (const absPath of clientTsPaths) {
    const rel = relative(repoRoot, absPath).split('\\').join('/')
    const text = readFileSync(absPath, 'utf8')
    for (const target of extractClientSlotTargets(absPath, text)) {
      let locations = slotMap.get(target.key)
      if (locations === undefined) {
        locations = new Set<string>()
        slotMap.set(target.key, locations)
      }
      locations.add(`${rel}:${String(target.line)}`)
    }
  }

  const themeTsPath = join(clientDir, 'contract', 'theme.ts')
  const overriddenTokens = extractOverriddenDswTokens(readFileSync(themeTsPath, 'utf8'))
  const referencedTokens = extractReferencedDswTokens(
    clientStylePaths.map(absPath => ({
      path: relative(repoRoot, absPath).split('\\').join('/'),
      text: readFileSync(absPath, 'utf8'),
    })),
  )

  lines.push(
    '',
    '## 四、客户端扩展面（AST 扫描 `SlotMap` 槽位与 `--dsw-*` 变量）',
    '',
    '### 4.1 注册与注入的原生 DSH `SlotMap` 槽位',
    '',
    '| `SlotMap` 目标键 | 客户端源码位置 |',
    '|---|---|',
  )
  for (const key of [...slotMap.keys()].sort()) {
    const locs = [...(slotMap.get(key) ?? [])].sort().map(l => `\`${l}\``).join(', ')
    lines.push(`| \`${key}\` | ${locs} |`)
  }

  lines.push(
    '',
    '### 4.2 引用的 `--dsw-*` 主题 Token（Gate 8d 校验与 `vendor/dsh` 对齐）',
    '',
    '| `--dsw-*` Token | `theme.ts` 全局覆写 | 引用文件 |',
    '|---|---|---|',
  )
  for (const token of [...referencedTokens.keys()].sort()) {
    const files = (referencedTokens.get(token) ?? []).map(f => `\`${f}\``).join(', ')
    const isOverridden = overriddenTokens.has(token) ? 'yes (`overrideTokens`)' : 'read-only'
    lines.push(`| \`${token}\` | ${isOverridden} | ${files} |`)
  }

  lines.push(
    '',
    '## 五、Sentinel `ToolPolicy`、MCP 四面围堵与三类自吃狗粮扩展位',
    '',
    '### 5.1 Sentinel `ToolPolicy` 内置基线与三源单调合并',
    '',
    '- **合并优先级（只收紧不放宽）**：随包 `BUILTIN_TOOL_POLICY_RULES` < 伴生插件 `ctx.cabinetHost.registerToolPolicy(sourceId, rules)` < 用户本地 `<cabinetHome>/tool-policies.yaml`（Schema：[`tool-policies.schema.json`](../../packages/dsh-smart-assistant/schema/tool-policies.schema.json)，文件本身由 `checkHardGuardSync` 写入保护）。',
    "- **MCP 四面围堵**：(A) 可见工具面按 `allowedTiers`（对受限档与 `mcp__*` 默认 fail-closed）经 `agent.ctx.tools.restrict({ allow })` + 防重入 'tools/change' 联动；(B) 指令面按 `system-prompt/assemble` 裁剪 `tool:<name>` / `mcp:<server>` 并重写或移除 `mcp-resource-servers`；(C) 同步守卫面在 `ctx.tools.guard` 与 'tools/pre-execute' 拦截越权、`requiresCleanOrigin` 污点外发及 `read_mcp_resource` URI/SSRF；(D) `risk: external-approval` 路由至 DSH 原生 `ctx.approval` 并写入 `ifc-approvals.jsonl`（`tool-policy-ask`）。",
    '',
    '| 规则 ID | 匹配表达式 | MCP Server | 允许档位 | 污点语义 | 风险等级 | 说明 |',
    '|---|---|---|---|---|---|---|',
  )
  for (const rule of BUILTIN_TOOL_POLICY_RULES) {
    const tiers = rule.allowedTiers.length > 0
      ? rule.allowedTiers.map(t => `\`${t.replace('cabinet-', '')}\``).join(' / ')
      : '*(none / hard deny)*'
    const taintFlags: string[] = []
    if (rule.taint?.producesUntrusted) taintFlags.push('`producesUntrusted`')
    if (rule.taint?.readsConfidential) taintFlags.push('`readsConfidential`')
    if (rule.taint?.requiresCleanOrigin) taintFlags.push('`requiresCleanOrigin`')
    const taintCell = taintFlags.length > 0 ? taintFlags.join(', ') : '—'
    const serverCell = rule.mcpServer !== undefined ? `\`${rule.mcpServer}\`` : '—'
    lines.push(
      `| \`${rule.id ?? rule.match}\` | \`${rule.match}\` | ${serverCell} | ${tiers} | ${taintCell} | \`${rule.risk}\` | ${escapeCell(rule.description ?? '—')} |`,
    )
  }

  lines.push(
    '',
    '### 5.2 三类自吃狗粮（Dogfooding）伴生扩展位（`CabinetHostService`）',
    '',
    '伴生插件通过 `inject: [\'cabinetHost\']` 与 `ctx.effect(...)` 挂载并在卸载时同步归零（公共契约由 [`src/index.ts`](../../packages/dsh-smart-assistant/src/index.ts) 经 `export type` 导出）：',
    '',
    '| 扩展位 | 宿主注册 / 消费方法 | Day-0 / 配置协同 | 约束与防泄漏 |',
    '|---|---|---|---|',
    '| **Sentinel `ToolPolicy`** | `registerToolPolicy(sourceId, rules)` / `listToolPolicies()` / `evaluateToolPolicy(...)` / `onToolPolicyChange(...)` | 用户覆写 `<cabinetHome>/tool-policies.yaml` | 硬红线（Shell / Workflow / `working_directory` / `*run_code_unsafe*`）与三档天花板只收紧不放宽 |',
    '| **蓝图包来源 `PackSource`** | `registerPackSource(source)` / `listPackSources()` | 支持 `cabinet-host.activePack: "<pkg>[:<pack-id>]"` 在构造期 Day-0 种子化随包蓝图 | `SafeBoundaryFs` 越界与软链检查；`recommendedIntegrations` 强制禁用硬编码 Secret 或本机路径，且导包/克隆可迁移 |',
    '| **交付核验 `DeliverableVerifier`** | `registerDeliverableVerifier(verifier)` / `listDeliverableVerifiers()` | 内置核验以 `' + "'cabinet:builtin-deliverable'" + '`（`priority: 0`）自吃同一扩展位 | 按 `(priority, id)` 确定性执行；仅在 `verify_deliverable` 内同步运行，绝不执行席位自带脚本 |',
    '',
  )
  return lines.join('\n')
}

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url))
  const repoRoot = resolve(here, '..', '..')
  const outPath = join(repoRoot, ATLAS_REL_PATH)
  const expected = renderCustomizationAtlas(repoRoot)
  const checkOnly = process.argv.includes('--check')

  if (checkOnly) {
    if (!existsSync(outPath)) {
      console.error(`FAIL ${ATLAS_REL_PATH} is missing — run \`pnpm docs:atlas\` to generate it.`)
      process.exit(1)
    }
    const actual = readFileSync(outPath, 'utf8')
    if (actual !== expected) {
      console.error(`FAIL ${ATLAS_REL_PATH} is stale — run \`pnpm docs:atlas\` to regenerate from source.`)
      process.exit(1)
    }
    console.log(`ok   ${ATLAS_REL_PATH} is up-to-date (${String(expected.length)} chars).`)
    return
  }

  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, expected, 'utf8')
  console.log(`wrote ${ATLAS_REL_PATH} (${String(expected.length)} chars).`)
}

const entryArg = process.argv[1]
if (entryArg !== undefined && import.meta.url === pathToFileURL(resolve(entryArg)).href) {
  main()
}
