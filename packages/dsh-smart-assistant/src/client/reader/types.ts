import type { ReactNode } from 'react'

/** Pure serializable display props for `SourceLinkedReader`. */
export interface V4ReaderFact { id: string; text: string; citation?: string | undefined; active: boolean }
export interface V4ReaderVerifyRow { label: string; value: string; ok?: boolean | undefined }
export interface V4ReaderScriptLine { text: string; highlight?: boolean | undefined }
export interface V4ReaderSourceLine { lineNo?: number | undefined; text: string; highlight?: boolean | undefined }
export interface V4DraftTableRow { cells: readonly string[]; tag?: string | undefined; highlight?: boolean | undefined }
export interface V4SourceLinkedReader {
  dir?: string | undefined
  title: string
  attributionBadge?: string | undefined
  bundleFiles?: readonly string[] | undefined
  activeFile?: string | undefined
  onSelectFile?: ((file: string) => void) | undefined
  facts: readonly V4ReaderFact[]
  assumptions: readonly string[]
  recommendations: readonly string[]
  fallbackMarkdown?: string | undefined
  verificationHeader?: string | undefined
  /** BUG-116: `seat-declared` renders as「席位自报」, never as a green mechanical verdict. */
  verificationTrust?: 'host-recomputed' | 'seat-declared' | undefined
  verificationTrustReason?: string | undefined
  verificationRows: readonly V4ReaderVerifyRow[]
  scriptTitle?: string | undefined
  scriptLines: readonly V4ReaderScriptLine[]
  sourceTitle?: string | undefined
  sourceTruncated?: boolean | undefined
  /** The bundle's primary preview was cut at the host character cap. */
  contentTruncated?: boolean | undefined
  sourceLines: readonly V4ReaderSourceLine[]
  onSelectFact: (factId: string) => void
  onOpenCitation?: ((citation: string) => void) | undefined
  onClose?: (() => void) | undefined
  error?: string | undefined
  loading?: boolean | undefined
  onRetry?: (() => void) | undefined
  headerExtra?: ReactNode | undefined
  onBackToChat?: (() => void) | undefined
}
