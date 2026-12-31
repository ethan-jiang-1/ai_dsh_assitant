import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  const r = await b.evaluate(`(async () => {
    const e = performance.getEntriesByType('resource').map(x=>x.name).find(n => n.includes('dsh-smart-assistant/client.js'))
    if (!e) return { err: 'no script' }
    const t = await fetch(e).then(r => r.text())
    const lines = t.split('\\n')
    return { url: e.slice(0,300), lineCount: lines.length, target: lines[11255]?.slice(0,2000), around: lines.slice(11248,11264).join('\\n').slice(0,5000) }
  })()`)
  console.log(JSON.stringify(r, null, 2).slice(0, 9000))
} finally { await b.settle() }
