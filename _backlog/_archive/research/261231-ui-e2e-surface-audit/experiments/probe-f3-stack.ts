import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]; const out = process.argv[3] ?? '_backlog/research/261231-ui-e2e-surface-audit/experiments'; mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const preload = `(() => {
  window.__setlog = []; window.__fetchlog = [];
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function(k, v) {
    try { if (k === 'dsh.sessions.current') window.__setlog.push({ t: Math.round(performance.now()), v: String(v), stack: new Error().stack?.slice(0, 4000) }) } catch {}
    return origSet.call(this, k, v);
  };
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    try {
      const u = String(args[0]); const init = args[1] || {};
      if (init && init.method === 'POST') window.__fetchlog.push({ t: Math.round(performance.now()), url: u, body: String(init.body || '').slice(0, 1000) });
      const r = await origFetch(...args);
      if (init && init.method === 'POST' && /session|workspace/i.test(u)) { const c = r.clone(); c.text().then(t => { try { window.__fetchlog.push({ t: Math.round(performance.now()), response: t.slice(0, 800) }) } catch {} }); }
      return r;
    } catch (e) { window.__fetchlog.push({ error: String(e) }); throw e }
  };
})()`
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000, preloadScript: preload })
let n = 0
const shot = async (name: string) => { n += 1; const f = `${String(n).padStart(2, '0')}-${name}.png`; writeFileSync(join(out, f), await b.captureScreenshot()); console.log('shot', f) }
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  if (await b.evaluate('document.documentElement.dataset.dshaSurface') !== 'lobby') { await b.evaluate(`(() => { const a=document.querySelector('[data-testid="dsha-home-anchor"]'); if(a instanceof HTMLElement) a.click(); return true })()`); await sleep(600) }
  await b.evaluate(`(() => { const btn=document.querySelector('[data-testid="dsha-footer-team"]'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(500)
  await b.evaluate(`(() => { const btn=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='直接对话'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(800)
  await b.evaluate('window.__setlog = []; window.__fetchlog = []')
  await b.reload()
  await sleep(2000)
  console.log('SETLOG', JSON.stringify(await b.evaluate('window.__setlog || []')).slice(0, 12000))
  console.log('FETCHLOG', JSON.stringify(await b.evaluate('window.__fetchlog || []')).slice(0, 8000))
  console.log('state', JSON.stringify(await b.evaluate(`({surface:document.documentElement.dataset.dshaSurface, sel:localStorage.getItem('dsh.sessions.current')})`)))
  await shot('after-reload')
  console.log('DIAG', JSON.stringify({console:b.consoleProblems,exceptions:b.exceptions,failed:b.failedRequests}))
} finally { await b.settle() }
