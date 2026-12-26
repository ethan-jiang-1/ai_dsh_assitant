/**
 * Atomic replacement for machine-owned files: unique sibling temp file, fsync, then rename.
 *
 * @module src/core/safety/atomic-write
 */

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { open, mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

function temporaryPathFor(path: string): string {
  const unique = `${process.pid.toString(36)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return `${path}.${unique}.tmp`
}

/**
 * Write `content` to `path` atomically: a unique sibling temp, fsync, then rename into place.
 * Defaults to mode 0600 so owner-only state stays private across rewrites.
 */
export async function atomicWriteFile(path: string, content: string, mode = 0o600): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = temporaryPathFor(path)
  try {
    const handle = await open(temporary, 'w', mode)
    try {
      await handle.writeFile(content, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
  const directorySynced = await (async (): Promise<boolean> => {
    try {
      const directory = await open(dirname(path), 'r')
      try { await directory.sync() } finally { await directory.close() }
      return true
    } catch {
      return false
    }
  })()
  void directorySynced
}

/**
 * Synchronous atomic replacement (unique sibling temp + fsync + rename) for synchronous state commits.
 */
export function atomicWriteFileSync(path: string, content: string | Uint8Array, mode = 0o600): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = temporaryPathFor(path)
  try {
    const fd = openSync(temporary, 'w', mode)
    try {
      if (typeof content === 'string') {
        writeFileSync(fd, content, 'utf8')
      } else {
        writeFileSync(fd, content)
      }
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/**
 * Keep a sidecar that could not be parsed instead of overwriting it (BUG-154). The next write
 * would otherwise replace unreadable user data with an empty table and leave no trace.
 * @param path - absolute sidecar file.
 * @returns the backup path, or undefined when there was nothing (or nothing could be moved).
 */
export function quarantineCorruptFile(path: string): string | undefined {
  if (!existsSync(path)) return undefined
  const backup = `${path}.corrupt-${String(Date.now())}`
  try {
    renameSync(path, backup)
    return backup
  } catch {
    return undefined
  }
}
