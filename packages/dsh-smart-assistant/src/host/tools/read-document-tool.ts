/**
 * `read_document` host tool registration (all 3 cabinet presets, read-only, fenced by
 * `checkHardGuardSync`).
 *
 * @module dsh-smart-assistant/host/tools/read-document-tool
 */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { expandTildePath } from '../../core/safety/index.ts'
import { resolveCanonicalSync, wrapUntrustedExternalContent } from '../../core/ifc/index.ts'
import { extractDocumentText } from '../../core/verify/index.ts'
import type { CabinetHostService } from '../service.ts'

export function registerReadDocumentTool(agent: Agent, host: CabinetHostService): () => void {
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'read_document',
    description: 'Read a text, Markdown, CSV, JSON, YAML, DOCX, XLSX, PPTX, or PDF document from the clean desk or authorized directories with line and page numbers (no shell required). Prefer this over the bare `read` for documents you open through tools (desk or authorized directories): it returns the line and page numbers a citation needs.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Path to the document file.' },
      start_line: { type: 'integer', description: '1-based starting line number (default 1).' },
      max_lines: { type: 'integer', description: 'Maximum lines to return (default 200, max 1000).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          path: { type: 'string', required: true },
          format: { type: 'string', required: true },
          totalLines: { type: 'integer', required: true },
          truncated: { type: 'boolean', required: true },
          omittedCells: { type: 'integer' },
          content: { type: 'string', required: true },
          error: { type: 'string' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.ok
          ? `[${value.format} | ${value.path} | lines=${value.totalLines}${value.truncated ? ' (truncated)' : ''}`
            + `${typeof value.omittedCells === 'number' && value.omittedCells > 0 ? ` ${value.omittedCells} cells omitted` : ''}]\n${value.content}`
          : `read_document error: ${value.error ?? 'unknown failure'}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: ({ file_path, start_line, max_lines }) => {
      const seat = host.resolveEffectiveSeat(agent)
      const cwd = host.resolveSessionCwd(agent)
      const canonical = resolveCanonicalSync(expandTildePath(file_path, host.userHome), cwd)
      const extracted = extractDocumentText(canonical, {
        ...(start_line !== undefined ? { startLine: start_line } : {}),
        ...(max_lines !== undefined ? { maxLines: max_lines } : {}),
      })
      if (extracted.ok) host.recordSessionFileRead(sid, canonical, cwd, seat.authorizedDirs.map(d => d.path))
      const isUntrusted = extracted.ok && host.isUntrustedReadTarget(canonical, cwd, seat)
      return Promise.resolve({
        ok: extracted.ok,
        path: extracted.path,
        format: extracted.format,
        totalLines: extracted.totalLines,
        truncated: extracted.truncated,
        ...(extracted.omittedCells !== undefined ? { omittedCells: extracted.omittedCells } : {}),
        content: isUntrusted ? wrapUntrustedExternalContent(`doc:${extracted.path}`, extracted.content) : extracted.content,
        ...(extracted.error !== undefined ? { error: extracted.error } : {}),
      })
    },
  }))
}
