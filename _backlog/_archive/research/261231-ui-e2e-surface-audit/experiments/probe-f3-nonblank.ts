import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser } from '../../../../probes/cdp/cdp-driver.ts'
import { waitForAppInteractive } from '../../../../probes/cdp/app-ready.ts'
const url = process.argv[2]; const out = process.argv[3] ?? '_backlog/research/261231-ui-e2e-surface-audit/experiments'; mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const b = await launchCdpBrowser({ url, windowSize: '1600,1000', lang: 'zh-CN', scheme: 'light', evaluateTimeoutMs: 30000 })
let n = 0
const shot = async (name: string) => { n += 1; const f = `${String(n).padStart(2, '0')}-${name}.png`; writeFileSync(join(out, f), await b.captureScreenshot()); console.log('shot', f) }
const listInfo = async () => await b.evaluate(`(async () => { const j=await fetch('api/session/list',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method:'session/list',payload:{args:{_request:{}}}})}).then(r=>r.json()).catch(e=>({error:String(e)})); return j })()`)
try {
  for (let i = 0; i < 100; i++) { if (await b.evaluate(`Boolean(document.querySelector('[data-testid="dsha-footer-memory"]'))`)) break; await sleep(200) }
  await b.evaluate(`(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<40;i++){const c=[...document.querySelectorAll('button')].find(x=>['继续','Continue'].includes((x.textContent??'').trim())&&x.closest('[role="dialog"],dialog,[aria-modal="true"]')); if(c){c.click();break} await s(50)}})()`)
  await waitForAppInteractive(b)
  if (await b.evaluate('document.documentElement.dataset.dshaSurface') !== 'lobby') { await b.evaluate(`(() => { const a=document.querySelector('[data-testid="dsha-home-anchor"]'); if(a instanceof HTMLElement) a.click(); return true })()`); await sleep(500) }
  await b.evaluate(`(() => { const btn=document.querySelector('[data-testid="dsha-footer-team"]'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(500)
  await b.evaluate(`(() => { const btn=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='直接对话'); if(btn instanceof HTMLElement) btn.click(); return Boolean(btn) })()`); await sleep(900)
  const sid = await b.evaluate(`JSON.parse(localStorage.getItem('dsh.sessions.current')||'{}').sessionId`)
  console.log('sid before send', sid)
  console.log('before list', JSON.stringify(await listInfo()).slice(0,1500))
  const comp = '[data-composer-input][contenteditable="true"]'
  await b.evaluate(`(() => { const el=document.querySelector(${JSON.stringify(comp)}); if(!(el instanceof HTMLElement)) return false; el.focus(); return true })()`)
  await b.send('Input.insertText', { text: '收到请简短回复。' })
  await sleep(200)
  await shot('typed')
  const clicked = await b.evaluate(`(() => { const btn=document.querySelector('button[aria-label="发送消息"], button[aria-label="Send message"]'); if(btn instanceof HTMLButtonElement && !btn.disabled){btn.click(); return true} return false })()`)
  console.log('send clicked', clicked)
  let blank = null
  for (let i = 0; i < 20; i++) { await sleep(500); const li = await listInfo(); const item = li?.result?.value?.items?.find?.(x => x.sessionId === sid) ?? li?.result?.value?.items?.find?.(x => x.sessionId?.includes?.(sid?.slice(8))) ; if (item) { blank = item.blank; console.log('poll', i, 'blank', blank, 'title', item.title, 'running', item.running); if (blank === false) break } else { console.log('poll', i, 'no item', JSON.stringify(li).slice(0,200)) } }
  await shot('after-send')
  // stop generation if button exists
  const stopped = await b.evaluate(`(() => { const btn=[...document.querySelectorAll('button')].find(x=>/停止|Stop/.test((x.getAttribute('aria-label')||'')+' '+(x.textContent||''))); if(btn instanceof HTMLElement){btn.click(); return {clicked:true,text:(btn.textContent||'').trim(),aria:btn.getAttribute('aria-label')}} return {clicked:false} })()`)
  console.log('stopped', JSON.stringify(stopped))
  await sleep(500)
  console.log('list after', JSON.stringify(await listInfo()).slice(0,1200))
  await b.reload()
  const seq: unknown[] = []
  for (let i = 0; i < 50; i++) { await sleep(50); const s = await b.evaluate(`({surface:document.documentElement.dataset.dshaSurface,sel:JSON.parse(localStorage.getItem('dsh.sessions.current')||'{}').sessionId})`); if (seq.length === 0 || JSON.stringify(s) !== JSON.stringify(seq.at(-1))) { seq.push(s); console.log('SEQ', (i+1)*50, JSON.stringify(s)) } }
  await shot('after-reload')
  console.log('final', JSON.stringify(await b.evaluate(`({surface:document.documentElement.dataset.dshaSurface,sel:JSON.parse(localStorage.getItem('dsh.sessions.current')||'{}').sessionId})`)))
  console.log('DIAG', JSON.stringify({console:b.consoleProblems,exceptions:b.exceptions,failed:b.failedRequests}))
} finally { await b.settle() }
