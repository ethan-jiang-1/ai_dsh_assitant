/**
 * Test-only preload: every Vitest worker file gets its own empty sealed DSH_HOME
 * under `<repo>/runtime/tmp/vitest/` and cleans it up when the worker exits.
 *
 * Overrides `DSH_HOME` unconditionally so no suite can accidentally read the
 * developer's default `~/.dsh` or persistent `runtime/harness-home`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_HOME_ENV } from './home.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmpRoot = path.join(repoRoot, 'runtime', 'tmp', 'vitest');
const workerBase = process.env.ASSISTANT_VITEST_RUN_DIR || tmpRoot;
fs.mkdirSync(workerBase, { recursive: true });

const home = fs.mkdtempSync(path.join(workerBase, 'assistant-test-home-'));
process.env.DSH_HOME = home;
process.env[TEST_HOME_ENV] = home;
process.env.ASSISTANT_INHERIT_CREDENTIALS = '0';

process.on('exit', () => {
  try {
    fs.rmSync(home, { recursive: true, force: true });
  } catch {
    /* a leaked temp dir under runtime/tmp/ is reclaimed by pnpm sweep */
  }
});
