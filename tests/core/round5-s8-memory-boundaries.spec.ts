/**
 * Round-5 S8 memory/growth/dream boundary fixes:
 * 877 dream target lines must be bullets; 878 replaces exact match before substring;
 * 879 active growth projection never truncates pending; 880 corrupt growth-proposals ReadResult;
 * 881 code-point (not UTF-16) counts and truncation.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyMemoryOperation } from '../../packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts'
import {
  applyMemoryBullet,
  composeMemoryBullet,
  createMemoryProposal,
  findReplacementTargetLine,
  normalizeMemoryBullet,
} from '../../packages/dsh-smart-assistant/src/core/brain/proposals.ts'
import { applyConflictClaim } from '../../packages/dsh-smart-assistant/src/core/brain/conflicts.ts'
import {
  allowedGrowthActions,
  loadGrowthProposals,
  saveGrowthProposals,
  selectActiveGrowthProposals,
  type GrowthProposalRecord,
} from '../../packages/dsh-smart-assistant/src/core/growth/proposals.ts'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      const prev = text.charCodeAt(i - 1)
      if (!(prev >= 0xd800 && prev <= 0xdbff)) return true
    }
  }
  return false
}

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'r5-s8-'))
  tempDirs.push(dir)
  return dir
}

describe('Round-5 S8 BUG-877 dream targets must be bullet lines', () => {
  const doc = '# 记忆标题\n\n- 真正的记忆条目\n'

  it('BUG-877 值域: delete 标题不生效', () => {
    const res = applyMemoryOperation(doc, { operation: 'delete', targetLines: ['# 记忆标题'] }, 'USER.md')
    expect(res.ok).toBe(false)
  })

  it('BUG-877 表示: rewrite 标题不生效', () => {
    const res = applyMemoryOperation(doc, { operation: 'rewrite', targetLines: ['# 记忆标题'], bullet: '新条目' }, 'USER.md')
    expect(res.ok).toBe(false)
  })

  it('BUG-877 时序: 合法 bullet 的 delete 仍生效', () => {
    const res = applyMemoryOperation(doc, { operation: 'delete', targetLines: ['真正的记忆条目'] }, 'USER.md')
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.nextText).not.toContain('真正的记忆条目')
      expect(res.nextText).toContain('# 记忆标题')
    }
  })
})

describe('Round-5 S8 BUG-878 replaces exact match before substring', () => {
  const current = '- 2024 年预算口径：100 万\n- 预算口径：100 万\n- 其他\n'

  it('BUG-878 值域: replaces 精确命中的行被覆盖', () => {
    const res = applyMemoryBullet(current, '预算口径：200 万', 'shared/MEMORY.md', { replaces: '预算口径：100 万' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.replacedLine).toBe('- 预算口径：100 万')
      expect(res.nextText).toContain('- 2024 年预算口径：100 万\n')
    }
  })

  it('BUG-878 表示: 子串歧义不抢先命中', () => {
    const amb = '- 预算口径：100 万\n- 预算口径：200 万\n'
    const res = applyMemoryBullet(amb, '新口径', 'shared/MEMORY.md', { replaces: '预算口径' })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.replacedLine).toBeUndefined()
  })

  it('BUG-878 时序: accept 冲突只动 frozen 行', () => {
    const res = applyConflictClaim({ currentText: current, existingClaim: '预算口径：100 万', proposedClaim: '- 预算口径：200 万', fileLabel: 'shared/MEMORY.md' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.nextText).toContain('- 2024 年预算口径：100 万\n')
      expect(res.nextText).not.toContain('- 预算口径：100 万\n')
    }
  })

  it('BUG-878 表示: 同空白变体在前仍选精确行', () => {
    const cur = '- 预算 口径：100 万\n- 预算口径：100 万\n- 其他\n'
    const res = applyMemoryBullet(cur, '预算口径：200 万', 'shared/MEMORY.md', { replaces: '预算口径：100 万' })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.replacedLine).toBe('- 预算口径：100 万')
  })

  it('BUG-878 表示: replaces 未命中时同标题回退仍生效', () => {
    const res = applyMemoryBullet('- **决策关注点**：风险边界。\n', '**决策关注点**：现金流。', 'USER.md', { replaces: '已不存在的旧短语' })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.replacedLine).toBe('- **决策关注点**：风险边界。')
  })

  it('BUG-878 表示: replaces 歧义不因同标题盲目替换', () => {
    const cur = '- **预算口径**：100 万\n- **预算口径**：200 万\n- 其他\n'
    const res = applyMemoryBullet(cur, '**预算口径**：300 万', 'shared/MEMORY.md', { replaces: '预算口径' })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.replacedLine).toBeUndefined()
  })

  it('BUG-878 表示: findReplacementTargetLine 同源精确匹配', () => {
    expect(findReplacementTargetLine(current, '预算口径：200 万', '预算口径：100 万')).toBe('预算口径：100 万')
  })
})

function growthRecord(i: number, over: Partial<GrowthProposalRecord> = {}): GrowthProposalRecord {
  return {
    id: `gp-${i}`, kind: 'skill', origin: 'user-explicit', status: 'pending',
    createdAt: `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z`,
    targetScope: 'shared', title: `T${i}`, summary: `S${i}`, untrustedContext: false, ...over,
  }
}

describe('Round-5 S8 BUG-879 active growth projection never truncates pending', () => {
  it('BUG-879 值域: 9 条 pending 全部可见', () => {
    const list = Array.from({ length: 9 }, (_, i) => growthRecord(i))
    expect(selectActiveGrowthProposals(list).map(r => r.id)).toEqual(list.map(r => r.id))
  })

  it('BUG-879 表示: applied 收据仍限 8 条', () => {
    const now = Date.parse('2026-12-22T00:00:00.000Z')
    const applied = Array.from({ length: 10 }, (_, i) => growthRecord(i, {
      status: 'applied', resolvedAt: '2026-12-22T00:00:00.000Z',
    }))
    expect(selectActiveGrowthProposals(applied, now)).toHaveLength(8)
  })

  it('BUG-879 时序: 新增 pending 不被截', () => {
    const list = Array.from({ length: 7 }, (_, i) => growthRecord(i))
    expect(selectActiveGrowthProposals(list)).toHaveLength(7)
    list.push(growthRecord(7), growthRecord(8))
    expect(selectActiveGrowthProposals(list)).toHaveLength(9)
  })
})

describe('Round-5 S8 BUG-880 corrupt growth-proposals fails closed', () => {
  function corruptFixture(): string {
    const dir = tempRoot()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'growth-proposals.json'), '{ definitely not json', 'utf8')
    return dir
  }

  it('BUG-880 值域: 损坏 growth-proposals 读为 corrupt', () => {
    const dir = corruptFixture()
    expect(loadGrowthProposals(dir).kind).toBe('corrupt')
  })

  it('BUG-880 表示: corrupt 时写入 fail-closed 并隔离原文件', () => {
    const dir = corruptFixture()
    saveGrowthProposals(dir, [growthRecord(1)])
    const names = readdirSync(join(dir, 'shared'))
    const backup = names.find(n => n.startsWith('growth-proposals.json.corrupt-'))
    expect(backup).toBeDefined()
    if (backup !== undefined) expect(readFileSync(join(dir, 'shared', backup), 'utf8')).toBe('{ definitely not json')
  })

  it('BUG-880 值域: 非数组与坏元素也都算 corrupt', () => {
    for (const payload of ['{}', '[null]', '[{\"id\":\"gp-x\"}]']) {
      const dir = tempRoot()
      mkdirSync(join(dir, 'shared'), { recursive: true })
      writeFileSync(join(dir, 'shared', 'growth-proposals.json'), payload, 'utf8')
      expect(loadGrowthProposals(dir).kind, payload).toBe('corrupt')
    }
  })

  it('BUG-880 值域: 未知 kind 仍可 load 并只可 dismiss', () => {
    const dir = tempRoot()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const futureKind = JSON.parse('"future-kind"') as GrowthProposalRecord['kind']
    const rec = { ...growthRecord(1), kind: futureKind }
    writeFileSync(join(dir, 'shared', 'growth-proposals.json'), JSON.stringify([rec]), 'utf8')
    const res = loadGrowthProposals(dir)
    expect(res.kind).toBe('ok')
    expect(allowedGrowthActions(rec)).toEqual(['dismiss'])
  })

  it('BUG-880 值域: 可选字段类型错也算 corrupt', () => {
    const dir = tempRoot()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'growth-proposals.json'),
      JSON.stringify([{ ...growthRecord(1), skillDescription: 42 }]), 'utf8')
    expect(loadGrowthProposals(dir).kind).toBe('corrupt')
  })

  it('BUG-880 表示: 坏元素 payload 的 save 也 quarantine，不静默丢字节', () => {
    const dir = tempRoot()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'growth-proposals.json'), '[null]', 'utf8')
    saveGrowthProposals(dir, [growthRecord(1)])
    const names = readdirSync(join(dir, 'shared'))
    const backup = names.find(n => n.startsWith('growth-proposals.json.corrupt-'))
    expect(backup).toBeDefined()
    if (backup !== undefined) expect(readFileSync(join(dir, 'shared', backup), 'utf8')).toBe('[null]')
  })

  it('BUG-880 时序: 正常读取与写入仍可用', () => {
    const dir = tempRoot()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const rec = growthRecord(1)
    saveGrowthProposals(dir, [rec])
    const res = loadGrowthProposals(dir)
    expect(res.kind).toBe('ok')
    if (res.kind === 'ok') expect(res.value).toEqual([rec])
  })
})

describe('Round-5 S8 BUG-881 code point truncation', () => {
  it('BUG-881 值域: 111 个 emoji bullet 被接受', () => {
    const res = normalizeMemoryBullet('😀'.repeat(111))
    expect(res.ok).toBe(true)
  })

  it('BUG-881 表示: sourceQuote 截断不切代理对', () => {
    const quote = 'a'.repeat(218) + '😀' + 'b'
    const p = createMemoryProposal({
      targetFile: 'USER.md', bullet: '一句话', origin: 'reflection', status: 'pending',
      untrustedContext: false, sessionId: 'sess-881', sourceQuote: quote,
    })
    const text = p.sourceQuote ?? ''
    // 220 code points exactly: preserved whole (old UTF-16 logic split the emoji and appended …).
    expect(Array.from(text).length).toBe(220)
    expect(text).toBe(quote)
    expect(hasLoneSurrogate(text)).toBe(false)
    const over = createMemoryProposal({
      targetFile: 'USER.md', bullet: '一句话', origin: 'reflection', status: 'pending',
      untrustedContext: false, sessionId: 'sess-881', sourceQuote: '😀'.repeat(221),
    })
    const clipped = over.sourceQuote ?? ''
    expect(Array.from(clipped).length).toBe(220)
    expect(clipped.endsWith('…')).toBe(true)
    expect(hasLoneSurrogate(clipped)).toBe(false)
  })

  it('BUG-881 时序: compose 截断无孤立代理', () => {
    const line = composeMemoryBullet({ bullet: 'x'.repeat(150), sourceQuote: '😀'.repeat(50) })
    expect(Array.from(line).length).toBeLessThanOrEqual(220)
    expect(hasLoneSurrogate(line)).toBe(false)
    const clipped = composeMemoryBullet({ bullet: 'x'.repeat(200), sourceQuote: '😀'.repeat(30) })
    expect(Array.from(clipped).length).toBeLessThanOrEqual(220)
    expect(hasLoneSurrogate(clipped)).toBe(false)
  })
})
