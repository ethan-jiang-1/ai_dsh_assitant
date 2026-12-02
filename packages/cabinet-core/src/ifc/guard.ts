/**
 * Pure synchronous Lite-IFC hard guard (`checkHardGuardSync`) — B11 + B13 + Phase 0 Contract #6.
 *
 * Mounted in TWO places by `host/ifc-hooks.ts`:
 *   1. Front of `'tools/pre-execute'` (returns `deny` BEFORE any `'ask'` dialog can pop);
 *   2. Irrevocable `ctx.tools.guard(...)` synchronous backstop.
 *
 * Covers root sessions AND delegated subagents (via parentSession clearance/seat inheritance).
 *
 * @module cabinet-core/ifc/guard
 */
import { basename, join } from 'node:path'
import { checkMemoryToolMutationSync } from '../brain/memory-guard.ts'
import type { SeatSpec } from '../roster/types.ts'
import { extractToolPathArgs, extractUrlArgs, isInsideDir, resolveCanonicalSync } from './paths.ts'

export interface HardGuardContext {
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
  readonly seat: SeatSpec
  /** Fixed session cwd cached synchronously on `agent/created` from `session.header.cwd`. */
  readonly sessionCwd: string
}

export interface ThreePartRefusal {
  readonly reason: string
  readonly impact: string
  readonly howToFix: string
}

/** B13 mandatory three-part refusal copy: `[拒绝原因 / 影响范围 / 怎么改]`. */
export function formatThreePartRefusal(input: ThreePartRefusal): string {
  return `[拒绝原因] ${input.reason} / [影响范围] ${input.impact} / [怎么改] ${input.howToFix}`
}

const WRITE_TOOLS = new Set(['write', 'edit'])
const EXTERNAL_WEB_TOOLS = new Set(['web_search', 'web_fetch', 'browser_navigate', 'browser_click'])
const SHELL_TOOLS = new Set(['bash', 'pwsh', 'shell'])
const UNSAFE_MCP_TOOLS = new Set(['mcp__playwright-mcp__browser_run_code_unsafe'])

function matchesCredentialPath(canonicalTarget: string, dshHomeCanonical: string, userHomeCanonical: string): string | undefined {
  const base = basename(canonicalTarget)
  // `<dshHome>/.credentials*` (or any `.credentials*` inside dshHome)
  if (isInsideDir(canonicalTarget, dshHomeCanonical) && base.startsWith('.credentials')) {
    return 'DSH credentials file (<dshHome>/.credentials*)'
  }
  const sensitiveEntries: Array<{ path: string; label: string }> = [
    { path: join(userHomeCanonical, '.ssh'), label: '~/.ssh credentials directory' },
    { path: join(userHomeCanonical, '.aws'), label: '~/.aws credentials directory' },
    { path: join(userHomeCanonical, '.gnupg'), label: '~/.gnupg credentials directory' },
    { path: join(userHomeCanonical, '.netrc'), label: '~/.netrc credentials file' },
    { path: join(userHomeCanonical, '.npmrc'), label: '~/.npmrc token file' },
  ]
  for (const entry of sensitiveEntries) {
    if (isInsideDir(canonicalTarget, entry.path)) return entry.label
  }
  return undefined
}

/**
 * Pure synchronous hard-deny predicate (zero async/Promise, zero side effects).
 * Returns a three-part denial string when blocked, or `undefined` when permitted.
 */
export function checkHardGuardSync(
  ctx: HardGuardContext,
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  // 1. Global belt-and-suspenders: working_directory mutation is ALWAYS forbidden
  if (toolName === 'working_directory' || toolName === 'change_working_directory') {
    return formatThreePartRefusal({
      reason: '工作目录切换工具（working_directory）已在安全策略层全局禁用。',
      impact: `工具 ${toolName} 已被硬拒绝，当前席位工作目录保持不变。`,
      howToFix: '请直接在当前干净工作台或已显式授权目录中使用相对/绝对路径，勿尝试切换 cwd。',
    })
  }

  // 2. Phase 0 Contract #6: unconditionally block unsafe Playwright MCP code execution
  if (UNSAFE_MCP_TOOLS.has(toolName) || (toolName.startsWith('mcp__') && toolName.includes('run_code_unsafe'))) {
    return formatThreePartRefusal({
      reason: `浏览器高危代码执行工具 ${toolName} 已被默认策略硬拒绝。`,
      impact: '已阻止在浏览器宿主上下文执行任意未受控脚本。',
      howToFix: '改用标准导航/读取工具，或先由主人评估并在本地受控工具中处理。',
    })
  }

  // 3. Physical tier reinforcement: sealed never runs web/browser/shell; external never runs shell
  if (ctx.seat.preset === 'cabinet-sealed') {
    if (EXTERNAL_WEB_TOOLS.has(toolName) || toolName.startsWith('mcp__') || SHELL_TOOLS.has(toolName)) {
      return formatThreePartRefusal({
        reason: `内密核算档（cabinet-sealed）物理禁止外网工具与无约束 Shell（${toolName}）。`,
        impact: '已阻断潜在的数据外泄通道。',
        howToFix: '请使用本地无网确定性工具 cabinet_calc、read_document 与 verify_deliverable。',
      })
    }
  }
  if (ctx.seat.preset === 'cabinet-external' && (SHELL_TOOLS.has(toolName) || toolName === 'session_recall')) {
    return formatThreePartRefusal({
      reason: `情报外联档（cabinet-external）物理禁止 Shell 与跨会话检索（${toolName}）。`,
      impact: '已阻止不可信外源输入借助 Shell 或会话历史越界读取机密。',
      howToFix: '请使用 tool-web 与受围栏保护的 read_document 完成调研，再交付给协调席综合判断。',
    })
  }

  const dshHomeCanonical = resolveCanonicalSync(ctx.dshHome, ctx.sessionCwd)
  const userHomeCanonical = resolveCanonicalSync(ctx.userHome, ctx.sessionCwd)
  const dataDirCanonical = resolveCanonicalSync(ctx.dataDir, ctx.sessionCwd)
  const deskDirCanonical = resolveCanonicalSync(ctx.deskDir, ctx.sessionCwd)
  const confidentialCanonical = resolveCanonicalSync(ctx.confidentialDir, ctx.sessionCwd)
  const sessionsCanonical = resolveCanonicalSync(join(ctx.dshHome, 'sessions'), ctx.sessionCwd)
  const advisorsRootCanonical = resolveCanonicalSync(join(ctx.dataDir, 'advisors'), ctx.sessionCwd)
  const ownAdvisorCanonical = resolveCanonicalSync(join(ctx.dataDir, 'advisors', ctx.seat.id), ctx.sessionCwd)
  const authorizedCanonical = ctx.seat.authorizedDirs.map(entry => ({
    canonical: resolveCanonicalSync(entry.path, ctx.sessionCwd),
    mode: entry.mode,
    raw: entry.path,
  }))

  // 4. URL checks (especially mcp__* browser tools & web_fetch): forbid file:// URIs everywhere
  for (const url of extractUrlArgs(args)) {
    if (/^\s*file:/iu.test(url)) {
      return formatThreePartRefusal({
        reason: `严禁通过 ${toolName} 访问 file:// 本地协议（${url}）。`,
        impact: '已阻止浏览器或抓取工具绕过文件读围栏读取本地磁盘。',
        howToFix: '仅对公开 http(s):// 地址发起浏览/抓取，本地文件请使用受围栏检查的文件工具。',
      })
    }
  }

  // 5. Path checks for ALL path-bearing tools (with omitted path defaulting to sessionCwd!)
  const pathArgs = extractToolPathArgs(toolName, args, ctx.sessionCwd)
  const isWrite = WRITE_TOOLS.has(toolName)
  const isMcp = toolName.startsWith('mcp__')

  for (const rawPath of pathArgs) {
    const canonical = resolveCanonicalSync(rawPath, ctx.sessionCwd)

    // 5a. All seats: unconditional credential & secret directory hard deny
    const credHit = matchesCredentialPath(canonical, dshHomeCanonical, userHomeCanonical)
    if (credHit !== undefined) {
      return formatThreePartRefusal({
        reason: `所有席位均禁止访问凭据敏感路径（命中 ${credHit}）。`,
        impact: `工具 ${toolName} 对 "${rawPath}" 的访问已被硬拒绝。`,
        howToFix: '请改用已授权的业务目录或工作台文件，切勿读取系统或 DSH 凭据。',
      })
    }

    // 5b. MCP browser file upload fence: only allow files explicitly inside deskDir or authorizedDirs
    if (isMcp) {
      const inAllowedUploadRoot =
        isInsideDir(canonical, deskDirCanonical)
        || authorizedCanonical.some(dir => isInsideDir(canonical, dir.canonical))
      if (!inAllowedUploadRoot) {
        return formatThreePartRefusal({
          reason: `浏览器工具 ${toolName} 引用了未授权的本地文件路径（${rawPath}）。`,
          impact: '已阻止未授权本地文件上传或暴露给外部网页。',
          howToFix: '请先将明确可外发的文件放入干净工作台或经主人显式授权目录后再操作。',
        })
      }
    }

    // 5c. External-tier / internal-clearance read & search fence
    if (ctx.seat.preset === 'cabinet-external' || ctx.seat.clearance === 'internal') {
      if (isInsideDir(canonical, sessionsCanonical)) {
        return formatThreePartRefusal({
          reason: '情报外联档（internal 密级）严禁读取 <dshHome>/sessions/ 会话日志目录。',
          impact: `工具 ${toolName} 访问 "${rawPath}"（真实路径指向 sessions/）已被阻断。`,
          howToFix: '如需历史背景，请由主人或协调席摘录脱敏要点后转交。',
        })
      }
      if (isInsideDir(canonical, confidentialCanonical)) {
        return formatThreePartRefusal({
          reason: '情报外联档（internal 密级）严禁访问 shared/confidential/ 高管机密目录。',
          impact: `工具 ${toolName} 对机密路径 "${rawPath}" 的访问已被阻断。`,
          howToFix: '机密资料仅供 confidential 密级席位处理，勿在外联席读取。',
        })
      }
      // Block peeking into other advisors' private memory/soul directories
      if (isInsideDir(canonical, advisorsRootCanonical) && !isInsideDir(canonical, ownAdvisorCanonical)) {
        return formatThreePartRefusal({
          reason: `情报外联档严禁跨席读取其他幕僚私有目录（${rawPath}）。`,
          impact: '已隔离其他席位的私有记忆与主题档案。',
          howToFix: '仅可访问本席目录、共享工作台或经主人显式授权的目录。',
        })
      }
      // Strict positive allowlist for external tier. Reads may reach the desk, this seat's own
      // directory and non-confidential shared notes; writes reach ONLY the desk and explicitly
      // read-write authorized dirs. The host's control plane (shared/*.json, cabinet.yaml,
      // dispatches.json, audit) is never a writable surface for any seat (BUG-143).
      const sharedRoot = join(dataDirCanonical, 'shared')
      const controlPlane =
        canonical === join(dataDirCanonical, 'cabinet.yaml')
        || canonical === join(dataDirCanonical, 'dispatches.json')
        || isInsideDir(canonical, join(dataDirCanonical, 'audit'))
        || (isInsideDir(canonical, sharedRoot) && canonical.endsWith('.json'))
      const allowedExternal = controlPlane
        ? !isWrite
        : isInsideDir(canonical, deskDirCanonical)
          || (!isWrite && isInsideDir(canonical, ownAdvisorCanonical))
          || (!isWrite && isInsideDir(canonical, sharedRoot) && !isInsideDir(canonical, confidentialCanonical))
          || (!isWrite && canonical === join(dataDirCanonical, 'USER.md'))
          || authorizedCanonical.some(dir => isInsideDir(canonical, dir.canonical) && (!isWrite || dir.mode !== 'read'))
      if (!allowedExternal) {
        return formatThreePartRefusal({
          reason: `路径 "${rawPath}" 不在情报外联档的允许访问边界内。`,
          impact: `工具 ${toolName} 越界读取/写入已被同步硬拒（真实路径：${canonical}）。`,
          howToFix: '请在干净工作台内操作，或请主人在 Cabinet 面板为本席显式授权该目录。',
        })
      }
    }

    // 5d. Protected core brain files (`USER.md` & `shared/MEMORY.md`) & read-only authorized dir enforcement
    if (isWrite) {
      const userMdCanonical = join(dataDirCanonical, 'USER.md')
      const sharedMemCanonical = join(dataDirCanonical, 'shared', 'MEMORY.md')
      // Host-owned state and personas are not agent-writable surfaces: the UI/API owns them, and a
      // file-tool write here bypasses validation, audit and the memory guard (BUG-143).
      const hostOwned =
        canonical === join(dataDirCanonical, 'cabinet.yaml')
        || canonical === join(dataDirCanonical, 'dispatches.json')
        || isInsideDir(canonical, join(dataDirCanonical, 'audit'))
        || (isInsideDir(canonical, join(dataDirCanonical, 'shared')) && canonical.endsWith('.json'))
        || (isInsideDir(canonical, join(dataDirCanonical, 'advisors')) && /(?:SOUL|MEMORY)\.md$/u.test(canonical))
      if (hostOwned) {
        return formatThreePartRefusal({
          reason: `宿主拥有的控制面/人设文件（${toolName} → ${rawPath}）禁止通过底层文件工具改写。`,
          impact: '本次写入已被同步硬拒，宿主状态与席位人设保持不变。',
          howToFix: '请在 Cabinet 面板/记忆面板中操作；记忆条目走 remember_preference，人设与配置走宿主 API。',
        })
      }
      if (canonical === userMdCanonical || canonical === sharedMemCanonical) {
        const fileLabel = canonical === userMdCanonical ? 'USER.md' : 'shared/MEMORY.md'
        return formatThreePartRefusal({
          reason: `核心档案 ${fileLabel} 禁止通过底层文件工具（${toolName}）直接改写，以免触发工作区外提权弹窗或绕过记忆防投毒闸门。`,
          impact: `本次 ${toolName} 写入已被同步拦截，原文件未修改。`,
          howToFix: `请改用内置工具 remember_preference（支持可选 replaces 参数原地替换既有条目、免提权直写并附带一键撤回）；非主理人席位请在回复中提出建议交由主理人或主人确认。`,
        })
      }
      const matchedAuth = authorizedCanonical.find(dir => isInsideDir(canonical, dir.canonical))
      const inDeskOrOwn =
        isInsideDir(canonical, deskDirCanonical)
        || isInsideDir(canonical, ownAdvisorCanonical)
        || isInsideDir(canonical, join(dataDirCanonical, 'shared'))
      if (matchedAuth !== undefined && matchedAuth.mode === 'read' && !inDeskOrOwn) {
        return formatThreePartRefusal({
          reason: `授权目录 "${matchedAuth.raw}" 为只读权限（mode: read），禁止写入或修改。`,
          impact: `工具 ${toolName} 对 "${rawPath}" 的写入已被阻断。`,
          howToFix: '请将交付物写入干净工作台 deliverables/，或请主人在面板将该目录升级为 read-write。',
        })
      }
      // Also enforce 200-line / 25 KB cap symmetrically on write AND edit for MEMORY.md!
      const capError = checkMemoryToolMutationSync(canonical, toolName, args)
      if (capError !== undefined) return capError
    }
  }

  return undefined
}
