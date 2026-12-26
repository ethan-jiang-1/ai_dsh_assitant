/**
 * Unit tests for Wave 4 maintenance levers:
 * - `tools/maintenance/live-probe.ts` (`pnpm probe:live`): multi-frame `.jsonl.zstd` decoding,
 *   event/section/tool inspection, and session directory diffing.
 * - `tools/maintenance/backlog-open-bug.ts` (`pnpm backlog:open-bug`): closed-set validation,
 *   read-only ledger watermark enforcement, exclusive `wx` creation, and atomic `bugs/README.md` update.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { openBugCard } from '../../tools/maintenance/backlog-open-bug.ts'
import { decodeSessionLog, diffSessionDirs, inspectSessionJsonl } from '../../tools/maintenance/live-probe.ts'

const temps: string[] = []
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('tools/maintenance/live-probe.ts', () => {
  it('decodes multi-frame .jsonl.zstd logs and extracts prompt sections, event counts, and tool calls', () => {
    const dir = tempDir('live-probe-')
    const frame1 = zstdCompressSync(Buffer.from(
      `${JSON.stringify({
        type: 'system/message',
        data: { message: { content: [{ type: 'text', text: '# Identity\nBe concise.\n## Cabinet\nFour advisors.\n' }] } },
      })}\n`,
      'utf8',
    ))
    const frame2 = zstdCompressSync(Buffer.from([
      JSON.stringify({
        type: 'assistant/message',
        data: {
          message: {
            content: [
              { type: 'tool-call', name: 'kb_search' },
              { type: 'text', text: 'Answer from resident prompt.' },
            ],
          },
        },
      }),
      JSON.stringify({ type: 'tool/result', data: { isError: true } }),
    ].join('\n') + '\n', 'utf8'))

    const zstdPath = join(dir, 'session.v4.jsonl.zstd')
    writeFileSync(zstdPath, Buffer.concat([frame1, frame2]))

    const unpacked = decodeSessionLog(zstdPath)
    const report = inspectSessionJsonl(unpacked, zstdPath)
    expect(report.totalEvents).toBe(3)
    expect(report.eventCounts['system/message']).toBe(1)
    expect(report.eventCounts['assistant/message']).toBe(1)
    expect(report.eventCounts['tool/result']).toBe(1)
    expect(report.systemPromptSections.map(s => s.heading)).toEqual(['# Identity', '## Cabinet'])
    expect(report.toolCalls).toEqual(['kb_search'])
    expect(report.toolErrors).toBe(1)
    expect(report.assistantPreview).toBe('Answer from resident prompt.')
  })

  it('diffs session directories deterministically regardless of mtime', () => {
    expect(diffSessionDirs(['/a/s1', '/a/s2'], ['/a/s2', '/a/s3', '/a/s1'])).toEqual(['/a/s3'])
  })
})

describe('tools/maintenance/backlog-open-bug.ts', () => {
  function seedFakeBacklog(nextId = 1100, ledgerMax = 1099): string {
    const root = tempDir('open-bug-')
    mkdirSync(join(root, '_backlog', 'bugs'), { recursive: true })
    mkdirSync(join(root, '_backlog', 'ledgers'), { recursive: true })
    mkdirSync(join(root, '_backlog', '_archive', 'fixed_bugs'), { recursive: true })
    mkdirSync(join(root, '_backlog', '_archive', 'suspended_bugs'), { recursive: true })
    writeFileSync(
      join(root, '_backlog', 'ledgers', 'mistake-classes.md'),
      '| 编号 | 类别 | 判据 | 代表卡 | 历史计数 | 熔断线 |\n|---|---|---|---|---|---|\n| M4 | 损坏静默回落 | 判据 | BUG-1 | 10 | 3 |\n| M8 | 双投影 | 判据 | BUG-2 | 5 | 3 |\n',
      'utf8',
    )
    writeFileSync(
      join(root, '_backlog', '_archive', 'ledger.json'),
      JSON.stringify({
        version: 1,
        watermark: { maxPrunedBugId: ledgerMax },
        epochs: [],
      }),
      'utf8',
    )
    writeFileSync(
      join(root, '_backlog', 'bugs', 'README.md'),
      `# bugs\n\n**下一个缺陷号**：已分配到 BUG-${String(nextId - 1)}，Next BUG ID = ${String(nextId)}。\n\n## 活跃清单\n\n| 卡 | 严重级 | 来源 | 状态 | 一句话 |\n|---|---|---|---|---|\n`,
      'utf8',
    )
    return root
  }

  it('allocates Next BUG ID, writes a compliant card, and updates README atomically', () => {
    const root = seedFakeBacklog(1100, 1099)
    const dry = openBugCard({
      repoRoot: root,
      severity: 'P1',
      source: 'audit',
      classes: ['M4', 'M8'],
      slug: 'sample-gap',
      title: '样例边界缺口',
      date: '2026-12-26',
      dryRun: true,
    })
    expect(dry.bugId).toBe('BUG-1100')
    expect(existsSync(dry.filePath)).toBe(false)

    const created = openBugCard({
      repoRoot: root,
      severity: 'P1',
      source: 'audit',
      classes: ['M4', 'M8'],
      slug: 'sample-gap',
      title: '样例边界缺口',
      date: '2026-12-26',
    })
    expect(created.bugId).toBe('BUG-1100')
    expect(existsSync(created.filePath)).toBe(true)
    const card = readFileSync(created.filePath, 'utf8')
    expect(card).toContain('status: 排查中')
    expect(card).toContain('classes: [M4, M8]')
    const readme = readFileSync(join(root, '_backlog', 'bugs', 'README.md'), 'utf8')
    expect(readme).toContain('已分配到 BUG-1100，Next BUG ID = 1101。')
    expect(readme).toContain('| [BUG-1100](BUG-1100-sample-gap.md) | P1 | audit | 排查中 | 样例边界缺口 |')
  })

  it('rejects unknown mistake classes, bad severity, and stale Next BUG ID behind ledger watermark', () => {
    const root = seedFakeBacklog(1100, 1099)
    expect(() => openBugCard({
      repoRoot: root,
      severity: 'P1',
      source: 'audit',
      classes: ['M99'],
      slug: 'bad-class',
      title: '非法类别',
    })).toThrow(/unknown mistake class/u)

    expect(() => openBugCard({
      repoRoot: root,
      severity: 'P3' as never,
      source: 'audit',
      classes: ['M4'],
      slug: 'bad-sev',
      title: '非法级别',
    })).toThrow(/invalid severity/u)

    const staleRoot = seedFakeBacklog(1050, 1099)
    expect(() => openBugCard({
      repoRoot: staleRoot,
      severity: 'P2',
      source: 'contract',
      classes: ['M4'],
      slug: 'behind-watermark',
      title: '水位倒退',
    })).toThrow(/not greater than max/u)
  })
})
