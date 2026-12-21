#!/usr/bin/env node
/**
 * Pre-flight a running DSH web UI before any human opens it:
 * 1. token -> cookie auth exchange
 * 2. index carries __ModuleLoader__ & __DSH_BOOT__
 * 3. every combo script parses as a classic script
 * 4. dsh-smart-assistant client bundle registers under its package name
 * 5. all declared package/remote injects resolve in the boot graph
 * 6. the boot theme contract holds, and the handed-over page is either set to
 *    follow the browser's scheme or reported as locked to one palette
 *
 * Usage: node probes/cdp/webui-preflight.ts 'http://127.0.0.1:<port>/?token=<token>'
 */
import { randomUUID } from 'node:crypto'
import { Script } from 'node:vm'
import {
  inspectLocaleSettings,
  inspectPluginInventory,
  inspectRemoteNamespaces,
  inspectThemeBoot,
} from './preflight-core.ts'
import { asRecord, asRecordList, asScalarText } from './probe-utils.ts'

interface BootGraphEntry {
  readonly id?: unknown
  readonly url?: unknown
  readonly inject?: unknown
}

interface BootGraph {
  readonly rev?: unknown
  readonly entries?: readonly BootGraphEntry[]
}

const positional = process.argv.slice(2)
const given = positional.find(argument => !argument.startsWith('--'))
if (given === undefined) {
  console.error('usage: node probes/cdp/webui-preflight.ts <url-with-token>')
  process.exit(1)
}

let failures = 0
const ok = (message: string): void => { console.log(`  ok   ${message}`) }
const fail = (message: string): void => {
  failures += 1
  console.error(`  FAIL ${message}`)
}

const base = new URL('/', given)

let cookies = ''
try {
  const boot = await fetch(given, { redirect: 'manual' })
  cookies = boot.headers.getSetCookie().map(entry => entry.split(';')[0] ?? '').filter(Boolean).join('; ')
  if (cookies.length === 0 && boot.status !== 200) {
    fail(`token exchange returned ${boot.status} with no cookie — copy the URL exactly as printed`)
  } else {
    ok(`token exchange (${boot.status}, ${cookies.length > 0 ? 'cookie set' : 'no cookie needed'})`)
  }
} catch (error) {
  fail(`cannot reach the server: ${String(error)}`)
  process.exit(1)
}

let html = ''
try {
  const page = await fetch(base, { headers: cookies.length > 0 ? { cookie: cookies } : {} })
  html = await page.text()
  if (page.status !== 200) {
    fail(`index returned ${page.status}`)
  } else if (!html.includes('__ModuleLoader__')) {
    fail('the index carries no __ModuleLoader__ bootstrap — the boot graph is not composed')
  } else {
    ok('index served with the module-loader bootstrap')
  }
} catch (error) {
  fail(`cannot read the index: ${String(error)}`)
  process.exit(1)
}

const theme = inspectThemeBoot(html)
for (const problem of theme.problems) fail(problem)
if (theme.problems.length === 0) {
  console.log(theme.followsBrowser
    ? '  theme: preference=system (follows the browser\'s dark/light scheme)'
    : `  theme: preference=${theme.preference} fixed (this page will not follow the browser's dark/light scheme; Settings → Appearance → System restores it)`)
}

const comboUrls = [...new Set([...html.matchAll(/(?:src|href)="([^"]*plugins\/[^"]+)"/g)]
  .map(match => (match[1] ?? '').replaceAll('&amp;', '&'))
  .filter(Boolean))]
if (comboUrls.length === 0) fail('the index references no plugin combo scripts')
for (const combo of comboUrls) {
  try {
    const response = await fetch(new URL(combo, base), { headers: cookies.length > 0 ? { cookie: cookies } : {} })
    const text = await response.text()
    if (response.status !== 200) {
      fail(`${combo} -> ${response.status}`)
      continue
    }
    try {
      new Script(text)
      ok(`${combo} parses (${text.length} bytes)`)
    } catch (error) {
      fail(`${combo} does not parse as a classic script: ${String(error)}`)
      const offender = /^[\t ]*(?:import|export)\b.*$/m.exec(text)?.[0]
      if (offender !== undefined) console.error(`       first ESM-looking line: ${offender.trim().slice(0, 120)}`)
    }
  } catch (error) {
    fail(`${combo}: ${String(error)}`)
  }
}

const ours = comboUrls.filter(combo => combo.includes('dsh-smart-assistant'))
if (ours.length === 0) {
  fail('no combo script carries dsh-smart-assistant — the client face is not in the boot graph')
} else {
  let registered = false
  for (const combo of ours) {
    const response = await fetch(new URL(combo, base), { headers: cookies.length > 0 ? { cookie: cookies } : {} })
    if (/id:\s*['"]dsh-smart-assistant['"]/.test(await response.text())) registered = true
  }
  if (registered) ok('dsh-smart-assistant client bundle registers under its name')
  else fail('the combo carries our bundle but no __ModuleLoader__ registration for dsh-smart-assistant')
}

const bootMarker = 'globalThis["__DSH_BOOT__"] = '
const bootStart = html.indexOf(bootMarker)
if (bootStart < 0) {
  fail('the index carries no __DSH_BOOT__ graph — cannot verify plugin activation')
} else {
  const tail = html.slice(bootStart + bootMarker.length)
  let depth = 0
  let end = -1
  for (let index = 0; index < tail.length; index += 1) {
    const char = tail[index]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) { end = index + 1; break }
    }
  }
  let graph: BootGraph | undefined
  try {
    const parsed: unknown = JSON.parse(tail.slice(0, end))
    const graphRec = asRecord(parsed)
    if (graphRec !== undefined) graph = graphRec
  } catch (error) {
    fail(`__DSH_BOOT__ is not valid JSON: ${String(error)}`)
  }
  if (graph !== undefined) {
    const entries = asRecordList(graph.entries)
    const entryIds = entries
      .map(entry => (typeof entry.id === 'string' ? entry.id : ''))
      .filter(Boolean)
    const provided = new Set(entryIds)
    ok(`boot graph: ${entries.length} entries, rev ${asScalarText(graph.rev)}`)

    const ourEntries = entries.filter(
      (candidate): candidate is Record<string, unknown> & { readonly id: string; readonly url?: string } => (
        typeof candidate.id === 'string' && candidate.id.startsWith('dsh-smart-assistant')
      ),
    )
    for (const entry of ourEntries) {
      const injectList = Array.isArray(entry.inject) ? entry.inject : []
      for (const dependency of injectList) {
        if (typeof dependency === 'string' && dependency.startsWith('@deepseek-ai/') && !provided.has(dependency)) {
          fail(`${entry.id} injects ${dependency}, which no entry in the boot graph provides`)
        }
      }
    }

    const remotesEntry = entries.find(entry => entry.id === '@deepseek-ai/dsh-api-remotes')
    if (remotesEntry === undefined || typeof remotesEntry.url !== 'string') {
      fail('the boot graph carries no @deepseek-ai/dsh-api-remotes entry — cannot check Remote namespaces')
    } else if (ours.length > 0) {
      try {
        const manifestText = await (await fetch(new URL(remotesEntry.url, base), {
          headers: cookies.length > 0 ? { cookie: cookies } : {},
        })).text()
        const bundleTexts: string[] = []
        for (const entry of ourEntries) {
          if (typeof entry.url !== 'string') continue
          bundleTexts.push(await (await fetch(new URL(entry.url, base), {
            headers: cookies.length > 0 ? { cookie: cookies } : {},
          })).text())
        }
        const inspection = inspectRemoteNamespaces({ manifestText, bundleTexts })
        if (inspection.namespaces.length > 0) ok(`Remote manifest: ${inspection.namespaces.length} namespace(s)`)
        for (const problem of inspection.problems) fail(problem)
        for (const namespace of inspection.declared) {
          if (inspection.namespaces.includes(namespace)) ok(`remote.${namespace} is in the Remote manifest`)
        }
      } catch (error) {
        fail(`cannot read the Remote manifest: ${String(error)}`)
      }
    }
  }
}

if (failures === 0) {
  // Verify real Host Cordis Loader fiber phases via DSH 0.2.2 `@deepseek-ai/dsh-host-plugin-inventory`.
  try {
    const invRes = await fetch(new URL('/api/pluginInventory/list', base), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookies.length > 0 ? { cookie: cookies } : {}),
      },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'pluginInventory/list',
        payload: { args: {} },
      }),
    })
    if (invRes.status === 404) {
      fail('pluginInventory/list returned HTTP 404 — @deepseek-ai/dsh-host-plugin-inventory is missing or failed to mount')
    } else if (!invRes.ok) {
      fail(`pluginInventory/list returned HTTP ${invRes.status}`)
    } else {
      const payload = asRecord(await invRes.json())
      const rpcResult = asRecord(payload?.result)
      if (rpcResult?.ok !== true) {
        const errObj = asRecord(rpcResult?.error)
        fail(`pluginInventory/list RPC failed: ${typeof errObj?.message === 'string' ? errObj.message : 'unknown error'}`)
      } else {
        const inv = inspectPluginInventory(rpcResult.value)
        for (const problem of inv.problems) fail(problem)
        if (inv.problems.length === 0) {
          ok(`pluginInventory: ${inv.activeCount}/${inv.totalEntries} active, cabinet-host & cabinet-roster ACTIVE`)
        }
      }
    }
  } catch (error) {
    fail(`cannot query pluginInventory/list: ${String(error)}`)
  }
}

if (failures === 0) {
  // Non-fatal locale check: report when a profile user layer overrides the shipped Chinese default.
  try {
    const locRes = await fetch(new URL('/api/settings/describe', base), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookies.length > 0 ? { cookie: cookies } : {}),
      },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'settings/describe',
        payload: { args: {} },
      }),
    })
    if (locRes.ok) {
      const payload = asRecord(await locRes.json())
      const rpcResult = asRecord(payload?.result)
      if (rpcResult?.ok === true) {
        const loc = inspectLocaleSettings(rpcResult.value)
        if (loc.problems.length === 0) {
          const eff = loc.preference ?? 'auto'
          const note = loc.overriddenFromBase && loc.basePreference !== null
            ? ` (user override over base=${loc.basePreference}; Settings → Language → 中文 restores Chinese)`
            : ''
          console.log(`  locale: preference=${eff}${note}`)
        }
      }
    }
  } catch {
    // Non-fatal: headless/minimal profiles may omit settings/describe.
  }
}

if (failures > 0) {
  console.error(`\npreflight: ${failures} failure(s) — do NOT open this URL in a browser yet`)
  process.exit(1)
}
console.log('\npreflight: green — the page should boot; hand the URL over')
