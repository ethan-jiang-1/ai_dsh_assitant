#!/usr/bin/env node
/**
 * Manual distribution exporter (`pnpm export-dist`):
 * Packs `packages/dsh-smart-assistant` via `pnpm pack` (rewriting workspace:* peers to concrete
 * semver), validates tarball inventory/self-containment/handoff hygiene, exports standalone
 * `_dist/bootstrap.mjs` (+ `.sha256`), and generates `_dist/安装手册.md`.
 */
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pinnedTagFrom } from '../maintenance/sync-bookkeeping.ts'
import { sourceTreeSha256 } from '../../checks/release/dist-freshness.ts'
import {
  docShapeProblems,
  localeShapeProblems,
  manualBootstrapUnpackProblems,
  manualProfileCreateProblems,
  manifestShapeProblems,
  sourcemapLeakProblems,
  type LocaleDocShape,
} from '../../checks/release/publish-shape.ts'

interface SemverApi {
  minVersion(range: string): { readonly version: string } | null
  satisfies(version: string | { readonly version: string }, range: string, options?: { readonly includePrerelease?: boolean }): boolean
  lt(a: string | { readonly version: string }, b: string | { readonly version: string }): boolean
}

interface PackageManifestShape {
  readonly name: string
  readonly version: string
  readonly dependencies?: Record<string, string>
  readonly peerDependencies?: Record<string, string>
  readonly engines: {
    readonly dsh: string
    readonly node: string
    readonly pnpm: string
  }
}

interface AppBootModule {
  readonly evaluatePluginCompatibility: (
    manifest: PackageManifestShape,
    config: Record<string, unknown>,
    version: string,
  ) => { readonly requirements?: Record<string, unknown> } | undefined
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const distDir = join(repoRoot, '_dist')
const manualName = '安装手册.md'

const failed: string[] = []
const report = (name: string, ok: boolean, detail?: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed.push(name)
}

const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as PackageManifestShape
const tarballName = `${manifest.name}-${manifest.version}.tgz`

const upstreamTag = pinnedTagFrom(readFileSync(join(repoRoot, 'vendor', 'UPSTREAM.md'), 'utf8'))
if (!upstreamTag) {
  console.error('vendor/UPSTREAM.md has no 钉住的 tag row — fix the pin bookkeeping before exporting')
  process.exit(2)
}

if (!existsSync(join(packageDir, 'lib', 'index.js'))) {
  console.error('packages/dsh-smart-assistant/lib/index.js is missing — run `pnpm build` first')
  process.exit(2)
}

mkdirSync(distDir, { recursive: true })
for (const name of readdirSync(distDir)) {
  if (name === manualName || name.startsWith(`${manifest.name}-`)) {
    rmSync(join(distDir, name), { force: true })
  }
}

const packed = spawnSync('pnpm', ['pack', '--pack-destination', distDir], { cwd: packageDir, encoding: 'utf8' })
const packedPath = (packed.stdout ?? '').trim().split('\n').filter(Boolean).pop()
const tarball = packedPath ? (isAbsolute(packedPath) ? packedPath : join(distDir, packedPath)) : ''
const packOk = packed.status === 0 && tarball === join(distDir, tarballName) && existsSync(tarball)
report('pnpm pack', packOk,
  `exit ${packed.status}, ${packedPath ?? 'no tarball'}${(packed.stderr ?? '').trim() ? `: ${(packed.stderr ?? '').trim().split('\n')[0]}` : ''}`)
if (!packOk) {
  console.error(`\nexport-dist: ${failed.length} check(s) failed`)
  process.exit(1)
}

const tarballSha = createHash('sha256').update(readFileSync(tarball)).digest('hex')
const headCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
const dirty = execFileSync('git', ['status', '--porcelain', '--', packageDir], { cwd: repoRoot, encoding: 'utf8' }).trim() !== ''
const sourceHash = sourceTreeSha256(packageDir)
writeFileSync(`${tarball}.sha256`, `${tarballSha}  ${tarballName}\n`, 'utf8')
const buildRecordPath = join(distDir, `${tarballName}.build.json`)
writeFileSync(buildRecordPath, `${JSON.stringify({
  name: manifest.name,
  version: manifest.version,
  commit: headCommit,
  dirty,
  sourceHash,
  sha256: tarballSha,
  generatedAt: new Date().toISOString(),
}, null, 2)}\n`, 'utf8')
report('tarball checksum + build record written', existsSync(`${tarball}.sha256`) && existsSync(buildRecordPath),
  `${tarballName}.sha256 · ${tarballName}.build.json @ ${headCommit.slice(0, 12)}${dirty ? ' (dirty tree)' : ''}`)

const listed = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
const entries = (listed.stdout ?? '').split('\n').filter(Boolean)
const must = [
  'package/package.json',
  'package/patches/cabinet-core.patch.yml',
  'package/patches/executive-shell.patch.yml',
  'package/headless.patch.yml',
  'package/lib/index.js',
  'package/lib/index.d.ts',
  'package/lib/roster.js',
  'package/lib/roster.d.ts',
  'package/lib/client/index.js',
  'package/LICENSE',
  'package/README.md',
  'package/locale/en.json',
  'package/locale/zh.json',
]
const missing = must.filter(entry => !entries.includes(entry))
const skills = entries.filter(entry => /^package\/presets\/assistant\/skills\/.+\/SKILL\.md$/.test(entry))
const forbidden = entries.filter(entry =>
  !entry.startsWith('package/')
  || entry.startsWith('package/src/')
  || entry.startsWith('package/tests/')
  || entry.startsWith('package/node_modules/')
  || entry.startsWith('package/tsconfig')
  || entry.includes('/vendor/'))

const installerSource = join(packageDir, 'bootstrap.mjs')
const installerTarget = join(distDir, 'bootstrap.mjs')
const installerBytes = readFileSync(installerSource)
writeFileSync(installerTarget, installerBytes)
writeFileSync(`${installerTarget}.sha256`, `${createHash('sha256').update(installerBytes).digest('hex')}  bootstrap.mjs\n`, 'utf8')
report('installer exported as a separate asset', !entries.includes('package/bootstrap.mjs'),
  `${installerBytes.length} bytes → _dist/bootstrap.mjs (+ .sha256); not in the tarball`)

report('tarball inventory', listed.status === 0 && missing.length === 0 && skills.length > 0 && forbidden.length === 0,
  `${entries.length} entries, skills ×${skills.length}`
  + (missing.length ? `; missing: ${missing.join(', ')}` : '')
  + (forbidden.length ? `; forbidden: ${forbidden.slice(0, 5).join(', ')}` : ''))

// Self-containment: built JS / .d.ts inside tarball must have zero revived phantom `cabinet-core`
// specifiers (the workspace package is retired; core is bundled from src/core via relative imports).
const TAR_READ_MAX_BUFFER = 32 * 1024 * 1024
const libTextEntries = entries.filter(e => /^package\/lib\/.*\.(?:m?js|d\.m?ts)$/.test(e))
const coreLeaks: string[] = []
for (const entry of libTextEntries) {
  const read = spawnSync('tar', ['-xzOf', tarball, entry], { encoding: 'utf8', maxBuffer: TAR_READ_MAX_BUFFER })
  if (read.error !== undefined || read.status !== 0) {
    coreLeaks.push(`${entry} (tar read failed: ${read.error?.message ?? `exit ${String(read.status)}`})`)
    continue
  }
  const content = read.stdout ?? ''
  if (/(?:from|import|require)\s*\(?\s*['"]cabinet-core(?:\/[^'"]*)?['"]/.test(content)) {
    coreLeaks.push(entry)
  }
}
report('lib/ has zero phantom cabinet-core imports', coreLeaks.length === 0,
  coreLeaks.length === 0 ? `${libTextEntries.length} lib file(s) clean` : coreLeaks.join(', '))

const mapEntries = entries.filter(entry => entry.endsWith('.map')).slice(0, 50)
const mapReadFailures: string[] = []
const shippedMaps = mapEntries.map((entry) => {
  const read = spawnSync('tar', ['-xzOf', tarball, entry], { encoding: 'utf8', maxBuffer: TAR_READ_MAX_BUFFER })
  if (read.error !== undefined || read.status !== 0) {
    mapReadFailures.push(`${entry} (tar read failed: ${read.error?.message ?? `exit ${String(read.status)}`})`)
    return { path: entry, text: '' }
  }
  return { path: entry, text: read.stdout ?? '' }
})
const mapProblems = [...mapReadFailures, ...sourcemapLeakProblems(shippedMaps)]
report('no shipped map embeds package sources', mapProblems.length === 0,
  mapProblems.length > 0 ? mapProblems.slice(0, 3).join('; ') : `${mapEntries.length} map(s) shipped`)

const shapeProblems = manifestShapeProblems(manifest)
report('manifest is publishable', shapeProblems.length === 0,
  shapeProblems.length > 0 ? shapeProblems.join('; ') : 'private absent, bundle patch + engines.dsh + icon + description declared')

const localeProblems = ((): string[] => {
  const dir = join(packageDir, 'locale')
  if (!existsSync(dir)) return ['locale/: missing']
  const documents: Record<string, LocaleDocShape | undefined> = {}
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'))
      documents[name.slice(0, -5)] = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed)
        : {}
    }
    catch (error) { return [`locale/${name}: ${String(error)}`] }
  }
  return localeShapeProblems(documents)
})()
report('display metadata is complete', localeProblems.length === 0,
  localeProblems.length > 0 ? localeProblems.join('; ') : 'locale/en.json + locale/zh.json declared')

const handoff = spawnSync(process.execPath, [join(repoRoot, 'checks', 'release', 'handoff-scan.ts'), tarball], { encoding: 'utf8' })
report('handoff scan', handoff.status === 0,
  handoff.status === 0
    ? 'no user data, credentials, host paths or live-secret shapes'
    : (handoff.stderr ?? handoff.stdout ?? '').trim().split('\n').slice(-5).join(' | '))

let packedManifest: PackageManifestShape | undefined
try {
  packedManifest = JSON.parse(
    execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], { encoding: 'utf8', maxBuffer: TAR_READ_MAX_BUFFER }),
  ) as PackageManifestShape
} catch { /* reported above */ }
const badPeers = Object.entries(packedManifest?.peerDependencies ?? {})
  .filter(([, range]) => range.startsWith('workspace:') || !/^[\^~]?\d/.test(range))
report('packed peer ranges are concrete', packedManifest !== undefined && badPeers.length === 0,
  badPeers.length ? badPeers.map(([name, range]) => `${name}: ${range}`).join(', ') : `${Object.keys(packedManifest?.peerDependencies ?? {}).length} peers`)
report('packed name/version match the working tree',
  packedManifest?.name === manifest.name && packedManifest.version === manifest.version,
  packedManifest ? `${packedManifest.name}@${packedManifest.version}` : 'manifest unreadable')

const pkgRequire = createRequire(join(packageDir, 'package.json'))
const semver = pkgRequire('semver') as SemverApi
const minDsh = packedManifest?.engines?.dsh ? semver.minVersion(packedManifest.engines.dsh) : null
const incompatiblePeers = minDsh === null
  ? ['engines.dsh is unparseable']
  : Object.entries(packedManifest?.peerDependencies ?? {})
    .filter(([name, range]) => name.startsWith('@deepseek-ai/dsh-') && !semver.satisfies(minDsh, range, { includePrerelease: true }))
    .map(([name, range]) => `${name} (${range}) rejects min engines.dsh ${minDsh.version}`)
report('engines.dsh lower bound satisfies packed dsh-* peer ranges', incompatiblePeers.length === 0,
  incompatiblePeers.length === 0 ? `${minDsh?.version} satisfies all @deepseek-ai/dsh-* peers` : incompatiblePeers.slice(0, 3).join('; '))

// Direct vendor/dsh authority check (zero shadow schema): invoke app-boot's evaluatePluginCompatibility
// and compare engines.node against vendor/dsh/package.json.
const pinnedVersion = upstreamTag.replace(/^dsh-v/, '')
const vendorRootPkg = JSON.parse(readFileSync(join(repoRoot, 'vendor', 'dsh', 'package.json'), 'utf8')) as { engines?: { node?: string } }
const vendorMinNode = vendorRootPkg.engines?.node ? semver.minVersion(vendorRootPkg.engines.node) : null
const packedMinNode = packedManifest?.engines?.node ? semver.minVersion(packedManifest.engines.node) : null
const nodeFloorOk = vendorMinNode !== null && packedMinNode !== null && !semver.lt(packedMinNode, vendorMinNode)
report('engines.node meets vendor/dsh Node floor', nodeFloorOk,
  nodeFloorOk
    ? `package ${manifest.engines.node} >= vendor/dsh ${vendorRootPkg.engines?.node ?? ''}`
    : `package ${String(packedManifest?.engines?.node)} vs vendor/dsh ${String(vendorRootPkg.engines?.node)}`)

const appBootLib = join(repoRoot, 'vendor', 'dsh', 'packages', 'boot', 'app-boot', 'lib', 'index.js')
if (existsSync(appBootLib) && packedManifest !== undefined) {
  const { evaluatePluginCompatibility } = await import(appBootLib) as AppBootModule
  const acceptPinned = evaluatePluginCompatibility(packedManifest, {}, pinnedVersion) === undefined
  const acceptGa = evaluatePluginCompatibility(packedManifest, {}, '0.3.0') === undefined
  const rejectOld = evaluatePluginCompatibility(packedManifest, {}, '0.2.2-rc.5')?.requirements?.['engines.dsh'] !== undefined
  const rejectNext = evaluatePluginCompatibility(packedManifest, {}, '0.4.0')?.requirements?.['engines.dsh'] !== undefined
  const compatOk = acceptPinned && acceptGa && rejectOld && rejectNext
  report('vendor/dsh evaluatePluginCompatibility accepts 0.3.0+ and rejects 0.2.2 / 0.4.0', compatOk,
    compatOk
      ? `accepts ${pinnedVersion} & 0.3.0; rejects 0.2.2-rc.5 & 0.4.0 via engines.dsh`
      : `acceptPinned=${acceptPinned} acceptGa=${acceptGa} rejectOld=${rejectOld} rejectNext=${rejectNext}`)
}

const prodDeps = Object.keys(packedManifest?.dependencies ?? {})
const date = new Date().toISOString().slice(0, 10)
const manual = `# dsh-smart-assistant V2 手动安装手册

| | |
|---|---|
| 版本 | ${manifest.version} |
| 安装包 | \`${tarballName}\`（与本手册同目录） |
| 打包日期 | ${date} |
| 源码 commit | \`${headCommit}\` |
| 构建工作树 | ${dirty ? 'dirty（构建时含未提交改动）' : 'clean'} |
| 安装包 sha256 | \`${tarballSha}\` |
| 验证基线 | DSH \`${upstreamTag}\`（Node \`${manifest.engines.node}\`，不再支持 Node 22） |
| 兼容范围 | DSH \`${manifest.engines.dsh}\`（由 \`engines.dsh\` 优先判定，不兼容宿主自动拒绝） |
| 安装前提 | pnpm \`${manifest.engines.pnpm}\`；更老的 pnpm 会以 \`ERR_PNPM_ADDING_TO_ROOT\` 失败 |

本安装包自闭内联领域纯核（\`cabinet-core\`），除唯一运行期依赖 ${prodDeps.map(name => `\`${name}\``).join('、') || '（无）'} 外无其他 npm 依赖；
所有 \`@deepseek-ai/*\` 由宿主 DSH 按 \`peerDependencies\` 提供。独立安装器资产 \`bootstrap.mjs\`（含 \`.sha256\`）位于本手册同目录，不打入 tarball。

> 本目录由 \`pnpm export-dist\` 按需生成并全部 gitignore（仓内仅保留静态 \`_dist/README.md\`）；请先运行 \`pnpm export-dist\`，再用 \`pnpm dist-freshness\`（发布前加 \`-- --check-manual\`）核对随包输入、tarball 字节与手册溯源。
> \`源码 commit\` 是构建时的代码提交；仅刷新本手册或改门禁/测试的 docs-only 提交不计入，因此可能早于当前 \`HEAD\`。
> 不要用 \`npm pack\` 分发：npm 不会把 \`workspace:*\` peer 范围改写为具体 semver，普通 \`npm pack\` 会被 \`prepack\` 硬闸拒绝
> （\`pnpm pack-parity\` 以 \`DSH_ALLOW_NPM_PACK=1\` 读取 npm 产物，只当文件清单探头）。

## 产品是什么

\`dsh-smart-assistant\` V2 是一个运行在 DSH dedicated \`assistant\` custom profile（或任意 Web profile）上的**桌面个人幕僚团 bundle**：
- 保留原生 \`ui-sidebar\` / \`ui-workspace\`，1 席 = 1 原生根会话；
- 内置三档物理隔离能力预设：\`cabinet-general\`（默认，综合协调）、\`cabinet-external\`（外联调研，物理无 Shell）、\`cabinet-sealed\`（内密核算，物理断外网）；
- 数据目录默认位于 \`<DSH_HOME>/cabinet/\`，干净工作台默认位于 \`<DSH_HOME>/cabinet/desk/\`，两者皆可配置与调整。

## 〇、安装前提

- DSH \`${manifest.engines.dsh}\`，Node \`${manifest.engines.node}\`，pnpm \`${manifest.engines.pnpm}\`。
- \`dsh\` 在 PATH 上，\`DSH_HOME\` 可写；首次安装需从 registry/镜像拉取唯一依赖 \`yaml\`。

## 一、安装

### A. 专用 custom profile \`assistant\`（推荐）

\`\`\`sh
dsh --profile assistant --from-default-profile web --dump-config
dsh plugin --profile assistant add /path/to/${tarballName}
dsh --profile assistant --port 0
\`\`\`

> \`--from-default-profile\` 为重置建档命令，务必带 \`--dump-config\`，只用于新建 profile。

### B. 应用内 Plugins 页（Web / Desktop）

1. 启动目标 profile；
2. 侧栏 **Plugins** → **Add plugin** → **Install a third-party plugin**，填入 \`${tarballName}\` 绝对路径；
3. 启用后重启 profile 并硬刷新页面。

### C. 可选独立安装器（\`bootstrap.mjs\`）

\`\`\`sh
shasum -a 256 -c bootstrap.mjs.sha256
tar -xzf ${tarballName}
node bootstrap.mjs --package ./package --product
node bootstrap.mjs --package ./package --stop --home ~/.dsh-smart-assistant --product
\`\`\`

## 二、验证安装

\`\`\`sh
dsh --profile assistant --dump-config
\`\`\`

输出中应同时看到：\`cabinet-host\`、\`cabinet-roster\`、\`preset-cabinet-general\`、\`preset-cabinet-external\`、\`preset-cabinet-sealed\`，以及 \`agent-preset-registry\` 的 \`default: cabinet-general\`。

## 三、配置与目录

默认值由 bundle patch 提供；用户覆盖写在当前 profile 的 \`cordis.patch.yml\`：

| 行 | 字段 | 默认 |
|---|---|---|
| \`cabinet-host\` | \`dataDir\`、\`deskDir\` | \`<DSH_HOME>/cabinet\`、\`<cabinetHome>/desk\` |
| \`agent-preset-registry\` | \`default\` / \`selectedDefault\` | \`cabinet-general\` |

## 四、升级与卸载

升级（直接安装新版本 tarball 后重启 profile；用户数据 \`<DSH_HOME>/cabinet/\` 永不覆盖）：

\`\`\`sh
dsh plugin --profile assistant add /path/to/<新版本>.tgz
\`\`\`

卸载（移除包，保留 \`<DSH_HOME>/cabinet/\` 数据）：

\`\`\`sh
dsh plugin --profile assistant remove dsh-smart-assistant
node bootstrap.mjs --cleanup-legacy --home ~/.dsh-smart-assistant --profile assistant
\`\`\`

> 若从旧版（DSH \`0.2.x\`）升级至 \`${manifest.version}\`，请先将宿主 \`dsh\` 升级至 \`${manifest.engines.dsh}\` 并将 Node.js 升级至 \`${manifest.engines.node}\`；旧版 DSH 会按 \`engines.dsh\` 自动拒绝安装且保持原 profile 不变。若曾从 V1（\`selectedDefault: assistant\`）升级或卸载本包，运行 \`bootstrap.mjs --cleanup-legacy\` 可安全移除 profile patch 中残留的旧 \`assistant\` 或 \`cabinet-*\` 预设选择。

## 五、Headless / 自动化

Headless profile（\`base\` + \`headless\`）没有 \`web-app\` 服务，且 \`headless-runner\` 直接消费根宿主平面的 \`system-prompt\`、\`agent-instructions\`、\`skill-filesystem\` 与工具行。**切勿仅禁用 \`cabinet-roster\`**，否则仍会暴露 \`bash\` / \`web_*\` / \`workflow\` 与编码系统提示。

新建并配置完整隔离的 Headless profile：

\`\`\`sh
dsh --profile assistant-headless --from-default-profile headless --dump-config
dsh plugin --profile assistant-headless add /path/to/${tarballName}
# 将随包导出的 headless.patch.yml 复制或合并进 \${DSH_HOME:-~/.dsh}/profiles/assistant-headless/cordis.patch.yml
cp "\${DSH_HOME:-~/.dsh}/profiles/assistant-headless/node_modules/dsh-smart-assistant/headless.patch.yml" "\${DSH_HOME:-~/.dsh}/profiles/assistant-headless/cordis.patch.yml"
dsh --profile assistant-headless --dump-config
\`\`\`

> **警告：整块替换（不是深合并）。** DSH 的 \`- id:\` patch 会整块替换目标行的 \`config\`，不会按 key 合并。请只在新建的 Headless profile 中整文件写入该 overlay；已有 \`cordis.patch.yml\` 自定义配置的 profile 必须先把目标行里的自定义键逐键保留，否则这些配置会被静默丢弃。
> 若 profile patch 已有用户自定义行，请合并 \`headless.patch.yml\` 中的全部条目：\`agent-preset-registry\`（\`default: cabinet-general\`）、\`cabinet-roster: { disabled: true }\`、\`system-prompt\`、\`agent-instructions\`、\`skill-filesystem\`，以及禁用 \`tool-bash\`、\`tool-pwsh\`、\`tool-jobs\`、\`tool-web\`、\`plan-mode\`、\`tool-subagent-fork\`、\`tool-workflow\`、\`tool-goal\`、\`command-goal\`、\`command-compact\`、\`tool-agent-team\`。

## 六、安全与常见问题

- **token URL 不可泄露**：\`dsh web\` 打印的 URL 含一次性登录 token，分享日志前请脱敏；
- **凭据不进 patch**：API key 由 DSH 凭据服务或环境变量提供；
- **刷新后未生效**：CLI 装包后需重启 \`dsh\` 并硬刷新浏览器；
- **卸载后报 \`agent-preset/not-found\`**：运行上文 \`bootstrap.mjs --cleanup-legacy\` 或在 Settings 重选可用预设。
`

writeFileSync(join(distDir, manualName), manual, 'utf8')
report('install manual generated', true, join('_dist', manualName))

const docProblems = docShapeProblems({
  readme: readFileSync(join(packageDir, 'README.md'), 'utf8'),
  manual,
})
report('docs keep their contractual sections', docProblems.length === 0,
  docProblems.length === 0 ? 'README 7 sections + V2 manual skeleton' : docProblems.slice(0, 3).join('; '))

const manualBootProblems = manualProfileCreateProblems(manual)
report('manual only quotes dump-mode profile creation', manualBootProblems.length === 0,
  manualBootProblems.length === 0 ? 'every --from-default-profile carries --dump-config' : manualBootProblems[0])

const manualUnpackProblems = manualBootstrapUnpackProblems(manual)
report('manual unpacks tarball before bootstrap --package ./package', manualUnpackProblems.length === 0,
  manualUnpackProblems.length === 0 ? 'tar -xzf precedes node bootstrap.mjs --package ./package' : manualUnpackProblems[0])

if (failed.length > 0) {
  console.error(`\nexport-dist: ${failed.length} check(s) failed`)
  process.exit(1)
}
console.log(`\nexport-dist: ${tarballName} + ${manualName} → _dist/`)
