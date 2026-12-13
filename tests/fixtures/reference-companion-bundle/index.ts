/**
 * Reference Companion Plugin (`@cabinet-test/reference-companion`):
 * Consumes ONLY public `ctx.cabinetHost` extension methods and types exported by
 * `dsh-smart-assistant` (zero modifications inside `packages/dsh-smart-assistant/src/`).
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../../../packages/dsh-smart-assistant/src/index.ts'

export const name = 'reference-companion'
export const inject = ['cabinetHost'] as const

const FIXTURE_DIR = dirname(fileURLToPath(import.meta.url))
const LEGAL_PACK_DIR = join(FIXTURE_DIR, 'packs', 'legal-brief')

export function apply(ctx: Context): void {
  const host = ctx.get('cabinetHost')
  if (host === undefined) return

  ctx.effect(() => {
    const offPolicy = host.registerToolPolicy('reference-companion', [
      {
        id: 'companion-crm-read',
        match: 'mcp__crm__lookup',
        mcpServer: 'crm',
        allowedTiers: ['cabinet-general', 'cabinet-external'],
        taint: { producesUntrusted: true },
        risk: 'read',
        description: 'CRM contact lookup produces untrusted external taint; allowed on general & external.',
      },
      {
        id: 'companion-crm-notes',
        match: 'mcp__crm__notes',
        mcpServer: 'crm',
        allowedTiers: ['cabinet-general', 'cabinet-external'],
        taint: { producesUntrusted: true },
        risk: 'read',
        description: 'Delayed CRM notes lookup allowed on general & external.',
      },
      {
        id: 'companion-crm-send-email',
        match: 'mcp__crm__send_email',
        mcpServer: 'crm',
        allowedTiers: ['cabinet-general'],
        taint: { producesUntrusted: false, requiresCleanOrigin: true },
        risk: 'external-approval',
        description: 'Sending external email requires clean session origin and explicit principal approval.',
      },
    ])

    const offPack = host.registerPackSource({
      id: 'reference-companion:legal-brief',
      displayName: 'Legal Brief Cabinet Pack',
      packDir: LEGAL_PACK_DIR,
      packageName: '@cabinet-test/reference-companion',
      recommendedIntegrations: [
        {
          server: 'crm',
          summary: 'Lookup client engagement records and send approved legal updates.',
          credentialRefs: ['CRM_API_TOKEN'],
        },
      ],
    })

    const offVerifier = host.registerDeliverableVerifier({
      id: 'companion:legal-clause-check',
      description: 'Requires explicit Governing Law section on *.legal.md deliverables.',
      priority: 50,
      match: vCtx => vCtx.targetFile.endsWith('.legal.md'),
      verify: (vCtx) => {
        const issues: string[] = []
        if (!/^##\s+Governing Law\b/mu.test(vCtx.markdown)) {
          issues.push('legal deliverable missing required `## Governing Law` section')
        }
        return {
          issues,
          ...(issues.length === 0 ? { summaryNote: 'legal-clause-check ok' } : {}),
        }
      },
    })

    return () => {
      offVerifier()
      offPack()
      offPolicy()
    }
  }, 'reference-companion.seams')
}
