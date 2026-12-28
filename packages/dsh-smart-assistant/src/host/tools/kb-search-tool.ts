/**
 * `kb_search` host tool registration (all 3 cabinet presets: lazy SQLite FTS5 + document-reader
 * over seat-permitted knowledge collections & topics).
 *
 * @module dsh-smart-assistant/host/tools/kb-search-tool
 */
import { join } from 'node:path'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isForbiddenAuthorizedDir, wrapUntrustedExternalContent } from '../../core/ifc/index.ts'
import type { CabinetHostService } from '../service.ts'
import {
  COMMON_SEARCH_OUTPUT_PROPS,
  propagateSelfAndAncestorsTaint,
  racePromiseWithAbort,
  renderSearchText,
} from './shared.ts'

export function registerKbSearchTool(agent: Agent, host: CabinetHostService): () => void {
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'kb_search',
    description: 'Search this seat\'s permitted read-only knowledge collections (shared/knowledge, seat knowledge, mounted collections, and seat topics) across Markdown, text, CSV, JSON, YAML, DOCX, XLSX, PPTX, and PDF files. Returns line/page-anchored snippets with sensitivity and trust labels. Before refusing a request that falls outside your clearance, search your own permitted collections here and report what you found (or that nothing matched).',
    parameters: {
      query: { type: 'string', required: true, description: 'Search terms (Chinese or English, treated strictly as data).' },
      collection: { type: 'string', description: 'Optional collection ID to restrict search scope.' },
      limit: { type: 'integer', description: 'Maximum hits to return (1..20, default 6).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ...COMMON_SEARCH_OUTPUT_PROPS,
          backend: { type: 'string', required: true },
          indexedFiles: { type: 'integer', required: true },
        },
      },
      render: renderSearchText,
    },
    isConcurrencySafe: () => true,
    timeoutMs: host.resolveToolTimeoutMs('kb_search', 30_000),
    execute: async ({ query, collection, limit }, exec) => {
      if (exec.signal.aborted) {
        return {
          ok: false,
          backend: 'sqlite-fts5',
          indexedFiles: 0,
          hitCount: 0,
          text: 'kb_search aborted.',
        }
      }
      const seat = host.resolveEffectiveSeat(agent)
      const collections = host.resolveSeatKnowledge(seat, true).filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
        userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir,
      }) === undefined)
      if (collections.length === 0) {
        return {
          ok: true,
          backend: 'sqlite-fts5',
          indexedFiles: 0,
          hitCount: 0,
          text: 'No knowledge collections are configured or populated for this seat.',
        }
      }
      const res = await racePromiseWithAbort(
        host.knowledgeIndex.search({
          query,
          collections,
          ...(collection !== undefined ? { collectionId: collection } : {}),
          limit: limit ?? 6,
          signal: exec.signal,
        }),
        exec.signal,
        'kb_search',
      )
      if (res.hits.length === 0) {
        return {
          ok: true,
          backend: res.backend,
          indexedFiles: res.indexedFiles,
          hitCount: 0,
          text: `No knowledge hits matched "${query}" across ${String(res.indexedFiles)} file(s).`,
        }
      }
      let touchedConfidential = false
      let touchedUntrusted = false
      const lines: string[] = []
      const cwd = host.resolveSessionCwd(agent)
      const colsById = new Map(collections.map(c => [c.id, c]))
      for (const hit of res.hits) {
        const hitCol = colsById.get(hit.collectionId)
        const hitAbs = hitCol !== undefined ? join(hitCol.rootPath, hit.relativePath) : undefined
        const isConfHit = hit.classification === 'confidential'
          || (hitAbs !== undefined && host.isConfidentialReadTarget(hitAbs, cwd, seat.id))
        const isUntrustedHit = hit.trust === 'external-untrusted'
          || (hitAbs !== undefined && host.isUntrustedReadTarget(hitAbs, cwd, seat))
        if (isConfHit) touchedConfidential = true
        if (isUntrustedHit) touchedUntrusted = true
        const effectiveCls = isConfHit ? 'confidential' : hit.classification
        const effectiveTrust = isUntrustedHit ? 'external-untrusted' : hit.trust
        const sectionTag = hit.sectionPath !== undefined && hit.sectionPath !== '' ? ` · §${hit.sectionPath}` : ''
        const line = `- [${hit.collectionId}] ${hit.relativePath}:L${hit.lineStart}-L${hit.lineEnd}${sectionTag} (${hit.format} | ${effectiveCls}/${effectiveTrust})\n${hit.snippet}`
        // BUG-891: keep attacker-controlled relativePath and sectionPath inside the untrusted frame.
        lines.push(isUntrustedHit
          ? wrapUntrustedExternalContent(`kb:${hit.collectionId}`, line)
          : line)
      }
      if (touchedConfidential) {
        const reason = `kb_search:${query.slice(0, 60)}`
        propagateSelfAndAncestorsTaint(host, sid, 'confidential', reason, `subagent:${reason}`)
      }
      if (touchedUntrusted) {
        const reason = `kb_search:untrusted:${query.slice(0, 60)}`
        propagateSelfAndAncestorsTaint(host, sid, 'untrusted', reason, `subagent:${reason}`)
      }
      return {
        ok: true,
        backend: res.backend,
        indexedFiles: res.indexedFiles,
        hitCount: res.hits.length,
        text: lines.join('\n\n'),
      }
    },
  }))
}
