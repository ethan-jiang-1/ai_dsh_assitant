---
name: dev-startup
description: How this repo's dev Web instance starts — the one command, the stage-by-stage path with the per-stage cost, what keeps a start fast (instance reuse), what invalidates it, and how to measure a regression instead of guessing. Use when asked to start or restart the dev instance or the plugin's dev Web, when a start feels slow, or when editing anything under tools/dev/.
whenToUse: Starting or restarting the dev Web instance; a start that feels slow; editing tools/dev/start.sh, dsh.ts, instance.ts, launch-mode.ts or ensure-build.ts.
---

# Start the dev instance (and know its path)

One command, one contract:

```sh
pnpm start            # hand over a healthy running instance, or boot one and hand over its URL
pnpm start --fresh    # ignore the instance registry and boot a new one
```

`pnpm start` is the only entry that matters for "启动一下这个插件". The manual five-step chain
(prepare → setup → `pnpm dsh --profile dev`) is the same pipeline without the self-checks;
[`docs/guides/bootstrap.md`](../../../docs/guides/bootstrap.md) §二 is the contract, this skill is how to read and change it.

`pnpm e2e:ui` reuses this exact pipeline with `ASSISTANT_DSH_HOME=<repo>/runtime/e2e/home` for
tests and visual verification (see `tools/dev/e2e-world.ts`); it is never the user's dev instance.
Keep that home selection in the wrapper, not in `start.sh`'s default-home rule.

## Port: 3085 by default

`pnpm start` hands over on `127.0.0.1:3085`. Override with `ASSISTANT_DEV_PORT=<n>`; `0` lets the
OS pick a free port. `pnpm start -- --port <n>` is not the knob — the script appends its own
`--port` last and Commander keeps the last value. The port is part of the recorded launch args, so
changing it never reuses an instance on the old port. `pnpm e2e:ui` sets `ASSISTANT_DEV_PORT=0`
so the test world does not compete for 3085.

## The restart path is approval-free

The restart path never calls `plugin_manager`. It is DSH's own plugin-manager tool (not this
repo's plugin), and every action — `list_plugins` included — goes through a `danger-full-access`
escalation and raises the native approval card. The start script itself asks for nothing; an
approval card during a restart came from an extra tool call.

To confirm the plugin is loaded, read what the handover already prints: the preflight
`pluginInventory: … cabinet-host & cabinet-roster ACTIVE` line. For anything deeper use
`cordis_inspect` (read-only) or the dev profile's `package.json` / `cordis.patch.yml` under
`runtime/harness-home/profiles/dev/`. Do not "just list plugins" while diagnosing.

## The path it takes

| Stage | Owner | Cost when nothing changed |
|---|---|---|
| prepare (vendor artifacts) | `tools/dev/prepare.sh` | ~0.0s (probes only) |
| setup (profiles + plugin link + overlay) | `tools/dev/setup.sh` | ~0.1–0.2s (`dsh plugin add` skipped, overlay not rewritten) |
| artifact self-check | `tools/dev/ensure-build.ts` | ~1–3s (dual-end Node + Browser `tsdown` scratch byte compare) |
| reuse probe | `tools/dev/instance.ts` | ~0.02s |
| boot → URL | `tools/dev/launch-mode.ts` chooses the CLI path | ~2.5s built / ~3–4s source |
| preflight | `probes/cdp/webui-preflight.ts` | ~0.5–1.5s (9MB combo fetch + parse) |

The script prints `⏱` per stage and a total. **Read those numbers before optimizing anything** —
the earlier guesswork ("it felt slow") was resolved by them, and the answer was never the plugin:
a 3.1s source boot spends 2.16s in Node module loading and 4ms in `dsh-smart-assistant`.

## How the plugin is loaded

`dsh plugin add` is the load step: it records `link:<repo>/packages/dsh-smart-assistant` in the
profile manifest and links the package into the profile's `node_modules`, so the profile's
`dsh.profile.bundles` can name `dsh-smart-assistant`. Consequences worth knowing:

- the profile is disposable state under `$DSH_HOME/profiles/<name>/`; the repo is the source of truth;
- `tools/dev/plugin-link.ts` stamps the manifest fingerprint after a successful add, so the stage
  costs ~0.1s instead of ~4s while the manifest is unchanged;
- the install store is pinned in `setup.sh`: `dsh plugin add … --config.store-dir=<repo>/.pnpm-store`.
  The pin rides the documented forwarding contract (`dsh plugin` passes the rest to pnpm verbatim,
  `vendor/dsh/docs/cli-help.md` §`dsh plugin`), so the environment no longer picks the store: a
  sandboxed agent cannot hard-link from the global store, and without the pin the same profile
  would flip between the global store and `<repo>/.pnpm-store`. A profile whose `node_modules`
  remembers the other store dies with `ERR_PNPM_UNEXPECTED_STORE` (the only copy of the error is
  in `profiles/<name>/.plugin-manager/logs/*/pnpm.log`); `setup.sh` compares the recorded
  `storeDir` with `pnpm store path --config.store-dir=…` and relinks (`pnpm install --force`,
  ~0.4s) before reinstalling — do not fix this by hand-editing the profile.

## Handover: the URL is the deliverable

The first handover line is `URL: <url>`; report that line and stop. Do not rebuild the port from
the log. A red preflight hands over no URL at all (the instance is torn down and the registry is
cleared) — the fix belongs in [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md) §三.

## Native order is not ours to change

DSH owns the boot: parse args → read the profile → apply the layers (ordered bundles → profile
`cordis.patch.yml` → home patch → `--patch` in argv order) → compose through app-boot → load
plugins → start the app. This repo wraps that order. It never edits, reorders or replaces it.

Do:

- do the preparation **before** the CLI runs: artifacts (`prepare.sh`), the profile and the plugin
  link (`dsh plugin add`, `--from-default-profile`), the overlay file (`setup.sh`);
- keep dev-only rows in `$DSH_HOME/dev-overlay-<profile>.yml` and inject them as the **first**
  `--patch`, so a caller's own patch still wins (there is a spec for this order);
- verify **after** the boot (`pnpm preflight`), never before it as a substitute.

Don't:

- write the profile's `cordis.patch.yml` or hand-edit `profiles/*/package.json`;
- mount rows through a bundle to dodge the patch order, or start a Cordis tree yourself instead of
  going through the `dsh` CLI;
- reorder `--patch` overlays, or put our overlay last so it overrides a caller's intent;
- add a startup step DSH does not have (own env loader, own home resolution, extra launcher flags);
- skip a DSH step for speed. The only legitimate speed lever is **not booting at all** (reuse) —
  once a boot happens, it is DSH's full sequence.

If a change seems to need a new startup step, that is a proposed change with its own rationale —
not something to slip into `start.sh`.

## What makes a start fast: reuse

The handed-over instance is recorded in `runtime/state/start/instance-<profile>-<hash>.json`. The next `pnpm start` reuses it
(≈1.5s) when the pid is alive **and** nothing it loaded has changed. Invalidates:

- `packages/dsh-smart-assistant/lib/` (any rebuild), the dev overlay, the profile `cordis.patch.yml`,
  the profile `package.json`, and `vendor/UPSTREAM.md` (pin bookkeeping).
- a different `ASSISTANT_DEV_PORT` (the `--port` is part of the recorded launch args).

Does **not** invalidate: `presets/assistant/skills/**` (watched live root — a new session sees the
edit), and `cordis.patch.yml` composition edits (`patchReload: live`).

`pnpm start --fresh`, or passing any flag the launcher forwards (`--patch …`), skips reuse.

## Two launch paths

`pnpm dsh` prints which one it took. The judgment lives in one place —
[`tools/dev/launch-mode.ts`](../../../tools/dev/launch-mode.ts):

- **built** `vendor/dsh/apps/cli/lib/bin.js` (default): fastest, and the same artifact shape the
  shipped product uses.
- **source** `src/bin.ts` via tsx: the fallback when the built tree cannot be proven to belong to
  the checked-out pin (missing build, HEAD ≠ `vendor/UPSTREAM.md`, lib older than the pin record),
  or when `ASSISTANT_DSH_FROM_SOURCE=1` asks for it. Source launch is never wrong — just slower.

If a start suddenly reports the source path, the reason is printed with it; fix the stated condition
(`bash tools/dev/prepare.sh`, or — ONLY when a human explicitly requests an upstream pin sync — `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`) instead of overriding the guard or touching `vendor/dsh/`.

## Measure before/after

```sh
pnpm start --fresh            # read the ⏱ lines (boot→URL is the interesting one)
pnpm preflight '<URL>'        # the gate the handover already ran
kill -TERM -- -<pid>          # negative pid = the whole process group (printed in the banner)
```

For an A/B of the launch path, compare **CPU time**, not wall time — on a loaded machine wall time
swings by seconds:

```sh
/usr/bin/time -p node vendor/dsh/apps/cli/lib/bin.js --profile dev --port 0 --no-open   # stop it after the URL line
/usr/bin/time -p node --import tsx/esm vendor/dsh/apps/cli/src/bin.ts --profile dev --port 0 --no-open
```

## Deliberate non-optimizations

- `ensure-build` and `preflight` are gates, not overhead: they are the only things that catch a
  stale `lib/` and a client bundle that would kill the browser boot. A cache in front of either
  trades ~0.5s for the exact failure they exist to prevent.
- Do not "warm" a spare instance: a second environment binds a port, shares the same home, and
  makes "which one am I looking at" ambiguous.

## Done when

- [ ] `pnpm start` (or `pnpm start --fresh`) exits `0` and prints `URL: <url>` after a passing preflight.
- [ ] No `plugin_manager` call was needed and no approval card appeared.
- [ ] For launcher/startup edits, `⏱` stage timings (and CPU time via `/usr/bin/time -p` for launch-path A/B) are reported from commands actually run.
- [ ] No profile `cordis.patch.yml`, `profiles/*/package.json`, or `vendor/dsh/` file was hand-edited.
