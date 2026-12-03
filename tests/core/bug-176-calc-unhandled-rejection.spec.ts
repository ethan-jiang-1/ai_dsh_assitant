/**
 * BUG-176: Unhandled Promise rejections inside `cabinet_calc`'s `node:vm` sandbox must NEVER
 * escape to the host process's `unhandledRejection` event (which triggers DSH's `installFailLoud`
 * `exit(1)` and crashes the entire host from a single sealed-seat tool call).
 *
 * Rung 2 behaviour spec (`spec` lane, in-process): exercises the public `runOfflineCalc` entry
 * directly while listening for host `unhandledRejection` events.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runOfflineCalc } from 'cabinet-core'

const dirs: string[] = []
function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'calc-bug176-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('BUG-176: cabinet_calc isolates unhandled promise rejections from the host process', () => {
  it('downgrades unhandled rejections to ok:false without emitting on host process', async () => {
    const dir = workspace()
    writeFileSync(join(dir, 'sample.txt'), 'hello', 'utf8')

    const hostRejections: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      hostRejections.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const direct = runOfflineCalc('Promise.reject("boom"); return 1', [dir], dir)
      expect(direct.ok).toBe(false)
      expect(direct.error).toContain('boom')

      const asyncThrow = runOfflineCalc('(async () => { throw new Error("async-fail") })(); return 2', [dir], dir)
      expect(asyncThrow.ok).toBe(false)
      expect(asyncThrow.error).toContain('async-fail')

      const returnedAsyncThrow = runOfflineCalc('return (async () => { throw "ret-async" })()', [dir], dir)
      expect(returnedAsyncThrow.ok).toBe(false)
      expect(returnedAsyncThrow.error).toContain('ret-async')

      const chained = runOfflineCalc('Promise.resolve().then(() => Promise.reject("micro")); return 3', [dir], dir)
      expect(chained.ok).toBe(false)
      expect(chained.error).toContain('micro')

      const getterReason = runOfflineCalc('Promise.reject({ get message() { while (true) {} } }); return 4', [dir], dir, { timeoutMs: 250 })
      expect(getterReason.ok).toBe(false)
      expect(getterReason.error).toBeTruthy()

      const afterRead = runOfflineCalc('const t = readText("sample.txt"); Promise.reject("after-read"); return t', [dir], dir)
      expect(afterRead.ok).toBe(false)
      expect(afterRead.error).toContain('after-read')
      expect(afterRead.filesRead).toHaveLength(1)
      expect(afterRead.filesRead[0]?.endsWith('/sample.txt')).toBe(true)

      await new Promise(resolve => setTimeout(resolve, 40))
      expect(hostRejections).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('allows handled promise rejections and preserves normal readText/readCsv arithmetic', () => {
    const dir = workspace()
    writeFileSync(join(dir, 'nums.csv'), 'a,b\n10,20\n30,40\n', 'utf8')

    const handled = runOfflineCalc('Promise.reject("ignored").catch(() => {}); return 42', [dir], dir)
    expect(handled).toEqual({ ok: true, result: 42, filesRead: [] })

    const deferredCatch = runOfflineCalc(
      'const p = Promise.reject("later"); Promise.resolve().then(() => p.catch(() => {})); return 7',
      [dir],
      dir,
    )
    expect(deferredCatch).toEqual({ ok: true, result: 7, filesRead: [] })

    const csvCalc = runOfflineCalc(
      'const rows = readCsv("nums.csv"); return round(sum(rows.map(r => Number(r.a) + Number(r.b))), 2)',
      [dir],
      dir,
    )
    expect(csvCalc.ok).toBe(true)
    expect(csvCalc.result).toBe(100)
    expect(csvCalc.filesRead).toHaveLength(1)
    expect(csvCalc.filesRead[0]?.endsWith('/nums.csv')).toBe(true)
  })
})
