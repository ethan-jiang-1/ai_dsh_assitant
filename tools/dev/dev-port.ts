/**
 * The dev Web's stable default port and its `ASSISTANT_DEV_PORT` override.
 *
 * The dev channel owns one port so a restarted instance hands back the same URL; the sibling
 * deep-research run channel owns 3083 and DSH's own web default is 3080. `0` still asks the OS
 * for a free port (the E2E world does that so it never competes with the user's dev instance).
 */
import { fileURLToPath } from 'node:url'

/** Default listen port for the dev Web instance. */
export const DEFAULT_DEV_PORT = 3085

/**
 * Resolve the port the dev Web should listen on.
 * @param raw - the `ASSISTANT_DEV_PORT` value; unset or empty falls back to the default.
 * @returns a port in 0..65535, where 0 means "let the OS pick a free port".
 * @throws when the value is not an integer port in range.
 */
export function resolveDevPort(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_DEV_PORT
  if (!/^\d+$/.test(raw)) {
    throw new Error(`ASSISTANT_DEV_PORT must be an integer 0..65535 (got ${JSON.stringify(raw)})`)
  }
  const port = Number(raw)
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error(`ASSISTANT_DEV_PORT must be an integer 0..65535 (got ${JSON.stringify(raw)})`)
  }
  return port
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(resolveDevPort(process.env.ASSISTANT_DEV_PORT))
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}
