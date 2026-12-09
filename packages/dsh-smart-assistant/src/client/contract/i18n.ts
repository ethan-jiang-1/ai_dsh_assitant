/** Reactive zh/en UI localization bound to DSH `ctx.locale`. */
import { useEffect, useState } from 'react'
import type { ClientContext } from './contracts'

export type ProductLang = 'zh' | 'en'
const holder: { source?: ClientContext['locale']; readonly listeners: Set<() => void> } = { listeners: new Set() }

export const resolveProductLang = (active: string | undefined): ProductLang =>
  typeof active !== 'string' || active.trim() === '' || active.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
export function currentProductLang(): ProductLang {
  const fromSource = holder.source?.getSnapshot?.().active
  if (typeof fromSource === 'string' && fromSource.trim() !== '') return resolveProductLang(fromSource)
  if (typeof document !== 'undefined' && typeof document.documentElement.lang === 'string' && document.documentElement.lang.trim() !== '') return resolveProductLang(document.documentElement.lang)
  return 'zh'
}
const notify = (): void => { for (const fn of [...holder.listeners]) fn() }
export function bindLocaleSource(locale: ClientContext['locale']): () => void {
  holder.source = locale; const unsub = locale?.subscribe?.(notify); notify()
  return () => { unsub?.(); if (holder.source === locale) { holder.source = undefined; notify() } }
}
export function useProductLang(): ProductLang {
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
  if (/changed on disk while editing/iu.test(s)) return tr('文件已被其他改动更新，请重新载入后再保存。', 'The file changed on disk; reload it before saving again.', lang)
  const seatId = /Invalid or duplicate seat id:\s*([^\s.]+)/iu.exec(s)?.[1]
  if (seatId != null) return tr(`席位 ID「${seatId}」无效或已存在。`, `Invalid or duplicate seat id: ${seatId}`, lang)
  if (/Commitment text cannot be empty/iu.test(s)) return tr('承诺内容不能为空。', 'Commitment text cannot be empty.', lang)
  if (/cannot be empty/iu.test(s) && /USER\.md|MEMORY\.md|SOUL\.md/iu.test(s)) return tr('记忆文件不能为空；请保留至少一条空白标记。', 'The memory file cannot be empty; keep an empty marker.', lang)
  if (/File key not allowed/iu.test(s)) return tr('不允许访问该文件。', 'This file is not allowed.', lang)
  return /failed to fetch|networkerror|load failed|fetch failed|err_internet_disconnected/iu.test(s)
    ? tr('网络连接失败，无法连接幕僚服务，请检查网络或服务状态后重试。', 'Network error: unable to reach Cabinet service. Please check your connection and retry.', lang) : s
}

export const pluralEn = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
