import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  console.log('boot keys', JSON.stringify(await b.evaluate(`Object.keys(window.__DSH_BOOT__)`)))
  console.log('entries sample', JSON.stringify(await b.evaluate(`(() => { const e=window.__DSH_BOOT__.entries; const arr=Array.isArray(e)?e:Object.entries(e||{}); return {type:Array.isArray(e)?'array':typeof e, len:arr.length, sample:arr.slice(0,2).map(x=>JSON.stringify(x).slice(0,500))} })()`)).slice(0,4000))
  console.log('entry keys', JSON.stringify(await b.evaluate(`(() => { const e=window.__DSH_BOOT__.entries; const arr=Array.isArray(e)?e:Object.values(e||{}); return arr.slice(0,4).map(x=>Object.keys(x||{})) })()`)))
  console.log('boot all', JSON.stringify(await b.evaluate(`Object.fromEntries(Object.entries(window.__DSH_BOOT__).filter(([k])=>k!=='entries').map(([k,v])=>[k, typeof v==='object' && v ? Object.keys(v).slice(0,20) : String(v).slice(0,200)]))`)))
} finally { await b.settle() }
