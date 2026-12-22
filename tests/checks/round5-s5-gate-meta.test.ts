/**
 * Round-5 S5 gate meta-verification regressions:
 * 862 node engines range; 863 --fast keeps Gate 7b static checks; 864 file-level oxlint suppression;
 * 865 stale extra lib files; 866 official /models listing guard URL normalization.
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { nodeRuntimeProblems } from '../../checks/gates/resolution.ts'
import {
  deprecatedSuppressionFingerprints,
  deprecatedSuppressionProblems,
} from '../../checks/gates/architecture-boundary.ts'
import { clientScriptSafetyProblems, packageBuildFreshnessProblems } from '../../checks/gates/build-freshness.ts'
import { gate07Problems } from '../../checks/verify/gate07.ts'
import { installOfficialListingGuard, isOfficialModelListingUrl } from '../../checks/test/preload.ts'

// Build the directive text from pieces so the gate scanner never matches this test file.
const OX = 'oxlint-' + 'disable'
const NEXT = OX + '-next-line'
const RULE = 'typescript/' + 'no-deprecated'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('Round-5 S5 BUG-862 node engines range', () => {
  const required = '^24.22.3 || >=26.13.1'

  it('BUG-862 值域: semver range 不满足的版本全部报红', () => {
    for (const actual of ['24.22.2', '25.0.0', '26.13.0']) {
      expect(nodeRuntimeProblems({ required, actual }).length, actual).toBeGreaterThan(0)
    }
    expect(nodeRuntimeProblems({ required, actual: '24.23.0' })).toEqual([])
    expect(nodeRuntimeProblems({ required, actual: '24.23.0-rc.1' }).length).toBeGreaterThan(0)
  })

  it('BUG-862 表示: range 解析失败仍报问题', () => {
    expect(nodeRuntimeProblems({ required: 'not-a-range', actual: '24.23.0' }).length).toBeGreaterThan(0)
    expect(nodeRuntimeProblems({ required: '', actual: '24.23.0' }).length).toBeGreaterThan(0)
  })

  it('BUG-862 时序: 当前 Node 满足声明 range', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      engines: { node: string }
    }
    expect(nodeRuntimeProblems({ required: pkg.engines.node, actual: process.versions.node })).toEqual([])
  })
})

describe('Round-5 S5 BUG-863 --fast keeps Gate 7b static checks', () => {
  function fixture(): { packageDir: string; scratchDir: string } {
    const root = tempRoot('r5-863-')
    const packageDir = join(root, 'pkg')
    mkdirSync(join(packageDir, 'src', 'client'), { recursive: true })
    mkdirSync(join(packageDir, 'lib', 'client'), { recursive: true })
    writeFileSync(join(packageDir, 'src', 'client', 'bad.css'), '.x { color: red !important; }\n', 'utf8')
    writeFileSync(join(packageDir, 'src', 'client', 'index.ts'), 'export const inject = []\nexport function apply() {}\n', 'utf8')
    writeFileSync(join(packageDir, 'lib', 'client', 'index.js'),
      'window.__ModuleLoader__.load({ id: "dsh-smart-assistant", factory: () => ({}) })\n', 'utf8')
    return { packageDir, scratchDir: join(root, 'scratch') }
  }

  it('BUG-863 值域: --fast 仍跑 Gate 7b 静态检查', () => {
    const { packageDir, scratchDir } = fixture()
    const problems = gate07Problems({ packageDir, scratchDir, fast: true })
    expect(problems.some(p => p.includes('!important'))).toBe(true)
  })

  it('BUG-863 表示: fast 与全量对静态违规同判', () => {
    const { packageDir, scratchDir } = fixture()
    const fastProblems = gate07Problems({ packageDir, scratchDir, fast: true })
    const staticProblems = clientScriptSafetyProblems({
      clientDir: join(packageDir, 'src', 'client'),
      bundlePath: join(packageDir, 'lib', 'client', 'index.js'),
    })
    expect(fastProblems).toEqual(staticProblems)
    expect(staticProblems.some(p => p.includes('!important'))).toBe(true)
  })

  it('BUG-863 时序: 全量路径仍含 build freshness', () => {
    const source = readFileSync(new URL('../../checks/verify/gate07.ts', import.meta.url), 'utf8')
    expect(source).toContain('packageBuildFreshnessProblems')
    expect(source).toContain('input.fast')
  })
})

describe('Round-5 S5 BUG-864 file-level deprecated suppression', () => {
  it('BUG-864 值域: 文件级 oxlint-disable 报红', () => {
    const files = [
      { path: 'packages/x/a.ts', text: `// ${OX} ${RULE}\nexport const a = 1\n` },
      { path: 'packages/x/bare.ts', text: `// ${OX}\nexport const a = 1\n` },
      { path: 'packages/x/block.ts', text: `/* ${OX} */\nexport const a = 1\n` },
      { path: 'packages/x/eslint.ts', text: `// ${OX.replace('oxlint', 'eslint')} ${RULE}\nexport const a = 1\n` },
      { path: 'packages/x/inline.ts', text: `const x = 1 // ${OX} ${RULE}\nexport const y = oldReader()\n` },
      { path: 'packages/x/inlineblock.ts', text: `const x = 1 /* ${OX} ${RULE} */\nexport const y = oldReader()\n` },
      { path: 'packages/x/line.ts', text: `// ${OX}-line ${RULE}\nexport const y = oldReader()\n` },
    ]
    const problems = deprecatedSuppressionProblems({ files, baseline: {} })
    expect(problems.filter(p => p.includes('file-level eslint/oxlint disable suppression'))).toHaveLength(7)
  })

  it('BUG-864 表示: next-line 抑制仍按 baseline 记账', () => {
    const files = [{
      path: 'packages/x/b.ts',
      text: `export function f() {\n  // ${NEXT} ${RULE}\n  return oldReader()\n}\n`,
    }]
    const fps = deprecatedSuppressionFingerprints(files)
    expect(fps).toHaveLength(1)
    const baseline = { [fps[0]!.file]: { [fps[0]!.fingerprint]: 1 } }
    expect(deprecatedSuppressionProblems({ files, baseline })).toEqual([])
  })

  it('BUG-864 值域: 闭合花括号前 leading trivia 里的 disable 也被扫到', () => {
    const files = [{
      path: 'packages/x/brace.ts',
      text: `function f() {\n  const x = 1\n  // ${OX} ${RULE}\n}\noldReader()\n`,
    }]
    expect(deprecatedSuppressionProblems({ files, baseline: {} })
      .some(p => p.includes('file-level eslint/oxlint disable suppression'))).toBe(true)
  })

  it('BUG-864 表示: 逗号规则列表中的 no-deprecated 也被记账', () => {
    const files = [{
      path: 'packages/x/d.ts',
      text: `// ${NEXT} no-console, ${RULE}\noldReader()\n`,
    }]
    expect(deprecatedSuppressionFingerprints(files)).toHaveLength(1)
    expect(deprecatedSuppressionProblems({ files, baseline: {} }).some(p => p.includes('new suppressed deprecated call'))).toBe(true)
  })

  it('BUG-864 表示: 跨行块注释 next-line 也被指纹', () => {
    const files = [{
      path: 'packages/x/e.ts',
      text: `/* ${NEXT} no-console,\n   ${RULE} */\noldReader()\n`,
    }]
    expect(deprecatedSuppressionFingerprints(files)).toHaveLength(1)
    expect(deprecatedSuppressionProblems({ files, baseline: {} }).some(p => p.includes('new suppressed deprecated call'))).toBe(true)
  })

  it('BUG-864 值域: 散文/字符串提及不误报', () => {
    const files = [{
      path: 'packages/x/f.ts',
      text: `// never use ${NEXT} ${RULE}\nconst x = 1\n`,
    }]
    expect(deprecatedSuppressionFingerprints(files)).toHaveLength(0)
    expect(deprecatedSuppressionProblems({ files, baseline: {} })).toEqual([])
  })

  it('BUG-864 时序: next-line 新增仍报新抑制调用', () => {
    const files = [{
      path: 'packages/x/c.ts',
      text: `export function f() {\n  // ${NEXT} ${RULE}\n  return oldReader()\n}\n`,
    }]
    const problems = deprecatedSuppressionProblems({ files, baseline: {} })
    expect(problems.some(p => p.includes('new suppressed deprecated call'))).toBe(true)
  })
})

describe('Round-5 S5 BUG-865 stale extra lib files', () => {
  function fixture(): { pkg: string; scratch: string } {
    const root = tempRoot('r5-865-')
    const pkg = join(root, 'pkg')
    mkdirSync(join(pkg, 'lib'), { recursive: true })
    mkdirSync(join(pkg, 'node_modules', '.bin'), { recursive: true })
    writeFileSync(join(pkg, 'tsdown.node.config.ts'), 'export default {}\n')
    writeFileSync(join(pkg, 'lib', 'index.js'), 'fresh\n')
    writeFileSync(join(pkg, 'lib', 'stale.js'), 'stale-from-a-deleted-source\n')
    const tsdown = join(pkg, 'node_modules', '.bin', 'tsdown')
    writeFileSync(tsdown, [
      '#!/usr/bin/env node',
      "const fs = require('node:fs')",
      "const path = require('node:path')",
      "const i = process.argv.indexOf('--out-dir')",
      'const out = process.argv[i + 1]',
      'fs.mkdirSync(out, { recursive: true })',
      "fs.writeFileSync(path.join(out, 'index.js'), 'fresh\\n')",
      '',
    ].join('\n'))
    chmodSync(tsdown, 0o755)
    return { pkg, scratch: join(root, 'scratch') }
  }

  it('BUG-865 值域: lib 孤儿文件被报红', () => {
    const { pkg, scratch } = fixture()
    const problems = packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
    expect(problems.some(p => p.includes('stale extra file') && p.includes('stale.js'))).toBe(true)
  })

  it('BUG-865 表示: 缺失与陈旧仍报', () => {
    const { pkg, scratch } = fixture()
    writeFileSync(join(pkg, 'lib', 'index.js'), 'old-content\n')
    const problems = packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
    expect(problems.some(p => p.includes('stale compared to fresh Node tsdown build'))).toBe(true)
    rmSync(join(pkg, 'lib', 'index.js'))
    const missing = packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
    expect(missing.some(p => p.includes('is missing'))).toBe(true)
  })

  it('BUG-865 值域: 无 src/client 入口时 lib/client 孤儿也报红', () => {
    const { pkg, scratch } = fixture()
    mkdirSync(join(pkg, 'lib', 'client'), { recursive: true })
    writeFileSync(join(pkg, 'lib', 'client', 'index.js'), 'stale client\n')
    const problems = packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
    expect(problems.some(p => p.includes('src/client/index.ts is missing'))).toBe(true)
  })

  it('BUG-865 时序: 重建后仍报孤儿文件', () => {
    const { pkg, scratch } = fixture()
    // Re-running the rebuild (fresh scratch) still cannot explain the orphan.
    expect(packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
      .some(p => p.includes('stale.js'))).toBe(true)
    expect(packageBuildFreshnessProblems({ packageDir: pkg, scratchDir: scratch, label: 'probe-pkg' })
      .some(p => p.includes('stale.js'))).toBe(true)
  })
})

describe('Round-5 S5 BUG-866 official listing guard URL normalization', () => {
  it('BUG-866 值域: /models 拼写变体全部被拦', async () => {
    let forwarded = 0
    const fakeGlobal = { fetch: (async () => { forwarded += 1; return new Response('ok') }) as typeof fetch }
    const restore = installOfficialListingGuard(fakeGlobal, { isLiveRun: () => false })
    try {
      for (const url of [
        'https://api.deepseek.com/models',
        'https://api.deepseek.com/models?limit=10',
        'https://api.deepseek.com/models/',
        'http://api.deepseek.com/models',
      ]) {
        await expect(fakeGlobal.fetch(url)).rejects.toThrow()
      }
      expect(forwarded).toBe(0)
    } finally {
      restore()
    }
  })

  it('BUG-866 表示: 同 endpoint 拼写同判拦截', () => {
    for (const url of ['https://api.deepseek.com/models?limit=10', 'https://api.deepseek.com/models/', 'http://api.deepseek.com/models']) {
      expect(isOfficialModelListingUrl(url), url).toBe(true)
    }
    expect(isOfficialModelListingUrl('https://api.deepseek.com./models')).toBe(true)
    expect(isOfficialModelListingUrl('https://api.deepseek.com/%6dodels')).toBe(true)
    expect(isOfficialModelListingUrl('https://api.deepseek.com/models-other')).toBe(false)
    expect(isOfficialModelListingUrl('https://example.com/models')).toBe(false)
  })

  it('BUG-866 时序: 非 live 拦截 live 放行', async () => {
    let forwarded = 0
    const fakeGlobal = { fetch: (async () => { forwarded += 1; return new Response('ok') }) as typeof fetch }
    const restore = installOfficialListingGuard(fakeGlobal, { isLiveRun: () => true })
    try {
      await fakeGlobal.fetch('https://api.deepseek.com/models?limit=10')
      expect(forwarded).toBe(1)
    } finally {
      restore()
    }
  })
})
