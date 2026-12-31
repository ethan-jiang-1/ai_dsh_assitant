import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]; const out = process.argv[3] ?? '_backlog/research/261231-ui-e2e-surface-audit/experiments'; mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
let n = 0
const shot = async (name: string) => { n += 1; const f = `${String(n).padStart(2, '0')}-${name}.png`; writeFileSync(join(out, f), await b.captureScreenshot()); console.log('shot', f) }
const vis = `(el => { if (!(el instanceof HTMLElement)) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' })`
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-team"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  await b.evaluate(`(() => { const btn=document.querySelector('[data-testid="dsha-footer-team"]'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(700)
  const add = async () => { await b.evaluate(`(() => { const btn=[...document.querySelectorAll('button')].filter(${vis}).find(x=>(x.textContent||'').trim()==='新增专席'); if(btn instanceof HTMLElement){btn.click(); return true} return false })()`); await sleep(400) }
  await add()
  await b.evaluate(`(() => { const d=document.querySelector('[data-testid="dsha-seat-form-advanced"]'); if(d instanceof HTMLDetailsElement) d.open=true; return Boolean(d) })()`); await sleep(200)
  await b.evaluate(`(() => { const set=(sel,v)=>{const el=document.querySelector(sel); if(!(el instanceof HTMLInputElement)) return false; const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set; setter?.call(el,v); el.dispatchEvent(new Event('input',{bubbles:true})); return true}; set('[data-testid="dsha-seat-display-name"]','巡检临时席位'); set('[data-testid="dsha-seat-role-summary"]','巡检临时职责'); set('[data-testid="dsha-seat-dir-path"]','relative/bad/path'); return true })()`); await sleep(200)
  await b.evaluate(`(() => { const btn=[...document.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(x=>(x.textContent||'').trim()==='保存'); if(btn instanceof HTMLElement){btn.click(); return true} return false })()`); await sleep(500)
  const beforeCancel = await b.evaluate(`document.querySelector('[data-testid="dsha-cab-notice"]')?.innerText || ''`)
  await b.evaluate(`(() => { const btn=[...document.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(x=>(x.textContent||'').trim()==='取消'); if(btn instanceof HTMLElement){btn.click(); return true} return false })()`); await sleep(400)
  const afterCancel = await b.evaluate(`document.querySelector('[data-testid="dsha-cab-notice"]')?.innerText || ''`)
  await shot('after-cancel')
  await add()
  const afterReopen = await b.evaluate(`({notice:document.querySelector('[data-testid="dsha-cab-notice"]')?.innerText || '', form:Boolean(document.querySelector('[data-testid="dsha-seat-form"]')), invalid:document.querySelector('[data-testid="dsha-seat-dir-path"]')?.getAttribute('aria-invalid') || null})`)
  await shot('after-reopen')
  console.log(JSON.stringify({beforeCancel, afterCancel, afterReopen}, null, 2))
  console.log('DIAG', JSON.stringify({console:b.consoleProblems,exceptions:b.exceptions,failed:b.failedRequests}))
} finally { await b.settle() }
