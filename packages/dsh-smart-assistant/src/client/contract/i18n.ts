/** Reactive zh/en UI localization bound to DSH `ctx.locale`. */
import { useEffect, useState } from 'react'
import type { ClientContext } from './contracts'

export type ProductLang = 'zh' | 'en'
const holder: { source?: ClientContext['locale']; readonly listeners: Set<() => void> } = { listeners: new Set() }

const CJK_RE = /[\u4e00-\u9fff]/u
const ASCII_WORD_RE = /[A-Za-z]{2,}/u

export const resolveProductLang = (active: string | undefined): ProductLang =>
  typeof active !== 'string' || active.trim() === '' || active.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
export function currentProductLang(): ProductLang {
  const fromSource = holder.source?.getSnapshot?.().active
  if (typeof fromSource === 'string' && fromSource.trim() !== '') return resolveProductLang(fromSource)
  if (typeof document !== 'undefined' && typeof document.documentElement.lang === 'string' && document.documentElement.lang.trim() !== '') {
    return resolveProductLang(document.documentElement.lang)
  }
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

const ERROR_CODE_LABELS: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  invalid_json: ['请求格式有误，请刷新页面后重试。', 'Invalid request payload. Please refresh and retry.'],
  missing_required: ['请填写必填内容后再提交。', 'Please fill in all required fields before submitting.'],
  invalid_action: ['当前操作不受支持，请刷新后重试。', 'Unsupported action. Please refresh and retry.'],
  invalid: ['提交内容有误，请检查后重试。', 'Invalid request. Check your input and retry.'],
  conflict: ['当前状态已发生变化，请刷新后再试。', 'Conflict: state changed; refresh and retry.'],
  invalid_request: ['请求未能完成，请检查后重试。', 'Request could not be completed. Check your input and retry.'],
  ABORTED: ['操作已取消。', 'Operation aborted.'],
  MODEL_UNAVAILABLE: ['当前没有可用的对话模型。', 'No chat model is available.'],
  MODEL_FAILED: ['对话模型调用失败，请稍后重试。', 'The chat model call failed; please retry.'],
  INVALID_OUTPUT: ['整理结果格式无效。', 'The organize result was not valid.'],
  LEASE_LOST: ['整理租约已失效，请重新发起。', 'The organize lease was lost; start it again.'],
  DUPLICATE_ACTIVE_RUN: ['已有一轮整理正在进行中。', 'An organize run is already active.'],
  INTERNAL_ERROR: ['后台整理内部错误，请稍后重试。', 'Internal organize error; please retry later.'],
  invalid_file_key: ['不允许访问该文件。', 'This file is not allowed.'],
  empty_file: ['文件内容不能为空，请保留至少一条有效内容或空白标记。', 'The file cannot be empty; keep at least one line or empty marker.'],
  invalid_commitments: ['承诺台账格式不正确，请保留合法条目或空白标记。', 'Commitments ledger must keep valid entries or the empty marker.'],
  file_modified: ['文件已被其他改动更新，请重新载入后再保存。', 'The file changed on disk; reload it before saving again.'],
  file_too_large: ['文件内容超出上限，请精简后再保存。', 'The file exceeds the maximum size limit.'],
  cap_exceeded: ['记忆内容超出容量上限，请精简后再保存。', 'Memory exceeds the capacity limit; trim it before saving.'],
  target_missing: ['目标条目不存在或已被修改，请刷新后重试。', 'Target item no longer exists or changed. Please refresh and retry.'],
  same_heading_conflict: ['已有同标题的常驻约定，已暂存等待你确认。', 'An existing standing rule shares this heading; queued for review.'],
  storage_unavailable: ['幕僚数据目录暂时不可用，请稍后重试。', 'Cabinet data directory is temporarily unavailable.'],
  storage_corrupt: ['记录文件暂时无法读取，请稍后重试或检查工作台。', 'Record storage could not be read. Please retry.'],
  conflict_not_found: ['未找到该条冲突记录，可能已处理。', 'Conflict record not found; it may already be resolved.'],
  conflict_resolved: ['该冲突已处理完毕，请刷新列表。', 'This conflict has already been resolved.'],
  confirm_untrusted_required: ['该内容来自外部网页或不可信来源，请勾选确认后再采纳。', 'Untrusted external source: confirm acknowledgement before accepting.'],
  confirm_confidential_required: ['该内容含涉密上下文，请勾选确认不含未脱敏机密后再采纳。', 'Confidential context: confirm no unredacted secrets leak before accepting.'],
  invalid_expected_sha256: ['文件校验值无效，请重新载入后再保存。', 'Invalid expected file checksum; reload before saving again.'],
  proposal_not_found: ['未找到该条建议，可能已处理或移除。', 'Proposal not found; it may have been processed.'],
  proposal_not_pending: ['该建议当前不在待处理状态，请刷新后查看。', 'This proposal is no longer pending.'],
  message_not_found: ['未找到对应的回复消息。', 'Original assistant message was not found.'],
  empty_extract: ['该条回复仅包含代码或受限链接，无可提取的长期记忆。', 'Reply contained only code blocks or restricted URLs.'],
  rejected_content: ['内容不符合记忆写入规范，请调整后再试。', 'Content was rejected by memory safety rules.'],
  dream_unavailable: ['后台整理服务暂时不可用，请稍后重试。', 'Background organize service is temporarily unavailable.'],
  INDEX_CORRUPT: ['整理索引已损坏，请先点击「重建索引」。', 'Organize index is corrupted; rebuild it first.'],
  needs_attention: ['该记录遇到外部修改冲突，请在「整理记录与恢复」中处理。', 'External changes conflicted with this operation; resolve it in recovery view.'],
  seat_not_found: ['未找到对应幕僚席位。', 'Advisor seat was not found.'],
  invalid_seat_id: ['席位编号格式无效或已存在，请更换。', 'Invalid or duplicate seat ID.'],
  invalid_preset_or_clearance: ['所选工作档位或保密级别无效。', 'Invalid preset tier or clearance level.'],
  invalid_authorized_dirs: ['授权目录路径无效或指向受禁目录。', 'Invalid or forbidden authorized directory.'],
  invalid_capabilities: ['席位能力配置无效，请检查后重试。', 'Invalid seat capabilities configuration.'],
  invalid_knowledge: ['知识库配置无效，请检查后重试。', 'Invalid knowledge collection configuration.'],
  primary_immutable: ['主入口幕僚不可停用，且须保持综合协调档与调度权限。', 'Primary seat cannot be disabled or downgraded from General tier.'],
  seat_busy: ['该幕僚正在办理任务或等待审批，请完成后再修改安全边界。', 'Advisor is busy or awaiting approval; wait before changing boundaries.'],
  rotation_required: ['调整能力或密级前，请先为该幕僚开启新会话。', 'Rotate this advisor onto a new session before changing tier or clearance.'],
  inbox_not_found: ['未找到该收件箱文件，可能已被处理。', 'Inbox file was not found.'],
  inbox_escaped: ['收件箱文件路径越界，已安全拦截。', 'Inbox file escapes the desk inbox boundary.'],
  inbox_already_handled: ['该收件箱文件已处理过，请勿重复派发。', 'Inbox file was already handled.'],
  no_primary_seat: ['当前没有可用的主入口幕僚。', 'No enabled primary seat is available.'],
  session_unavailable: ['会话服务暂时不可用，请稍后重试。', 'Session service is temporarily unavailable.'],
  dispatch_not_found: ['未找到该条协作任务记录。', 'Dispatch record was not found.'],
  invalid_depth_mode: ['思考深度参数无效。', 'Invalid depth mode.'],
  routine_not_found: ['未找到该项例行事务。', 'Routine was not found.'],
  matter_not_found: ['未找到该项专事，可能已归档。', 'Matter was not found or was archived.'],
  unsupported_target_action: ['当前条目状态不支持此操作。', 'This action is not available for the current item state.'],
  external_confidential_denied: ['公网外联档幕僚不能接入或拥有机密知识库。', 'External-tier seats cannot ingest or own confidential knowledge.'],
  source_not_found: ['原始文件已不存在，无法继续处理。', 'Source file is no longer available.'],
  invalid_desk_dir: ['所选工作台目录不符合安全要求，请换用独立干净目录。', 'Invalid desk directory. Please pick a separate clean folder.'],
  not_found: ['未找到目标内容或文件。', 'Target item or file was not found.'],
  escaped: ['目标路径超出允许范围，已安全拦截。', 'Target path escapes the allowed boundary.'],
  unreadable: ['目标文件无法读取或暂不支持预览。', 'Target file could not be read or previewed.'],
}

function readErrMeta(e: unknown): { code?: string; status?: number } {
  if (typeof e !== 'object' || e === null) return {}
  const rec = e as { errorCode?: unknown; status?: unknown }
  return {
    ...(typeof rec.errorCode === 'string' && rec.errorCode.trim() !== '' ? { code: rec.errorCode.trim() } : {}),
    ...(typeof rec.status === 'number' ? { status: rec.status } : {}),
  }
}

function statusFallback(status: number | undefined, lang: ProductLang): string | undefined {
  if (status === 400 || status === 422) return tr('提交内容有误，请检查后重试。', 'Invalid request. Please check your input and retry.', lang)
  if (status === 403) return tr('无权执行该操作。', 'Permission denied.', lang)
  if (status === 404) return tr('未找到目标内容，可能已被移除。', 'Item not found; it may have been removed.', lang)
  if (status === 409) return tr('当前状态已发生变化，请刷新后再试。', 'State changed; please refresh and retry.', lang)
  if (status === 503) return tr('服务暂时不可用，请稍后重试。', 'Service temporarily unavailable. Please retry.', lang)
  if (status !== undefined && status >= 500) return tr('服务处理异常，请稍后重试。', 'Server error. Please retry later.', lang)
  return undefined
}

export const fmtErr = (e: unknown, lang: ProductLang = currentProductLang()): string => {
  const { code, status } = readErrMeta(e)
  if (code !== undefined) {
    const mapped = ERROR_CODE_LABELS[code]
    if (mapped !== undefined) return tr(mapped[0], mapped[1], lang)
  }
  const s = e instanceof Error ? e.message : String(e)
  if (/unknown session/iu.test(s)) return tr('原会话已归档或不存在。', 'Original thread no longer exists or was archived.', lang)
  if (/changed on disk while editing/iu.test(s)) return tr('文件已被其他改动更新，请重新载入后再保存。', 'The file changed on disk; reload it before saving again.', lang)
  const seatId = /Invalid or duplicate seat id:\s*([^\s.]+)/iu.exec(s)?.[1]
  if (seatId != null) return tr(`席位编号「${seatId}」无效或已存在。`, `Invalid or duplicate seat id: ${seatId}`, lang)
  if (/Commitment text cannot be empty/iu.test(s)) return tr('承诺内容不能为空。', 'Commitment text cannot be empty.', lang)
  if (/cannot be empty/iu.test(s) && /USER\.md|MEMORY\.md|SOUL\.md/iu.test(s)) {
    return tr('记忆文件不能为空；请保留至少一条空白标记。', 'The memory file cannot be empty; keep an empty marker.', lang)
  }
  if (/File key not allowed/iu.test(s)) return tr('不允许访问该文件。', 'This file is not allowed.', lang)
  if (/failed to fetch|networkerror|load failed|fetch failed|err_internet_disconnected/iu.test(s)) {
    return tr('网络连接失败，无法连接幕僚服务，请检查网络或服务状态后重试。', 'Network error: unable to reach Cabinet service. Please check your connection and retry.', lang)
  }
  if (/^HTTP\s+\d{3}$/iu.test(s.trim())) {
    const st = Number(s.trim().slice(5))
    const fb = statusFallback(st, lang)
    if (fb !== undefined) return fb
  }
  if (lang === 'zh' && !CJK_RE.test(s) && ASCII_WORD_RE.test(s)) {
    return statusFallback(status, 'zh') ?? '操作未能完成，请稍后重试。'
  }
  if (lang === 'en' && CJK_RE.test(s)) {
    return statusFallback(status, 'en') ?? 'Operation could not be completed. Please retry.'
  }
  return s
}

export const pluralEn = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
