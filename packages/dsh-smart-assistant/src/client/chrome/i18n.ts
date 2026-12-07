/** Reactive zh/en UI localization bound to DSH `ctx.locale`. */
import type { ClientContext } from './contracts'
import { reactSurface } from './runtime'

export type ProductLang = 'zh' | 'en'
const holder: { source?: ClientContext['locale']; readonly listeners: Set<() => void> } = { listeners: new Set() }

export const resolveProductLang = (active: string | undefined): ProductLang =>
  typeof active !== 'string' || active.trim() === '' || active.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
export function currentProductLang(): ProductLang {
  const fromSource = holder.source?.getSnapshot?.().active
  if (typeof fromSource === 'string' && fromSource.trim() !== '') return resolveProductLang(fromSource)
  if (typeof document !== 'undefined' && typeof document.documentElement?.lang === 'string' && document.documentElement.lang.trim() !== '') return resolveProductLang(document.documentElement.lang)
  return 'zh'
}
const notify = (): void => { for (const fn of [...holder.listeners]) fn() }
export function bindLocaleSource(locale: ClientContext['locale']): () => void {
  holder.source = locale; const unsub = locale?.subscribe?.(notify); notify()
  return () => { unsub?.(); if (holder.source === locale) { holder.source = undefined; notify() } }
}
export function useProductLang(): ProductLang {
  const { useEffect, useState } = reactSurface()
  const [lang, setLang] = useState<ProductLang>(currentProductLang)
  useEffect(() => {
    const sync = (): void => {
      const next = currentProductLang()
      setLang(prev => (prev === next ? prev : next))
    }
    sync()
    holder.listeners.add(sync)
    return () => {
      holder.listeners.delete(sync)
    }
  }, [])
  return lang
}
export const tr = (zhText: string, enText: string, lang: ProductLang = currentProductLang()): string => (
  lang === 'en' ? enText : zhText
)
export const useT = (): readonly [ProductLang, (zhText: string, enText: string) => string] => {
  const lang = useProductLang()
  return [lang, (z, e) => tr(z, e, lang)] as const
}
export const fmtErr = (e: unknown, lang: ProductLang = currentProductLang()): string => {
  const s = e instanceof Error ? e.message : String(e)
  if (/unknown session/iu.test(s)) return tr('原会话已归档或不存在。', 'Original thread no longer exists or was archived.', lang)
  return /failed to fetch|networkerror|load failed|fetch failed|err_internet_disconnected/iu.test(s)
    ? tr('网络连接失败，无法连接幕僚服务，请检查网络或服务状态后重试。', 'Network error: unable to reach Cabinet service. Please check your connection and retry.', lang) : s
}
