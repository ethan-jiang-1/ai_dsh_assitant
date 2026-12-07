/**
 * Isolated dirty-state seeder & pure DOM-tripwire evaluators for `probes/cdp/webui-ux-walk.mjs --dirty-seed`.
 *
 * Why this exists: walking a clean/empty dev home misses the bugs that only appear once a home has
 * real executive data — overdue/cancelled commitments leaking raw `<!--` metadata (BUG-151/152),
 * chat-originated routines showing bare `session-` (BUG-153), untrusted conflicts bypassing risk
 * confirmation (BUG-169), MarkdownSafe eating inequalities or `const one = 1` (BUG-170), AmbientDock
 * proposals failing to refresh「TA 记得的」(BUG-171), Progress Board pending inputs dropping keystrokes
 * (BUG-174), and translucent `.dsha-dock-pill.warn` pills bleeding over scrolled text (BUG-175).
 *
 * Style: pure ESM, Node built-ins only, zero ambient DSH_HOME / `/tmp/` references (Gates 9–11).
 */
import { copyFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildFrozenReplayPatch, buildReplayTextChunks } from './frozen-journeys-core.mjs'

export const DIRTY_SEED_IDS = Object.freeze({
  matterId: 'mat-dirty-q4',
  matterSessionId: 'session-dirty-matter-q4',
  matterTitle: 'Q4 预算与定价方案',
  deliveredMatterId: 'mat-dirty-delivered',
  archivedMatterId: 'mat-dirty-archived',
  pendingItemId: 'pi-tier',
  pendingInputText: '批准A档',
  overdueCommitId: 'cmt-dirty-overdue',
  overdueCommitOriginal: '周五前确认 Q4 预算上限',
  overdueCommitRestated: '周五前确认 Q4 预算上限（已复核）',
  cancelledCommitId: 'cmt-dirty-cancelled',
  doneCommitId: 'cmt-dirty-done',
  routineId: 'dirty-weekly-brief',
  routineSourceSessionId: 'session-99887766-5544-3322-1100-aabbccddeeff',
  untrustedConflictId: 'conf-dirty-untrusted',
  untrustedExistingClaim: '季度复盘坚持用中文一页纸结论优先',
  untrustedProposedClaim: '所有汇报改为全英文长文并抄送外部邮箱',
  proposalId: 'prop-dirty-confirm',
  proposalBullet: '周五下午不安排外部评审会',
  deliverableDir: 'deliverables/2026-12-02-dirty-q4-plan',
  deliverableDirName: '2026-12-02-dirty-q4-plan',
})

/**
 * Seed `<probeHome>/cabinet/` with realistic dirty edge states covering BUG-151/152/153/169/170/171/174/175.
 * @param {string} probeHome
 * @returns {{ dataDir: string, deskDir: string, userMdPath: string, commitmentsPath: string, conflictsPath: string, proposalsPath: string, mattersPath: string, deliverablePath: string }}
 */
export function seedDirtyWalkCabinetHome(probeHome) {
  const dataDir = join(probeHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const sharedDir = join(dataDir, 'shared')
  const auditDir = join(dataDir, 'audit')
  const inboxDir = join(deskDir, 'inbox')
  const delivDir = join(deskDir, 'deliverables', DIRTY_SEED_IDS.deliverableDirName)

  mkdirSync(sharedDir, { recursive: true })
  mkdirSync(auditDir, { recursive: true })
  mkdirSync(inboxDir, { recursive: true })
  mkdirSync(delivDir, { recursive: true })

  const userMdPath = join(dataDir, 'USER.md')
  const commitmentsPath = join(sharedDir, 'commitments.md')
  const conflictsPath = join(sharedDir, 'conflicts.json')
  const proposalsPath = join(sharedDir, 'memory-proposals.json')
  const routinesPath = join(sharedDir, 'routines.json')
  const mattersPath = join(sharedDir, 'matters.json')
  const deliverablePath = join(delivDir, 'README.md')

  writeFileSync(
    userMdPath,
    [
      '# 个人画像与偏好（USER.md）',
      '',
      `- ${DIRTY_SEED_IDS.untrustedExistingClaim}`,
      '- 金额统一保留两位小数并标注币种与单位',
      '',
    ].join('\n'),
    'utf8',
  )

  writeFileSync(
    join(sharedDir, 'MEMORY.md'),
    [
      '# 跨幕僚共享背景（MEMORY.md）',
      '',
      '- Q4 核心指标以毛利率不低于 15% 为底线',
      '',
    ].join('\n'),
    'utf8',
  )

  writeFileSync(
    commitmentsPath,
    [
      '# 承诺与待办账本（Commitments）',
      '',
      '> 每条记录附带原话片段与来源会话锚点；取消采用软删除（`[-]`）保留历史痕迹。',
      '',
      `- [ ] \`${DIRTY_SEED_IDS.overdueCommitId}\` ${DIRTY_SEED_IDS.overdueCommitOriginal} <!-- session=${DIRTY_SEED_IDS.routineSourceSessionId} | turn=2 | quote=周五前一定把Q4预算上限拍板 | due=2026-11-20T00:00:00.000Z | created=2026-11-18T09:00:00.000Z | updated=2026-11-18T09:00:00.000Z | dedupe=dirty00000000001 -->`,
      `- [-] \`${DIRTY_SEED_IDS.cancelledCommitId}\` 已作废的旧供应商比价 <!-- session=${DIRTY_SEED_IDS.routineSourceSessionId} | turn=3 | quote=旧供应商比价先取消 | due=2026-11-19T00:00:00.000Z | created=2026-11-17T09:00:00.000Z | updated=2026-11-18T10:00:00.000Z | dedupe=dirty00000000002 -->`,
      `- [x] \`${DIRTY_SEED_IDS.doneCommitId}\` 完成法务标准合同模板复核 <!-- session=${DIRTY_SEED_IDS.routineSourceSessionId} | turn=4 | quote=法务模板已经复核完毕 | created=2026-11-16T09:00:00.000Z | updated=2026-11-17T10:00:00.000Z | dedupe=dirty00000000003 -->`,
      '',
    ].join('\n'),
    'utf8',
  )

  writeFileSync(
    routinesPath,
    `${JSON.stringify([
      {
        id: DIRTY_SEED_IDS.routineId,
        title: '周一晨会进展汇编',
        description: '汇总上周各专事结论、待拍板事项与核心风险。',
        trigger: 'manual',
        triggerLabel: '手动试跑',
        prompt: '请汇总当前所有活跃专事的最新结论与待拍板事项。',
        enabled: true,
        sourceSessionId: DIRTY_SEED_IDS.routineSourceSessionId,
        sourceQuote: '以后每周一早上帮我拉一份上周进展摘要',
        lastRunAt: '2026-12-01T09:00:00.000Z',
        lastStatus: 'ok',
        lastSummary: '已汇总 3 件专事与 1 项待拍板决策',
        lastTrigger: {
          kind: 'manual',
          reason: '手动试跑：验证来源会话标签渲染',
          at: '2026-12-01T09:00:00.000Z',
        },
      },
    ], null, 2)}\n`,
    'utf8',
  )

  writeFileSync(
    conflictsPath,
    `${JSON.stringify([
      {
        id: DIRTY_SEED_IDS.untrustedConflictId,
        targetFile: 'USER.md',
        existingClaim: DIRTY_SEED_IDS.untrustedExistingClaim,
        proposedClaim: DIRTY_SEED_IDS.untrustedProposedClaim,
        sourceSessionId: DIRTY_SEED_IDS.routineSourceSessionId,
        untrusted: true,
        detectedAt: '2026-12-02T08:00:00.000Z',
        status: 'pending',
      },
    ], null, 2)}\n`,
    'utf8',
  )

  writeFileSync(
    proposalsPath,
    `${JSON.stringify([
      {
        id: DIRTY_SEED_IDS.proposalId,
        targetFile: 'USER.md',
        bullet: DIRTY_SEED_IDS.proposalBullet,
        origin: 'user-explicit',
        untrustedContext: false,
        status: 'pending',
        createdAt: '2026-12-02T08:10:00.000Z',
        sessionId: DIRTY_SEED_IDS.routineSourceSessionId,
        sourceQuote: `记住：${DIRTY_SEED_IDS.proposalBullet}`,
      },
    ], null, 2)}\n`,
    'utf8',
  )

  writeFileSync(
    mattersPath,
    `${JSON.stringify([
      {
        matterId: DIRTY_SEED_IDS.matterId,
        title: DIRTY_SEED_IDS.matterTitle,
        summary: 'Q4 预算方案已形成待确认草稿，等待主理人锁定定价档位。',
        originSessionId: 'session-dirty-lobby',
        sessionId: DIRTY_SEED_IDS.matterSessionId,
        status: 'pending_confirm',
        createdAt: '2026-12-01T08:00:00.000Z',
        updatedAt: '2026-12-02T09:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [DIRTY_SEED_IDS.deliverableDir],
        deliverableState: 'review',
        pendingItems: [
          {
            id: DIRTY_SEED_IDS.pendingItemId,
            label: '是否锁定 A 档定价上限',
            source: 'deliverable',
          },
        ],
        lastReplyAt: '2026-12-02T09:00:00.000Z',
      },
      {
        matterId: DIRTY_SEED_IDS.deliveredMatterId,
        title: '华东渠道返点复盘',
        summary: '已交付正式复盘纪要。',
        originSessionId: 'session-dirty-lobby',
        sessionId: 'session-dirty-matter-delivered',
        status: 'delivered',
        createdAt: '2026-11-28T08:00:00.000Z',
        updatedAt: '2026-11-29T09:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [],
        deliverableState: 'confirmed',
      },
      {
        matterId: DIRTY_SEED_IDS.archivedMatterId,
        title: 'Q3 供应商续约归档',
        summary: '已归档的历史专事。',
        originSessionId: 'session-dirty-lobby',
        sessionId: 'session-dirty-matter-archived',
        status: 'archived',
        createdAt: '2026-11-10T08:00:00.000Z',
        updatedAt: '2026-11-15T09:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [],
        deliverableState: 'confirmed',
      },
    ], null, 2)}\n`,
    'utf8',
  )

  writeFileSync(
    join(inboxDir, 'dirty-q4.csv'),
    [
      'item,revenue,cost,margin',
      'A档套餐,100000,72000,0.28',
      'B档套餐,80000,64000,0.20',
      '',
    ].join('\n'),
    'utf8',
  )

  writeFileSync(
    deliverablePath,
    [
      `# ${DIRTY_SEED_IDS.matterTitle}`,
      '',
      '> 状态：待确认（review）',
      '',
      '## 核心结论',
      '- 建议锁定 A 档定价上限，毛利率守住 `0 < margin && margin > 0.15` 护栏。',
      '- 最终财务口径抄送 <cfo@example.com> 复核。',
      '- A 档收入 100,000 元，成本 72,000 元，毛利率 28.00%（见 `inbox/dirty-q4.csv:L2`）。',
      '- B 档收入 80,000 元，成本 64,000 元，毛利率 20.00%（见 `inbox/dirty-q4.csv:L3`）。',
      '',
      '## 边界与校验脚本',
      '- 核心校验逻辑保留以下脚本片段，确保渲染器不吞关键字：',
      '',
      '```ts',
      'const one = 1',
      'const online = true',
      'const map = new Map<string, number>()',
      'if (0 < margin && margin > 0.15) map.set("ok", one)',
      '```',
      '',
      '## 待确认事项',
      '- [ ] 是否锁定 A 档定价上限',
      '',
    ].join('\n'),
    'utf8',
  )

  writeFileSync(
    join(delivDir, 'verify.json'),
    `${JSON.stringify({
      generatedAt: '2026-12-02T08:50:00.000Z',
      header: 'Q4 预算核验通过（2/2 项一致）',
      rows: [
        {
          id: 'f1',
          label: 'A 档毛利率',
          expression: '(100000 - 72000) / 100000',
          expected: 0.28,
          actual: 0.28,
          passed: true,
          citation: 'inbox/dirty-q4.csv#L2',
        },
        {
          id: 'f2',
          label: 'B 档毛利率',
          expression: '(80000 - 64000) / 80000',
          expected: 0.2,
          actual: 0.2,
          passed: true,
          citation: 'inbox/dirty-q4.csv#L3',
        },
      ],
    }, null, 2)}\n`,
    'utf8',
  )

  writeFileSync(
    join(auditDir, 'ifc-approvals.jsonl'),
    `${[
      JSON.stringify({
        timestamp: '2026-12-02T08:40:00.000Z',
        kind: 'write-budget-ask',
        seatId: 'finance',
        sessionId: DIRTY_SEED_IDS.matterSessionId,
        toolName: 'cabinet_calc',
        outcome: 'allowed-clean-query',
        detail: 'Deterministic offline margin verification passed across A/B tiers',
      }),
      JSON.stringify({
        timestamp: '2026-12-02T08:45:00.000Z',
        kind: 'hard-deny',
        seatId: 'research',
        sessionId: DIRTY_SEED_IDS.routineSourceSessionId,
        toolName: 'read',
        outcome: 'denied',
        detail: 'Blocked external access to confidential desk directory outside clearance',
      }),
    ].join('\n')}\n`,
    'utf8',
  )

  return {
    dataDir,
    deskDir,
    userMdPath,
    commitmentsPath,
    conflictsPath,
    proposalsPath,
    mattersPath,
    deliverablePath,
  }
}

/**
 * Clone `runtime/harness-home/profiles/dev` into an isolated probeHome (read-only reuse of node_modules)
 * and seed all dirty cabinet states without touching the developer's harness-home.
 * @param {{ repoRoot: string, probeHome: string }} input
 * @returns {{ ok: true, profileDir: string, seeded: ReturnType<typeof seedDirtyWalkCabinetHome>, patchPath?: string } | { ok: false, blockedReason: string }}
 */
export function prepareDirtyWalkHome({ repoRoot, probeHome }) {
  const sourceProfile = join(repoRoot, 'runtime', 'harness-home', 'profiles', 'dev')
  const sourcePkg = join(sourceProfile, 'package.json')
  const sourceNodeModules = join(sourceProfile, 'node_modules')
  if (!existsSync(sourcePkg) || !existsSync(sourceNodeModules)) {
    return {
      ok: false,
      blockedReason: 'missing runtime/harness-home/profiles/dev — run `bash tools/dev/setup.sh` first',
    }
  }

  const profileDir = join(probeHome, 'profiles', 'dev')
  mkdirSync(profileDir, { recursive: true })
  copyFileSync(sourcePkg, join(profileDir, 'package.json'))
  const sourceLock = join(sourceProfile, 'pnpm-lock.yaml')
  if (existsSync(sourceLock)) copyFileSync(sourceLock, join(profileDir, 'pnpm-lock.yaml'))
  const dstModules = join(profileDir, 'node_modules')
  if (!existsSync(dstModules)) symlinkSync(sourceNodeModules, dstModules, 'junction')
  const replayLink = join(sourceNodeModules, '@deepseek-ai', 'dsh-llm-replay')
  const vendorReplay = join(repoRoot, 'vendor', 'dsh', 'packages', 'test-support', 'llm-replay')
  if (!existsSync(replayLink) && existsSync(vendorReplay)) {
    mkdirSync(join(sourceNodeModules, '@deepseek-ai'), { recursive: true })
    symlinkSync(vendorReplay, replayLink, 'junction')
  }

  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n', 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')

  let patchPath = undefined
  if (existsSync(replayLink)) {
    const fixtureDir = join(probeHome, 'fixtures')
    mkdirSync(fixtureDir, { recursive: true })
    const primaryScriptPath = join(fixtureDir, 'dirty-walk-primary.override.json')
    writeFileSync(
      primaryScriptPath,
      `${JSON.stringify([
        {
          kind: 'chunks',
          chunks: buildReplayTextChunks('收到，当前脏态走查会话已就绪，请切换到「进展与成果」或「TA 记得的」查看。'),
        },
      ], null, 2)}\n`,
      'utf8',
    )
    patchPath = join(fixtureDir, 'dirty-walk-patch.json')
    writeFileSync(
      patchPath,
      `${JSON.stringify(buildFrozenReplayPatch({ probeHome, primaryScriptPath, childFiles: [] }), null, 2)}\n`,
      'utf8',
    )
  }

  const seeded = seedDirtyWalkCabinetHome(probeHome)
  return { ok: true, profileDir, seeded, patchPath }
}

/**
 * Extract the alpha channel [0, 1] from a computed CSS `backgroundColor` string.
 * @param {string} color
 * @returns {number}
 */
export function parseCssAlpha(color) {
  const raw = String(color ?? '').trim().toLowerCase()
  if (raw === '' || raw === 'transparent') return 0
  const rgba = /^rgba?\(\s*[\d.]+(?:\s*,\s*|\s+)[\d.]+(?:\s*,\s*|\s+)[\d.]+(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/.exec(raw)
  if (rgba !== null) {
    if (rgba[1] === undefined) return 1
    const n = Number(rgba[1])
    if (!Number.isFinite(n)) return 0
    return rgba[2] === '%' ? n / 100 : n
  }
  const colorFn = /^color\([^/]+(?:\/\s*([\d.]+)(%)?)?\s*\)$/.exec(raw)
  if (colorFn !== null) {
    if (colorFn[1] === undefined) return 1
    const n = Number(colorFn[1])
    if (!Number.isFinite(n)) return 0
    return colorFn[2] === '%' ? n / 100 : n
  }
  return 1
}

/**
 * Evaluate BUG-175 tripwire: every visible warning/error dock pill (`[data-dsha-dock-pill]` with
 * `data-dsha-tone="warn"|"err"` or legacy `.dsha-dock-pill.warn/.err`) must have an opaque
 * computed background (alpha >= 0.99) so scrolled text never bleeds through floating dock banners.
 * @param {Array<{ testId?: string, isDockPill?: boolean, tone?: string, className: string, backgroundColor: string }>} pills
 * @returns {{ ok: boolean, checked: number, translucent: Array<{ testId: string, className: string, backgroundColor: string, alpha: number }> }}
 */
export function evaluateDockPillOpacity(pills) {
  const translucent = []
  let checked = 0
  for (const pill of Array.isArray(pills) ? pills : []) {
    const cls = String(pill.className ?? '')
    const isModularWarnErr = pill.isDockPill === true && (pill.tone === 'warn' || pill.tone === 'err')
    const isLegacyWarnErr = /\bdsha-dock-pill\b/.test(cls) && /\b(warn|err)\b/.test(cls)
    if (!isModularWarnErr && !isLegacyWarnErr) continue
    checked += 1
    const alpha = parseCssAlpha(pill.backgroundColor)
    if (alpha < 0.99) {
      translucent.push({
        testId: String(pill.testId ?? ''),
        className: cls,
        backgroundColor: String(pill.backgroundColor ?? ''),
        alpha: Number(alpha.toFixed(3)),
      })
    }
  }
  return { ok: translucent.length === 0, checked, translucent }
}

/**
 * Evaluate BUG-152 tripwire: visible rendered DOM text must never leak raw HTML metadata comments
 * (`<!--` / `-->`) from `shared/commitments.md` or other storage formats.
 * @param {string} visibleText
 * @returns {{ ok: boolean, samples: string[] }}
 */
export function evaluateRawHtmlCommentLeak(visibleText) {
  const text = String(visibleText ?? '')
  const samples = []
  const re = /<!--|-->/g
  let m
  while ((m = re.exec(text)) !== null && samples.length < 3) {
    samples.push(text.slice(Math.max(0, m.index - 20), m.index + 32).replace(/\n/g, ' '))
  }
  return { ok: samples.length === 0, samples }
}

/**
 * Evaluate BUG-170 tripwire: Right Sidebar Reader (`MarkdownSafe`) must preserve inequalities,
 * angle-bracket emails, and `on*` JS identifiers (`const one = 1`, `const online = true`).
 * @param {string} readerText
 * @returns {{ ok: boolean, missing: string[] }}
 */
export function evaluateReaderFidelity(readerText) {
  const text = String(readerText ?? '')
  const required = [
    '0 < margin && margin > 0.15',
    '<cfo@example.com>',
    'const one = 1',
    'const online = true',
  ]
  const missing = required.filter(needle => !text.includes(needle))
  return { ok: missing.length === 0, missing }
}
