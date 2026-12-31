/**
 * The dev channel's default port is 3085 (`ASSISTANT_DEV_PORT` overrides it). These checks pin
 * the pure resolver plus the start.sh wiring that makes the port part of the instance ledger's
 * launch-args comparison, so switching ports cannot silently reuse an instance on the old port.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DEV_PORT, resolveDevPort } from '../../tools/dev/dev-port.ts'

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)))

describe('dev channel default port', () => {
  it('defaults to 3085 and accepts an explicit ASSISTANT_DEV_PORT', () => {
    expect(DEFAULT_DEV_PORT).toBe(3085)
    expect(resolveDevPort(undefined)).toBe(3085)
    expect(resolveDevPort('')).toBe(3085)
    expect(resolveDevPort('3086')).toBe(3086)
    expect(resolveDevPort('0')).toBe(0)
    expect(resolveDevPort('65535')).toBe(65535)
  })

  it('rejects non-integer and out-of-range ports', () => {
    for (const raw of ['abc', '-1', '65536', '1.5', ' 3085', '0x10', '999999999999999999999']) {
      expect(() => resolveDevPort(raw), raw).toThrow(/ASSISTANT_DEV_PORT must be an integer 0\.\.65535/)
    }
  })

  it('the CLI prints the resolved port and fails loud on an invalid override', () => {
    const script = join(repoRoot, 'tools', 'dev', 'dev-port.ts')
    const unset = spawnSync(process.execPath, [script], { env: { ...process.env, ASSISTANT_DEV_PORT: '' }, encoding: 'utf8' })
    expect(unset.status).toBe(0)
    expect(unset.stdout.trim()).toBe('3085')

    const set = spawnSync(process.execPath, [script], { env: { ...process.env, ASSISTANT_DEV_PORT: '3090' }, encoding: 'utf8' })
    expect(set.status).toBe(0)
    expect(set.stdout.trim()).toBe('3090')

    const bad = spawnSync(process.execPath, [script], { env: { ...process.env, ASSISTANT_DEV_PORT: 'nope' }, encoding: 'utf8' })
    expect(bad.status).toBe(2)
    expect(bad.stderr).toContain('ASSISTANT_DEV_PORT')
  })

  it('start.sh wires the port into check/record/launch and e2e stays on OS-assigned port 0', () => {
    const startSh = readFileSync(join(repoRoot, 'tools', 'dev', 'start.sh'), 'utf8')
    expect(startSh).toContain('node "$repo_root/tools/dev/dev-port.ts"')
    expect(startSh).toContain('instance --check "$repo_root" "$profile" -- "${launch_args[@]}"')
    expect(startSh).toContain('instance --record "$repo_root" "$profile" "$url" "${service_pid:-$server_pid}" -- "${launch_args[@]}"')
    expect(startSh).toContain('pnpm dsh --profile "$profile" "${launch_args[@]}" --no-open')
    expect(startSh).not.toContain('--port 0')

    const e2eWorld = readFileSync(join(repoRoot, 'tools', 'dev', 'e2e-world.ts'), 'utf8')
    expect(e2eWorld).toContain("ASSISTANT_DEV_PORT: '0'")
  })

  it('start.sh starts each boot on a fresh server.log inode (BUG-1122)', () => {
    const startSh = readFileSync(join(repoRoot, 'tools', 'dev', 'start.sh'), 'utf8')
    expect(startSh).toContain('rm -f "$log"')
    expect(startSh).not.toContain(': > "$log"')
  })
})
