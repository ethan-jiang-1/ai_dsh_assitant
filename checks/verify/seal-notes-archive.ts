#!/usr/bin/env node
/**
 * Verify and append-seal the frozen Agent Note archive (`notes/archived/manifest.json`).
 *
 * Default (no argument) is a read-only parity check; `--write` first proves every existing seal
 * still matches, then appends hashes for newly archived artifacts and never rewrites an old one.
 * Gate 16 runs the read-only path, so a sealed artifact that changed fails `pnpm verify`.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  noteArchiveArtifactProblems,
  noteArchiveExtensionProblems,
  noteContentHash,
  parseNoteArchiveManifest,
  readArchivedArtifacts,
  renderNoteArchiveManifest,
} from '../gates/notes.ts'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const notesRoot = join(repoRoot, 'notes')
const manifestPath = join(notesRoot, 'archived', 'manifest.json')

const args = process.argv.slice(2)
const writeMode = args.length === 1 && args[0] === '--write'
if (args.length > 0 && !writeMode) {
  console.error('verify-notes-archive: usage: node checks/verify/seal-notes-archive.ts [--write]')
  process.exit(1)
}

const artifactProblems = noteArchiveArtifactProblems({ notesRoot })
if (artifactProblems.length > 0) {
  console.error('verify-notes-archive: archive artifacts are not valid:')
  for (const problem of artifactProblems) console.error(`  ${problem}`)
  console.error('verify-notes-archive: fix the archive first; a sealed artifact may only change through a new note, never an edit')
  process.exit(1)
}

const artifacts = readArchivedArtifacts({ notesRoot })
const baseline = existsSync(manifestPath)
  ? parseNoteArchiveManifest(readFileSync(manifestPath, 'utf8')).files
  : {}
const extensionProblems = noteArchiveExtensionProblems(baseline, artifacts)
if (extensionProblems.length > 0) {
  console.error('verify-notes-archive: refusing to seal over a changed or missing artifact:')
  for (const problem of extensionProblems) console.error(`  ${problem}`)
  process.exit(1)
}

const files: Record<string, string> = { ...baseline }
const added: string[] = []
for (const [rel, content] of [...artifacts].sort(([left], [right]) => left.localeCompare(right))) {
  if (files[rel] !== undefined) continue
  files[rel] = noteContentHash(content)
  added.push(rel)
}

if (writeMode) {
  // Write beside the manifest and rename, so an interrupted seal cannot leave a truncated manifest
  // (which would make every sealed artifact unverifiable). A leftover temp file fails gate 16 loudly.
  const temporaryPath = `${manifestPath}.tmp`
  writeFileSync(temporaryPath, renderNoteArchiveManifest(files), 'utf8')
  renameSync(temporaryPath, manifestPath)
  console.log(`verify-notes-archive: sealed ${added.length} new artifact(s), ${Object.keys(files).length} sealed in total.`)
  for (const rel of added) console.log(`  + notes/archived/${rel}`)
} else if (added.length > 0) {
  console.error('verify-notes-archive: unsealed archived artifacts:')
  for (const rel of added) console.error(`  notes/archived/${rel}`)
  console.error('verify-notes-archive: run `pnpm verify-notes-archive --write` to append the seal')
  process.exit(1)
} else {
  console.log(`verify-notes-archive: ${Object.keys(files).length} sealed artifact(s), all hashes match.`)
}
