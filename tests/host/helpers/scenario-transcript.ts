/**
 * Transcript helpers for committed scenario directories (`tests/fixtures/scenarios/<name>/`).
 *
 * A committed `session[.vN].jsonl` is both the `dsh-llm-replay` input and the expected persisted
 * output: the harvested raw logs go through {@link normalizeTranscript}, and replay mode compares the
 * result byte-for-byte against the committed files (normalization fixed point, per
 * `vendor/dsh/snapshots/AGENTS.md`). Only typed tokens absorb volatility — vendor's `{{cwd}}` /
 * `{{session:N}}` / `{{system}}` / `{{tools}}`, plus this repo's `{{dshHome}}` / `{{tempRoot}}` /
 * `{{sourceRoot}}` roots and `{{timestamp}}` for the wall-clock `time-context` section
 * (`docs/testing.md` §一.2 classifies the clock as a mockable boundary).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSessionLog } from '@deepseek-ai/dsh-llm-replay'
import { normalizeSessionSnapshot, redactSessionSnapshotIds } from '@deepseek-ai/dsh-session-snapshot'
import { REPO_ROOT, scenarioFixturePaths } from './real-cabinet-harness.ts'

export const SCENARIOS_ROOT = join(REPO_ROOT, 'tests', 'fixtures', 'scenarios')

/** ISO-8601 instants written by the wall-clock boundary (`time-context`). */
const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g

/** Volatile filesystem roots of one harness run, replaced with typed tokens. */
export interface TranscriptRoots {
  readonly dshHome: string
  readonly tempRoot: string
}

/** One committed scenario directory and its selected fixture roles. */
export interface ScenarioDirectory {
  readonly name: string
  readonly dir: string
  readonly primary: string
  readonly children: readonly string[]
}

/** Resolve a scenario directory's committed roles through the vendor canonical grammar. */
export function loadScenarioDirectory(name: string): ScenarioDirectory {
  const dir = join(SCENARIOS_ROOT, name)
  readdirSync(dir)
  const paths = scenarioFixturePaths(dir)
  return { name, dir, primary: paths.primary, children: paths.children }
}

/** Replace the run's absolute roots and wall-clock instants with typed tokens (idempotent). */
export function stabilizeTranscript(log: string, roots: TranscriptRoots): string {
  return log
    .split(roots.dshHome).join('{{dshHome}}')
    .split(roots.tempRoot).join('{{tempRoot}}')
    .split(REPO_ROOT).join('{{sourceRoot}}')
    .replace(ISO_TIMESTAMP_RE, '{{timestamp}}')
}

/**
 * Normalize one scenario's harvested raw logs (primary first, children in ordinal order) into the
 * committed fixture form — the same function is the write-back (refresh) and the comparison (replay),
 * so the fixed point is `f(harvest) === committed`.
 *
 * This mirrors vendor's `writeSessionFixtures` (`vendor/dsh/snapshots/session/headless.snapshot.ts`):
 * per-role `normalizeSessionSnapshot` keeps the header `version` (so the file stays a valid
 * `dsh-llm-replay` input), drops `seq`/`time` envelopes and scrubs prompt/tool-schema bulk; the
 * cross-log `redactSessionSnapshotIds` then assigns `{{session:N}}` / `{{message:N}}` by first-seen
 * order so the parent and its children share identity tokens. The comparison-only
 * `normalizeSessionSnapshots` is deliberately NOT used: it strips `version` to compare a v3 input with
 * its v4 migration and therefore cannot be replayed.
 */
export function normalizeTranscript(
  rawLogs: readonly string[],
  roots: TranscriptRoots & { readonly cwd: string },
): string[] {
  const perRole = rawLogs.map(log => normalizeSessionSnapshot(log, { sessionIds: [], cwd: roots.cwd }))
  return tokenizeDomainIds(redactSessionSnapshotIds(perRole)).map(log => stabilizeTranscript(log, roots))
}

/**
 * Cabinet domain identities — `mtr-` (matter), `dsp-` (dispatch), `mp-` (memory proposal), `pin-`
 * (seat pin) — are `randomUUID()` slices minted per run (`roster-bridge.ts`, `proposals.ts`,
 * `cabinet-routes.ts`). Vendor's redactor only knows UUIDs and job ids, so this repo owns their typed
 * tokens: `{{mtr:1}}`, `{{dsp:1}}`, … by first-seen order across every role, preserving the
 * relationship (one matter id in Lobby and Matter logs → one token). The pattern is prefix + exact
 * hex shape, so ordinary prose is never touched (`vendor/dsh/snapshots/AGENTS.md`).
 */
const DOMAIN_ID_RE = /\b(mtr|dsp|mp|pin)-[0-9a-f]{8}(?:-[0-9a-f]{1,3})?\b/g

/** Replace cabinet domain identities with typed first-seen tokens across one scenario's logs. */
export function tokenizeDomainIds(logs: readonly string[]): string[] {
  const tokenByValue = new Map<string, string>()
  const nextByPrefix = new Map<string, number>()
  const claim = (match: string, prefix: string): string => {
    const existing = tokenByValue.get(match)
    if (existing !== undefined) return existing
    const next = (nextByPrefix.get(prefix) ?? 0) + 1
    nextByPrefix.set(prefix, next)
    const token = `{{${prefix}:${next}}}`
    tokenByValue.set(match, token)
    return token
  }
  return logs.map(log => log.replace(DOMAIN_ID_RE, (match, prefix: string) => claim(match, prefix)))
}

/** Text of the `user`-sourced messages in one projected session log, in log order. */
export function userMessages(log: string): string[] {
  return parseSessionLog(log).flatMap((event) => {
    if (event.type !== 'user/message') return []
    const data = event.data as { source?: { kind?: unknown }; content?: unknown }
    if (data.source?.kind !== 'user' || !Array.isArray(data.content)) return []
    return [data.content
      .filter((block): block is { type: 'text'; text: string } => (
        typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text'
        && typeof (block as { text?: unknown }).text === 'string'))
      .map(block => block.text)
      .join('\n')]
  })
}

/** Read every committed role of a scenario directory (primary first, children in ordinal order). */
export function readCommittedTranscript(scenario: ScenarioDirectory): string[] {
  return [scenario.primary, ...scenario.children].map(path => readFileSync(path, 'utf8'))
}

/**
 * Snapshot anti-poisoning guard (DSH 0.2.2 `snapshot-replay` lesson):
 * reject any harvested or committed session log containing an `UNKNOWN_TOOL` / `ToolNotFoundError`
 * `tool/result`. Otherwise a missing tool registration can be silently baked into committed
 * fixtures during `DSH_SNAPSHOT=refresh` and then replayed as "green".
 */
export function assertNoUnknownToolInTranscript(rawLogs: readonly string[], labels?: readonly string[]): void {
  const poisoned: string[] = []
  for (const [index, log] of rawLogs.entries()) {
    const label = labels?.[index] ?? `role[${String(index)}]`
    for (const event of parseSessionLog(log)) {
      if (event.type !== 'tool/result') continue
      const data = event.data as {
        message?: {
          toolCallId?: string
          isError?: boolean
          content?: ReadonlyArray<{ type?: string; text?: string }>
          error?: { message?: string; info?: { code?: string; name?: string } }
        }
      }
      const msg = data.message
      const code = msg?.error?.info?.code
      const name = msg?.error?.info?.name
      const rawContent = msg?.content
      const items: ReadonlyArray<{ readonly text?: unknown }> = Array.isArray(rawContent)
        ? (rawContent as ReadonlyArray<{ readonly text?: unknown }>)
        : []
      const text = items.map(c => (typeof c.text === 'string' ? c.text : '')).join('\n')
      if (
        code === 'UNKNOWN_TOOL'
        || name === 'ToolNotFoundError'
        || /\bUNKNOWN_TOOL\b|ToolNotFoundError|Unknown tool:/i.test(text)
      ) {
        poisoned.push(`${label} (callId=${msg?.toolCallId ?? '?'}): ${code ?? name ?? text.slice(0, 120)}`)
      }
    }
  }
  if (poisoned.length > 0) {
    throw new Error(`Refusing to accept or refresh snapshot poisoned with UNKNOWN_TOOL:\n- ${poisoned.join('\n- ')}`)
  }
}
