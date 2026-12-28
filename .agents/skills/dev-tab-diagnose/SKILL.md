---
name: dev-tab-diagnose
description: Inspect a live dev Web UI instance launched by pnpm start when a human hits a popup/toast, lock contention, or UI glitch in the browser tab and switches back to ask what happened. Uses the generic, cross-DSH-repo probe (pnpm diagnose --live / pnpm dev:probe) and dev-only blackbox (@dsh-dev/tab-diag).
whenToUse: User reports an error, toast ("当前会话已被占用"), blank state, or unexpected behavior inside the launched dev browser tab; diagnosing session.lock contention or orphan dev instances.
disable-model-invocation: true
---

# Live Dev-Tab Incident Diagnosis (1-Command Convention)

When the user tests in the launched dev browser tab (`[dev:<port>] ...`) and switches back saying something went wrong, **do NOT guess or improvise 10 shell commands** — run the live probe first:

```sh
pnpm diagnose --live          # or: pnpm dev:probe (JSON: --json)
```

## What it reads (zero business coupling, safe across parallel DSH plugin repos)

1. **Workspace-scoped instance ledger vs live processes**: reads `runtime/state/start/instance-*.json` and cross-checks `lsof +D <home>` (never touching `~/.dsh` or sibling plugin repos), flagging any `orphan-dsh` processes outside the ledger.
2. **`session.lock` holders & contention risks**: maps every locked `session.lock` to its holder PID, port, `projcache` title, and optional repo-specific label (`tools/dev/dev-probe-adapter.ts`).
3. **Dev-only browser/host blackbox (`@dsh-dev/tab-diag`)**: exchanges the ledger URL's token for a session cookie and fetches `GET /api/dev-diag/snapshot` (falling back to `<home>/logs/dev-blackbox.jsonl`), showing recent browser `ui-alert` toasts, HTTP `>= 400` failures, JS `window-error`/`unhandled-rejection`, and Host `WARN`/`ERROR` logs across all DSH subsystems.
4. **Recent sessions & `server.log` tail**: decodes recent `.jsonl.zstd` turns and prints the latest `server.log` lines with tokens/secrets redacted.

## Common actions after probing

- **Orphan lock contention (`orphan-dsh` holding `session.lock`)**: run `pnpm start -- --fresh` (calls `instance.ts --stop-home-holders` to cleanly stop all DSH holders on `runtime/harness-home` before launching a fresh single instance).
- **Need full multi-seat / matter trajectory smells**: run `pnpm diagnose --cabinet` (offline deep reconstruction, see [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)).

## Done when

- [ ] `pnpm diagnose --live` (or `--json`) was run and its instance ledger, `session.lock`, blackbox, and redacted `server.log` findings are cited.
- [ ] Any orphan holder or defect is either cleared (`pnpm start -- --fresh`) or filed via `report-bug` — never guessed from unprobed logs.
- [ ] `~/.dsh` and sibling plugin repos were untouched.
