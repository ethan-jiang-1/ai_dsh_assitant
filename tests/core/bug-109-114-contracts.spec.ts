/**
 * BUG-109/110/111/112/114 pure-domain regressions: delivery-contract parsing, tool-path
 * normalization, pending-decision extraction, deliverable conclusion ranking, memory provenance
 * honesty, and routine trigger records. Zero I/O on the DSH side — every assertion is a pure
 * function contract, so a failure here localizes to the domain kernel, never to a mock.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  classifyDeliverableText,
  classifyDeliverableTexts,
  collectDeliverableDirs,
  composeMemoryBullet,
  extractPendingItems,
  findConflictingLine,
  findProposalForLine,
  loadMatters,
  loadRoutines,
  mergePendingItems,
  parseCommitmentsMarkdown,
  resolveDeliveredStatus,
  summarizeDeliverableConclusion,
  toDeskDeliverableDir,
  type MemoryProposalRecord,
} from '../../packages/cabinet-core/src/index.ts'

const DESK = '/tmp/cabinet/desk'

describe('BUG-109 delivery contract', () => {
  it('classifies explicit state lines and prefers the most conservative declaration', () => {
    expect(classifyDeliverableText('# 方案\n\n状态：draft（待主人拍板）\n正文')).toBe('review')
    expect(classifyDeliverableText('Status: for review\n草案')).toBe('review')
    expect(classifyDeliverableText('# 定稿\n\n状态：confirmed\n')).toBe('confirmed')
    expect(classifyDeliverableText('# 纯正文，没有状态声明\n')).toBeUndefined()
    // A draft anywhere in the bundle keeps the whole bundle non-final.
    expect(classifyDeliverableTexts(['# A\n状态：confirmed', '# B\n状态：draft'])).toBe('draft')
    expect(classifyDeliverableTexts(['# A\n状态：confirmed'])).toBe('confirmed')
    expect(classifyDeliverableTexts(['# A\n无声明'])).toBeUndefined()
  })

  it('maps files + contract state to exactly one matter status', () => {
    expect(resolveDeliveredStatus(false, undefined)).toBe('turned')
    expect(resolveDeliveredStatus(false, undefined, 'turned')).toBe('turned')
    // BUG-216: explicit deliverable-free final delivery stays delivered unless a draft/review contract contradicts it
    expect(resolveDeliveredStatus(false, undefined, 'delivered')).toBe('delivered')
    expect(resolveDeliveredStatus(false, 'confirmed', 'delivered')).toBe('delivered')
    expect(resolveDeliveredStatus(false, 'draft', 'delivered')).toBe('turned')
    expect(resolveDeliveredStatus(true, undefined)).toBe('delivered')
    expect(resolveDeliveredStatus(true, 'confirmed')).toBe('delivered')
    expect(resolveDeliveredStatus(true, 'draft')).toBe('pending_confirm')
    expect(resolveDeliveredStatus(true, 'review')).toBe('pending_confirm')
  })

  it('normalizes tool paths to desk-relative deliverables dirs and rejects escapes', () => {
    expect(toDeskDeliverableDir('deliverables/2026-12-01-party/01-plan.md', DESK)).toBe('deliverables/2026-12-01-party')
    expect(toDeskDeliverableDir(`${DESK}/deliverables/2026-12-01-ops/README.md`, DESK)).toBe('deliverables/2026-12-01-ops')
    expect(toDeskDeliverableDir('/other/desk/deliverables/x/a.md', DESK)).toBeUndefined()
    expect(toDeskDeliverableDir('deliverables/../secret', DESK)).toBeUndefined()
    expect(toDeskDeliverableDir('notes/plain.md', DESK)).toBeUndefined()
    // BUG-436: a glob names many bundles, never one; it must not bake into deliverableDirs.
    expect(toDeskDeliverableDir('deliverables/**', DESK)).toBeUndefined()
    expect(toDeskDeliverableDir('deliverables/*', DESK)).toBeUndefined()
    expect(toDeskDeliverableDir('deliverables/[a]', DESK)).toBeUndefined()
    expect(toDeskDeliverableDir('deliverables/{a,b}', DESK)).toBeUndefined()
    expect(collectDeliverableDirs({ files: [{ path: `${DESK}/deliverables/**` }, `${DESK}/deliverables/2026-12-01-real/a.md`] }, DESK)).toEqual(['deliverables/2026-12-01-real'])

    // BUG-296 & BUG-361: bold status key, word boundary on draft/review, and negated/historical draft prose
    expect(classifyDeliverableText('- **状态**：已定稿\n\n## Q3 Business Review\nOK.')).toBe('confirmed')
    expect(classifyDeliverableText('# Bank Overdraft Report\n\nLedger figures.')).toBeUndefined()
    expect(classifyDeliverableText('状态：draft (preview)')).toBe('draft')
    expect(classifyDeliverableText('# 交付\n\n- 版本状态：已定稿（非 draft 草稿，正式 confirmed）')).toBe('confirmed')
    expect(classifyDeliverableText('# 交付\n\n本文档已从 draft 阶段升级为定稿，状态：confirmed。')).toBe('confirmed')
  })

  it('collects dirs out of nested tool arguments (present files, write paths)', () => {
    const args = {
      files: [
        { path: `${DESK}/deliverables/2026-12-01-party/01-plan.md`, description: '主方案' },
        { path: `${DESK}/deliverables/2026-12-01-party/02-list.md` },
      ],
      unrelated: 'notes/scratch.md',
    }
    expect(collectDeliverableDirs(args, DESK)).toEqual(['deliverables/2026-12-01-party'])
  })
})

describe('BUG-110 pending decisions', () => {
  const readme = [
    '# 销售团队外出 Party 方案',
    '',
    '## 需要你拍板的三件事',
    '',
    '- 预算档位：A 档 8,000 / B 档 15,000 / C 档 22,000',
    '- 参加人数上限',
    '',
    '## 待回填',
    '',
    '- 具体出发日期',
    '',
    '## 附录',
    '',
    '- 这个列表不属于待办',
  ].join('\n')

  it('extracts decisions and backfills, and stops at the next top-level section', () => {
    const items = extractPendingItems([readme])
    expect(items.map(item => item.label)).toEqual([
      '预算档位：A 档 8,000 / B 档 15,000 / C 档 22,000',
      '参加人数上限',
      '具体出发日期',
    ])
    // BUG-426: ids are stable label hashes, never positional (`pi-1` collided across extraction passes).
    expect(items[0]?.id).toMatch(/^pi-[0-9a-f]{8}$/)
    expect(items.every(item => item.source === 'deliverable')).toBe(true)
  })

  it('falls back to an inline「N 项」sentence and merges without resurrecting resolved rows', () => {
    const inline = extractPendingItems([undefined, '方案已出，但还有 3 项待主人拍板。'])
    expect(inline).toHaveLength(1)
    expect(inline[0]?.source).toBe('reply')

    const previous = [{ id: 'pi-9', label: '参加人数上限', source: 'deliverable' }]
    expect(mergePendingItems(previous, extractPendingItems([readme]), false).find(item => item.label === '参加人数上限')?.id).toBe('pi-9')
    expect(mergePendingItems(previous, extractPendingItems([readme]), true)).toEqual([])

    // BUG-297: ignore fenced code blocks and completed `- [x]` checkboxes
    const fencedAndChecked = [
      '```md',
      '## 待主人拍板',
      '- 示例待办（代码块内）',
      '```',
      '',
      '## 待确认事项',
      '- [x] 已确认事项',
      '- [ ] 待决定事项',
    ].join('\n')
    expect(extractPendingItems([fencedAndChecked]).map(i => i.label)).toEqual(['待决定事项'])
  })
})

describe('BUG-111 deliverable conclusion + BUG-114 overdue commitments', () => {
  it('prefers the conclusion section over the first line', () => {
    const doc = [
      '# 采购方案',
      '',
      '本文件按流程整理。',
      '',
      '## 结论与建议',
      '',
      '推荐 B 档预算 15,000 元，覆盖 40 人且留出 10% 弹性。',
    ].join('\n')
    expect(summarizeDeliverableConclusion(doc)).toBe('推荐 B 档预算 15,000 元，覆盖 40 人且留出 10% 弹性。')
    expect(summarizeDeliverableConclusion('# 只有标题\n\n没有结论段。')).toBeUndefined()
    // A bolded one-liner under a conclusion heading IS the conclusion, not a new section title
    // (BUG-125 rehydration: live bundles bold their verdict).
    expect(summarizeDeliverableConclusion('## 1. 结论（先给判断）\n\n**有条件批准：先批小额，大额分期。**\n\n三条理由：')).toBe('有条件批准：先批小额，大额分期。')
    // A metadata blockquote above the conclusion is not the conclusion (BUG-125 rehydration).
    expect(summarizeDeliverableConclusion('## 结论\n\n> 版本 v1.0 · 状态：draft\n\n建议采用 B 档预算。')).toBe('建议采用 B 档预算。')
  })

  it('parses overdue open commitments only', () => {
    const past = new Date(Date.now() - 86_400_000).toISOString()
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const markdown = [
      '# 承诺与待办账本（Commitments）',
      `- [ ] \`cm-1\` 给研发加预算 <!-- session=s1 | turn=2 | quote=给他们高兴一下 | due=${past} | created=${past} | updated=${past} -->`,
      `- [ ] \`cm-2\` 下周复盘 <!-- session=s1 | turn=3 | quote=下周再说 | due=${future} | created=${past} | updated=${past} -->`,
      `- [x] \`cm-3\` 已办事项 <!-- session=s1 | turn=4 | quote=办完了 | due=${past} | created=${past} | updated=${past} -->`,
    ].join('\n')
    const entries = parseCommitmentsMarkdown(markdown)
    expect(entries).toHaveLength(3)
    const openOverdue = entries.filter(entry => entry.status === 'open' && entry.dueAt !== undefined && Date.parse(entry.dueAt) < Date.now())
    expect(openOverdue.map(entry => entry.id)).toEqual(['cm-1'])
  })
})

describe('BUG-112 memory provenance honesty', () => {
  it('marks assistant generalisations inside the written line', () => {
    const line = composeMemoryBullet({
      bullet: '**研发团队定位**：研发是核心生力军，投入优先考虑士气',
      sourceQuote: '研发是生力军，一定要让他们高兴',
      synthesis: '预算纪律仍要守，用先给态度+替代路径的方式处理',
    })
    expect(line).toContain('原话：「研发是生力军，一定要让他们高兴」')
    expect(line).toContain('引申：预算纪律仍要守')
    expect(composeMemoryBullet({ bullet: '**称呼**：叫我老板' })).toBe('**称呼**：叫我老板')
  })

  it('detects a same-heading standing rule that would otherwise be overwritten', () => {
    const existing = '- **沟通偏好**：先给结论，再给三条依据\n'
    expect(findConflictingLine(existing, '**沟通偏好**：先给背景，再给结论')).toBe('**沟通偏好**：先给结论，再给三条依据')
    expect(findConflictingLine(existing, '**沟通偏好**：先给结论，再给三条依据')).toBeUndefined()
    expect(findConflictingLine(existing, '**会议偏好**：站着开')).toBeUndefined()
  })

  it('resolves the provenance record behind a rendered line', () => {
    const records = [
      { id: 'mp-1', targetFile: 'USER.md', bullet: '**研发团队定位**：研发是核心生力军', origin: 'model-synthesis', untrustedContext: false, status: 'applied', createdAt: '2026-12-01T00:00:00Z', sessionId: 'sess-1', sourceQuote: '研发是生力军' },
      { id: 'mp-2', targetFile: 'USER.md', bullet: '**称呼**：叫我老板', origin: 'user-explicit', untrustedContext: false, status: 'applied', createdAt: '2026-12-01T00:01:00Z', sessionId: 'sess-1' },
    ] as readonly MemoryProposalRecord[]
    expect(findProposalForLine(records, '- **研发团队定位**：研发是核心生力军 ｜ 原话：「研发是生力军」')?.id).toBe('mp-1')
    expect(findProposalForLine(records, '- **称呼**：叫我老板')?.origin).toBe('user-explicit')
    expect(findProposalForLine(records, '- 手动加的一条')).toBeUndefined()
    // BUG-416: cross-file targetFile and arbitrary non-provenance prefix matches are excluded
    expect(findProposalForLine(records, '- **称呼**：叫我老板', 'shared/MEMORY.md')).toBeUndefined()
    expect(findProposalForLine(records, '- **称呼**：叫我老板', 'USER.md')?.id).toBe('mp-2')
    expect(findProposalForLine(records, '- **称呼**：叫我老板但不是这个意思')).toBeUndefined()
  })
})

describe('BUG-114 routine trigger provenance', () => {
  it('loads legacy routines without a trigger record and keeps a structured reason', () => {
    const dir = join(DESK, '..', 'cabinet-routine-test')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const legacy = [{ id: 'inbox-finance-check', title: '桌台表格离线核验', trigger: 'desk-inbox', triggerLabel: '收件箱新文件', prompt: '核验', enabled: true }]
    writeFileSync(join(dir, 'shared', 'routines.json'), JSON.stringify(legacy), 'utf8')
    const loadedLegacy = loadRoutines(dir)
    expect(loadedLegacy.kind).toBe('ok')
    expect(loadedLegacy.kind === 'ok' ? loadedLegacy.value[0]?.lastTrigger : undefined).toBeUndefined()

    const withTrigger = [{ ...legacy[0], lastTrigger: { kind: 'desk-inbox', reason: '手动试跑（收件箱当前为空）', at: '2026-12-01T00:35:50.000Z' } }]
    writeFileSync(join(dir, 'shared', 'routines.json'), JSON.stringify(withTrigger), 'utf8')
    const loaded = loadRoutines(dir)
    expect(loaded.kind === 'ok' ? loaded.value[0]?.lastTrigger?.reason : undefined).toBe('手动试跑（收件箱当前为空）')
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('BUG-425/426/434/435 pending-item lifecycle', () => {
  it('BUG-425: merge is a union — unanswered siblings survive a partial answer', () => {
    const previous = [
      { id: 'pi-a', label: '预算档位：A / B', source: 'deliverable' },
      { id: 'pi-b', label: '参加人数上限', source: 'deliverable' },
      { id: 'pi-c', label: '具体出发日期', source: 'deliverable' },
    ]
    const merged = mergePendingItems(previous, [previous[0]!], false)
    expect(merged.map(item => item.label)).toEqual(['预算档位：A / B', '参加人数上限', '具体出发日期'])
    expect(merged.map(item => item.id)).toEqual(['pi-a', 'pi-b', 'pi-c'])
    // No new extraction and no confirmation must keep every row (the BUG-425 reconcile path).
    expect(mergePendingItems(previous, [], false).map(item => item.label)).toEqual(previous.map(item => item.label))
    expect(mergePendingItems(previous, [], true)).toEqual([])
  })

  it('BUG-426: different labels never share an id; same label keeps its id across passes', () => {
    const doc = ['## 需要你拍板', '', '- 口径冲突提示：shared/MEMORY.md 另有旧口径', '- T4 会所是否自带桌椅音响'].join('\n')
    const first = extractPendingItems([doc])
    expect(first).toHaveLength(2)
    expect(new Set(first.map(item => item.id)).size).toBe(first.length)
    const second = extractPendingItems([doc])
    expect(second.map(item => item.id)).toEqual(first.map(item => item.id))
    // A duplicate id from a previous pass is repaired, not duplicated.
    const repaired = mergePendingItems(
      [{ id: 'pi-4', label: '旧口径 A', source: 'deliverable' }, { id: 'pi-4', label: '旧口径 B', source: 'deliverable' }],
      [],
      false,
    )
    expect(repaired).toHaveLength(2)
    expect(new Set(repaired.map(item => item.id)).size).toBe(2)
  })

  it('BUG-426: loading matters.json repairs duplicate ids and duplicate labels without dropping rows', () => {
    const dir = join(DESK, '..', 'cabinet-pending-dedupe')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const base = { matterId: 'mtr-1', title: '待拍板修复', originSessionId: 'sess-1', sessionId: 'sess-2', status: 'pending_confirm', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', linkedDispatchIds: [], deliverableDirs: [] }
    writeFileSync(join(dir, 'shared', 'matters.json'), JSON.stringify([
      { ...base, pendingItems: [
        { id: 'pi-4', label: '口径冲突提示：旧口径 A', source: 'deliverable' },
        { id: 'pi-4', label: '状态：for review（草案）', source: 'deliverable' },
        { id: 'pi-5', label: '口径冲突提示：旧口径 A', source: 'deliverable' },
      ] },
    ]), 'utf8')
    const loaded = loadMatters(dir)
    expect(loaded.kind).toBe('ok')
    const items = loaded.kind === 'ok' ? (loaded.value[0]?.pendingItems ?? []) : []
    expect(items).toHaveLength(2)
    expect(new Set(items.map(item => item.id)).size).toBe(2)
    rmSync(dir, { recursive: true, force: true })
  })

  it('BUG-434: metadata, blockquotes and process notes never become decisions', () => {
    const doc = [
      '# 方案',
      '',
      '## 需要你拍板',
      '',
      '- 状态：for review（草案可执行，数字待回填）',
      '- 状态：delivered（可直接照买）',
      '- > 2026-12-03 · 状态：for review（待主人拍板 3 项后转 final）',
      '- 口径纪律：本文所有比例、年限、席位、权重都是谈判设计参数',
      '- 三项拍板后，本文件转 final',
      '- 已知的口径折衷：①档的「可省」若全砍可降到 4,043 元',
      '- 预算档位：A 档 / B 档',
      '- 参加人数上限',
      '- 具体出发日期',
      '- T4 会所是否自带桌椅音响（D-30）',
    ].join('\n')
    expect(extractPendingItems([doc]).map(item => item.label)).toEqual([
      '预算档位：A 档 / B 档',
      '参加人数上限',
      '具体出发日期',
      'T4 会所是否自带桌椅音响（D-30）',
    ])
  })

  it('BUG-435: long decision labels keep their options instead of being cut at 90 chars', () => {
    const long = '待主人/太太回填：T1 最终人数与素食数（D-10）、T2 会所档期与明火许可（D-30 递交后 3–7 个工作日）、T3 押金金额（D-21）、T4 会所是否自带桌椅音响（D-30）、T5 惊喜元素、T6 时间安排'
    const items = extractPendingItems([`## 需要你拍板\n\n- ${long}`])
    expect(items).toHaveLength(1)
    expect(items[0]!.label).toBe(long)
    expect(items[0]!.label.length).toBeGreaterThan(90)
    expect(items[0]!.label.endsWith('…')).toBe(false)
  })
})
