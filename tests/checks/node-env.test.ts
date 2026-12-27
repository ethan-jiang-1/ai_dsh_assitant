/**
 * `tools/dev/env.sh`'s Node-floor self-heal, as an executed fact.
 *
 * Why this test exists: the L1 health check found that the documented first step (`nvm use`) is a
 * shell *function*, so in a non-interactive shell (`bash -c`, CI run steps, agent one-shots) it does
 * not exist and the "Node too old" remedy itself fails. The fix moves the decision into a script, and
 * a script that only runs on the author's machine is not a fix — so every branch is exercised here
 * against fake `node` shims:
 *
 * - **adopt**: fake Node 22 on PATH + a Node 24 candidate → PATH is prepended, the process sees 24;
 * - **refuse**: fake Node 22 and no candidate → non-zero, and the printed command is copy-pasteable;
 * - **no-op**: Node 24 already on PATH → nothing is touched (hot path must stay free);
 * - **range floor**: `engines.node` is a range (`^24.22.3 || >=26.13.1`), not a bare version. Reading it without stripping the
 *   prefix made awk compare `24` against `0` and let Node 22 through — the refuse case is that
 *   negative control, so it must stay red-for-22 forever.
 *
 * The structural assertions pin the wiring (both entry scripts source the layer) and the `preinstall`
 * text, because a correct script nobody sources is the same failure with better code.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { mkTmpDir, repoRoot } from '../../tools/dev/tmp.ts'

/** The interpreter running this suite (Node 24+, enforced by Gate 6 / `node-floor.test.ts`). */
const realNode = process.execPath
const realNodeBin = dirname(realNode)

/**
 * A `node` shim: `--version` lies, everything else delegates to the real binary.
 *
 * The lie is the point — the floor check must read the *binary's* version, and `node -e` still has to
 * work for the `package.json` read.
 */
function nodeShim(parent: string, version: string): string {
  const bin = join(parent, `v${version}`, 'bin')
  mkdirSync(bin, { recursive: true })
  const shim = join(bin, 'node')
  writeFileSync(
    shim,
    `#!/bin/sh\ncase "$1" in -v|--version) echo v${version};; *) exec "${realNode}" "$@";; esac\n`,
    'utf8',
  )
  chmodSync(shim, 0o755)
  return bin
}

interface RunResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

/** Source the layer in a clean shell and report what the next `node` call would see. */
function sourceLayer(env: Record<string, string>): RunResult {
  const result = spawnSync(
    '/bin/bash',
    ['-c', 'set -e; source tools/dev/env.sh; printf "NODE=%s\\n" "$(node -v)"; printf "ADOPTED=%s\\n" "${ASSISTANT_NODE_ADOPTED:-none}"'],
    { cwd: repoRoot, encoding: 'utf8', env },
  )
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

describe('Node floor self-heal layer', () => {
  it('adopts a Node 24 candidate when PATH only has Node 22', () => {
    const root = mkTmpDir('vitest', 'node-env-adopt-')
    const old = nodeShim(root, '22.23.5')
    const modern = nodeShim(root, '24.23.0')

    const result = sourceLayer({
      HOME: root,
      PATH: `${old}:/usr/bin:/bin`,
      ASSISTANT_REPO: repoRoot,
      ASSISTANT_NODE_NO_NVM: '1',
      ASSISTANT_NODE_SEARCH_DIRS: modern,
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('NODE=v24.23.0')
    expect(result.stdout).toContain(`ADOPTED=${modern}`)
    expect(result.stderr).toContain('adopted from')
  })

  it('refuses Node 22 with no Node 24 anywhere, and prints an executable command', () => {
    const root = mkTmpDir('vitest', 'node-env-refuse-')
    const old = nodeShim(root, '22.23.5')
    const emptyNvm = join(root, 'nvm')
    mkdirSync(emptyNvm, { recursive: true })

    const result = sourceLayer({
      HOME: root,
      NVM_DIR: emptyNvm,
      PATH: `${old}:/usr/bin:/bin`,
      ASSISTANT_REPO: repoRoot,
    })

    expect(result.status).not.toBe(0)
    // The engines range must be read as a floor, not compared as a string → Node 22 must not pass.
    expect(result.stderr).toContain('is below this repo floor')
    expect(result.stderr).toContain('nvm use 24')
    expect(result.stdout).not.toContain('NODE=')
  })

  it('touches nothing when the running Node already satisfies the floor', () => {
    const result = sourceLayer({
      HOME: process.env.HOME ?? '',
      PATH: `${realNodeBin}:/usr/bin:/bin`,
      ASSISTANT_REPO: repoRoot,
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`NODE=v${process.versions.node}`)
    expect(result.stdout).toContain('ADOPTED=none')
    expect(result.stderr).toBe('')
  })

  it('rejects 24.22.2, 25.x, and 26.13.0 while accepting 24.22.3 and 26.13.1 (including when node is absent from PATH)', () => {
    const root = mkTmpDir('vitest', 'node-env-range-')
    const emptyNvm = join(root, 'nvm')
    mkdirSync(emptyNvm, { recursive: true })
    for (const bad of ['24.22.2', '25.0.0', '26.13.0']) {
      const bin = nodeShim(root, bad)
      const res = sourceLayer({
        HOME: root,
        NVM_DIR: emptyNvm,
        PATH: `${bin}:/usr/bin:/bin`,
        ASSISTANT_REPO: repoRoot,
        ASSISTANT_NODE_NO_NVM: '1',
      })
      expect(res.status, `Node ${bad} must be rejected`).not.toBe(0)
    }
    for (const good of ['24.22.3', '26.13.1']) {
      const bin = nodeShim(root, good)
      const res = sourceLayer({
        HOME: root,
        NVM_DIR: emptyNvm,
        PATH: `${bin}:/usr/bin:/bin`,
        ASSISTANT_REPO: repoRoot,
        ASSISTANT_NODE_NO_NVM: '1',
      })
      expect(res.status, `Node ${good} must be accepted`).toBe(0)
    }
    // No node anywhere on PATH -> still adopts a matching candidate (26.13.1) while skipping 25.0.0.
    const cand25 = nodeShim(root, '25.0.0')
    const cand26 = nodeShim(root, '26.13.1')
    const noNodeRes = sourceLayer({
      HOME: root,
      NVM_DIR: emptyNvm,
      PATH: '/usr/bin:/bin',
      ASSISTANT_REPO: repoRoot,
      ASSISTANT_NODE_NO_NVM: '1',
      ASSISTANT_NODE_SEARCH_DIRS: `${cand25}:${cand26}`,
    })
    expect(noNodeRes.status).toBe(0)
    expect(noNodeRes.stdout).toContain(`ADOPTED=${cand26}`)
  })

  it('is wired into both entry scripts and the install guard', () => {
    const envSh = readFileSync(join(repoRoot, 'tools/dev/env.sh'), 'utf8')
    const startSh = readFileSync(join(repoRoot, 'tools/dev/start.sh'), 'utf8')
    const preinstall = (JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }).scripts?.preinstall ?? ''

    expect(envSh).toContain('nvm use')
    expect(startSh).toContain('tools/dev/env.sh')
    // The old wording told the reader to run a command that does not exist in a non-interactive shell.
    expect(preinstall).toContain('nvm.sh')
    expect(preinstall).toContain('nvm use')
    expect(preinstall).not.toContain('Run nvm use first')
  })

  it('defaults NODE_COMPILE_CACHE without creating it, prefers XDG, and preserves explicit overrides or opt-out', () => {
    const root = mkTmpDir('vitest', 'node-env-cache-')
    const probeCache = (extraEnv: Record<string, string>): RunResult => {
      const result = spawnSync(
        '/bin/bash',
        ['-c', 'set -e; source tools/dev/env.sh >/dev/null; printf "CACHE=<%s>\\n" "${NODE_COMPILE_CACHE-<unset>}"'],
        {
          cwd: repoRoot,
          encoding: 'utf8',
          env: {
            HOME: root,
            PATH: `${realNodeBin}:/usr/bin:/bin`,
            ASSISTANT_REPO: repoRoot,
            ...extraEnv,
          },
        },
      )
      return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
    }

    const fromHome = probeCache({})
    expect(fromHome.status).toBe(0)
    expect(fromHome.stdout).toBe(`CACHE=<${join(root, '.cache', 'node-compile-cache')}>\n`)
    expect(existsSync(join(root, '.cache', 'node-compile-cache'))).toBe(false)

    const xdgRoot = join(root, 'xdg')
    const fromXdg = probeCache({ XDG_CACHE_HOME: xdgRoot })
    expect(fromXdg.status).toBe(0)
    expect(fromXdg.stdout).toBe(`CACHE=<${join(xdgRoot, 'node-compile-cache')}>\n`)
    expect(existsSync(join(xdgRoot, 'node-compile-cache'))).toBe(false)

    const ciOverride = join(root, 'runner-temp', 'node-compile-cache')
    const preserved = probeCache({ NODE_COMPILE_CACHE: ciOverride })
    expect(preserved.status).toBe(0)
    expect(preserved.stdout).toBe(`CACHE=<${ciOverride}>\n`)

    const optedOut = probeCache({ NODE_COMPILE_CACHE: '' })
    expect(optedOut.status).toBe(0)
    expect(optedOut.stdout).toBe('CACHE=<>\n')
  })
})
