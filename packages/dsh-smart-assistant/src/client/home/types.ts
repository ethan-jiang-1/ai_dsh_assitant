/** Pure serializable display props for `SourceLinkedReader`. */
export interface V4ReaderFact { readonly id: string; readonly text: string; readonly citation?: string | undefined; readonly active: boolean }
export interface V4ReaderVerifyRow { readonly label: string; readonly value: string; readonly ok?: boolean | undefined }
export interface V4ReaderScriptLine { readonly text: string; readonly highlight?: boolean | undefined }
export interface V4ReaderSourceLine { readonly lineNo?: number | undefined; readonly text: string; readonly highlight?: boolean | undefined }
export interface V4DraftTableRow { readonly cells: readonly string[]; readonly tag?: string | undefined; readonly highlight?: boolean | undefined }
export interface V4SourceLinkedReader {
  readonly dir?: string | undefined; readonly title: string; readonly attributionBadge?: string | undefined
  readonly bundleFiles?: readonly string[] | undefined; readonly activeFile?: string | undefined; readonly onSelectFile?: ((file: string) => void) | undefined
  readonly facts: readonly V4ReaderFact[]; readonly assumptions: readonly string[]; readonly recommendations: readonly string[]
  readonly fallbackMarkdown?: string | undefined; readonly verificationHeader?: string | undefined
  /** BUG-116: `seat-declared` renders as「席位自报」, never as a green mechanical verdict. */
  readonly verificationTrust?: 'host-recomputed' | 'seat-declared' | undefined
  readonly verificationTrustReason?: string | undefined
  readonly verificationRows: readonly V4ReaderVerifyRow[]; readonly scriptTitle?: string | undefined
  readonly scriptLines: readonly V4ReaderScriptLine[]; readonly sourceTitle?: string | undefined
  readonly sourceLines: readonly V4ReaderSourceLine[]
  readonly onSelectFact: (factId: string) => void; readonly onOpenCitation?: ((citation: string) => void) | undefined; readonly onClose?: (() => void) | undefined
}
