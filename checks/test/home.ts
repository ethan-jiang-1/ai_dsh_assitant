import os from 'node:os'
import path from 'node:path'

/**
 * The test runner marks the home it created so a test can tell "the harness
 * pinned a temp home" from "the developer's shell leaked its own home".
 * The value is the same path as `DSH_HOME`.
 */
export const TEST_HOME_ENV = 'ASSISTANT_TEST_HOME'

/**
 * True only for the global default `<homedir>/.dsh`. An isolated home
 * (`runtime/harness-home`, a temp dir, an explicit `DSH_HOME`) is not ambient:
 * it is the supported way to run a test safely.
 */
export function isAmbientHome(home: unknown, homedir = os.homedir()): boolean {
  if (typeof home !== 'string' || home.trim() === '') return false
  if (typeof homedir !== 'string' || homedir.trim() === '') return false
  return path.resolve(home) === path.resolve(path.join(homedir, '.dsh'))
}
