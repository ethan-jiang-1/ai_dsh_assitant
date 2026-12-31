import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'

const url = process.argv[2]
const out = process.argv[3] ?? '_backlog/research/261231-ui-e2e-surface-audit/experiments'
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
let n = 0
const shot = async (name: string) => { n += 1; const f = `${String(n).padStart(2, '0')}-${name}.png`; writeFileSync(join(out, f), await b.captureScreenshot()); console.log('shot', f) }

const readState = async (label: string) => {
  const v = await b.evaluate(`(async () => {
    let api = null
    try {
      const r = await fetch('api/cabinet.state')
      const j = await r.json()
      api = { ok: r.status, seats: (j.manifest?.seats ?? []).map(s => ({ id: s.id, primary: s.primary === true, currentSessionId: s.currentSessionId })) }
    } catch (e) { api = { error: String(e) } }
    const keys = Object.keys(localStorage)
    const selection = keys.filter(k => /session|current|dsh/i.test(k)).map(k => ({ k, v: (localStorage.getItem(k) ?? '').slice(0, 500) }))
    return { surface: document.documentElement.dataset.dshaSurface, title: document.title, keys, selection, api }
  })()`)
  console.log('STATE', label, JSON.stringify(v).slice(0, 6000))
  return v
}

try {
  for (let i = 0; i < 100; i += 1) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  await readState('initial')
  if (await b.evaluate('document.documentElement.dataset.dshaSurface') !== 'lobby') {
    await b.evaluate(`(() => { const a=document.querySelector('[data-testid="dsha-home-anchor"]'); if(a instanceof HTMLElement) a.click(); return true })()`); await sleep(700)
  }
  await b.evaluate(`(() => { const btn=document.querySelector('[data-testid="dsha-footer-team"]'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(600)
  await b.evaluate(`(() => { const btn=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='直接对话'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(1000)
  await shot('specialist-before-reload')
  await readState('after-direct')

  await b.reload()
  const seq: unknown[] = []
  for (let i = 0; i < 60; i += 1) {
    await sleep(50)
    const s = await b.evaluate(`({ surface: document.documentElement.dataset.dshaSurface, title: document.title, sel: localStorage.getItem('dsh.sessions.current') })`)
    if (seq.length === 0 || JSON.stringify(s) !== JSON.stringify(seq.at(-1))) { seq.push(s); console.log('SEQ', (i + 1) * 50, JSON.stringify(s)) }
    if (s.surface === 'specialist' && !n) { await shot('flash-specialist') }
  }
  await sleep(500)
  await shot('after-reload')
  await readState('after-reload')
  console.log('DIAG', JSON.stringify({ console: b.consoleProblems, exceptions: b.exceptions, failed: b.failedRequests }))
} finally { await b.settle() }
