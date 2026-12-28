/**
 * Client compatibility exports for the shared CommonMark fence scanner.
 *
 * The fence/comment/paragraph state machine has one owner: `src/shared/markdown-scan.ts`.
 */
import { scanMarkdownLines, type ScannedMarkdownLine } from '../../shared/markdown-scan.ts'

export type MarkdownFenceLineState = ScannedMarkdownLine
export const scanMarkdownFenceLines = scanMarkdownLines
export {
  closesMarkdownFence,
  maskMultilineInlineCodeSpans,
  openMarkdownFence,
  type MarkdownFence,
} from '../../shared/markdown-scan.ts'
