import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  console.log(JSON.stringify(await b.evaluate(`Object.keys(window).filter(k=>/dsh|cordis|ctx|boot|session|module/i.test(k)).sort()`)))
  console.log(JSON.stringify(await b.evaluate(`(() => { const out={}; for (const k of Object.keys(window).filter(k=>/dsh|cordis|ctx|boot/i.test(k))) { const v=window[k]; out[k]= v===undefined?'undefined': v===null?'null': typeof v + ' ' + (typeof v==='object'?Object.keys(v).slice(0,40).join(','):String(v).slice(0,200)) } return out })()`), null, 2).slice(0,6000))
  console.log('moduleLoader', JSON.stringify(await b.evaluate(`(() => { const m=window.__ModuleLoader__; return m? {keys:Object.keys(m).slice(0,30), proto:Object.getOwnPropertyNames(Object.getPrototypeOf(m)).slice(0,30)} : null })()`)))
} finally { await b.settle() }
