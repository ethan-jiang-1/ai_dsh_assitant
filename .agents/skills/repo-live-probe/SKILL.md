---
name: repo-live-probe
description: How to prove that a model-visible change actually reaches the request — run a headless one-shot against the dev-task profile, unpack its session log, and inspect the assembled system prompt and tools. Use when a change touches prompt sections, tool descriptions, persona, or seat context and "the tests pass" is not enough.
whenToUse: Verifying model-visible surfaces end-to-end (system prompt sections, tools, seat persona, memory snapshot), measuring prompt section bytes, or reproducing a "the model did not see it" report. Not for pure-core logic — that is a unit test.
disable-model-invocation: true
---

# Live probe: read the request that actually went out

Tests prove the code; only the session log proves **what the model received**.

## The loop

1. **Build first** (`pnpm build`) if anything under `src/` changed — the composition consumes `lib/`.
2. **Run one command** (`tools/maintenance/live-probe.ts`, pure Node multi-frame zstd, isolated in `runtime/e2e/home` + `runtime/tmp/scratch/live-probe/`):
   ```sh
   pnpm probe:live -- "Do not call any tool; answer only from resident context."
   ```
   - Inspect an already-recorded log offline (no API key): `pnpm probe:live -- --inspect <path/to/session.v*.jsonl.zstd> [--json]`
   - Preview paths without running: `pnpm probe:live -- --dry-run "<task>"`
3. **Read the report**: `pnpm probe:live` diffs session directories before/after (never "newest"), unpacks the new `.jsonl.zstd` to `runtime/tmp/scratch/live-probe/probe.jsonl`, and prints event counts, `system/message` total & per-section bytes, tool calls/errors, and assistant preview.

## Hard-won details

- **A one-shot session has one request.** Prove resident context (`USER.md` / `MEMORY.md` snapshot) on the first request — ask for a no-tool answer so tool calls do not mask missing resident state.
- **Compare before/after builds** with `--json` on the same prompt task to diff exact section byte deltas.
- **For Web-only surfaces** (`cabinet-roster`, `/api/cabinet.*`, live seat rotation), `dev-task` disables `cabinet-roster`; use `pnpm e2e:ui` or `probes/cdp/` instead (`pnpm start` is for the user's dev home only).
- **When the probe disagrees with tests**, believe the probe and check why the test missed it (stale `lib/`, bypassed prompt assembly, or untested entry wiring).

## Done when

- [ ] `pnpm build` ran after the latest `src/` change (or `--inspect` analyzed an already-recorded `.jsonl.zstd` log).
- [ ] `pnpm probe:live` report printed event counts, `system/message` total & per-section bytes, tool calls/errors, and assistant preview from `runtime/e2e/home` (never the user's dev home).
- [ ] Every claimed model-visible change was verified in the unpacked request/log — not inferred from unit tests alone.
