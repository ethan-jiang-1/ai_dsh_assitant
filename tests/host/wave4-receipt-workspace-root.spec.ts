/**
 * Wave 4 B4-P1-2: source fingerprints recorded from an authorizedDirs workspace must remain
 * verifiable after the receipt is written (the read path must resolve against the recorded
 * workspace anchor, not always deskDir).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  readMatchingHostVerificationReceipt,
  recordHostVerificationReceipt,
} from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

describe('Wave 4 receipt source fingerprints with an authorized-dir workspace root', () => {
  it('stays fresh when the source lives outside deskDir and invalidates on drift', () => {
    const root = mkdtempSync(join(tmpdir(), 'wave4-ws-root-'))
    dirs.push(root)
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const authDir = join(root, 'authorized')
    const bundleDir = join(deskDir, 'deliverables', 'x')
    for (const dir of [bundleDir, authDir]) mkdirSync(dir, { recursive: true })
    const sourcePath = join(authDir, 'q3.csv')
    writeFileSync(sourcePath, 'q3 revenue,1300\n', 'utf8')
    const docText = '# report\n\nRevenue 1,300.\n'
    const target = join(bundleDir, 'README.md')
    writeFileSync(target, docText, 'utf8')

    const key = recordHostVerificationReceipt(dataDir, deskDir, target, {
      documentText: docText,
      seatId: 'finance',
      header: '1/1',
      rows: [{ label: 'revenue', value: '1300', ok: true }],
      sourceFingerprints: [{ path: 'q3.csv', sha256: sha('q3 revenue,1300\n'), workspaceRoot: authDir }],
    })
    expect(key).toBeTruthy()
    const fresh = readMatchingHostVerificationReceipt(dataDir, 'deliverables/x', docText, undefined, 'README.md')
    expect(fresh?.seatId).toBe('finance')

    writeFileSync(sourcePath, 'q3 revenue,9999\n', 'utf8')
    const drifted = readMatchingHostVerificationReceipt(dataDir, 'deliverables/x', docText, undefined, 'README.md')
    expect(drifted).toBeUndefined()
  })
})
