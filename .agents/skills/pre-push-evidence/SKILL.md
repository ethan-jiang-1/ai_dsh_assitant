---
name: pre-push-evidence
description: How to pick the minimal credible evidence for a change surface before committing or handing over — which gate actually fails for which kind of edit, and which combinations are known to give false green. Use at the end of a slice, or when unsure whether typecheck/test/verify is enough.
whenToUse: Choosing what to run before a commit or handover; deciding whether a change needs a build, a live probe, or a release smoke. Not a substitute for semantic review.
---

# Pick evidence by change surface

"Run everything" is not a plan when one of the commands silently proves nothing for your change
(and a build-dependent test can pass against a stale artifact).

The testing & eval constitution and change-surface routing table live in
[docs/testing.md](../../../docs/testing.md) (one fact, one home). Read it there; this skill owns
the judgment rules the table cannot carry.

Check selection for the harness repo lives in
[dsh-pre-push-checks](../../../vendor/dsh/.agents/skills/dsh-pre-push-checks/SKILL.md) and runs
harness commands. This skill selects this repo's commands.

## Rules that keep the evidence honest

- **Prefer `vendor/dsh` native testkits over hand-rolled fakes.** For host loops, session replay,
  fault injection, snapshots, and client slots, leverage `@deepseek-ai/dsh-agent-loop-testkit`,
  `dsh-llm-replay`, `dsh-llm-mock-server`, `dsh-session-snapshot`, `dsh-client-test-runtime`, and
  `dsh-remote-mock` (in devDependencies only; never touch `vendor/dsh/`). Mock only the expensive
  or nondeterministic boundary (LLM, network, clock); keep everything downstream real.
- **Verify the world, not self-reports or single-run averages.** Assert real disk state (and that
  untouched files stay untouched — `Mb == 0`) rather than only checking UI confirmation banners or
  assistant prose. For model-behavior claims, never rely on `n=1` or aggregate averages alone;
  require `repeat >= 3`, no-cache isolation, `pass^k`, and per-case regression checks.
- **Name the lane by its test root.** This repo has four Vitest lanes (`checks/test/lanes.ts`): `spec`
  (`pnpm test:spec`, covering `tests/core/`, `tests/host/`, `tests/client/`, `tests/composition/`), `e2e`
  (`pnpm test:e2e`, covering `*.e2e.ts`), `checks` (`pnpm test:checks`, covering `tests/checks/`),
  and `live` (`tests/live/*.live.e2e.ts`, real API smoke; included in default `pnpm test`, where it
  self-skips without a key and prints a visible `SKIP`). `pnpm test` runs `pnpm build` first and
  then all four Vitest lanes (`checks`, `spec`, `e2e`, `live`).
- **Browser rendering is not proven by unit tests alone.** `tests/client/*.spec.ts` exercises the
  slot registrations, Cabinet panel, and `SourceLinkedReader` in Vitest, which is fast and repeatable
  but does not render the live DSH bundle. When changing browser layout, routes, or client slots,
  also run `pnpm e2e:ui` (`webui-preflight.ts`) plus `pnpm walk:dirty` (isolated dirty-state CDP
  walk checking UI↔disk reconciliation, opaque dock banners, raw `<!--` leaks, and Reader fidelity)
  or `pnpm cdp:journeys` / `pnpm shots`. Test data goes only to `runtime/e2e/`; never test against
  the user's `pnpm start` dev home.
- **Sweep sibling surfaces before closing a fix.** When fixing a bug in a UI control, security
  guard, parser, or protocol constant, `git grep` all sibling surfaces that implement the same
  pattern (e.g. AmbientDock / MemoryHub / CabinetPanel / SessionViews; every tool parameter shape
  across all three presets; every `probes/` constant mirror) and verify them in the same slice.
- **Keep branches exhaustive — never silently skip failures.** Handle every variant of `ReadResult`
  (`ok` / `missing` / `corrupt` / `io-error`), return an explicit `4xx`/`5xx` early when a guard or
  precondition fails (avoid `if (ok) write()` without an error return), and verify failed or
  illegal-transition writes leave disk untouched (`Mb == 0`).
- **Build before trusting `lib/`-consuming tests.** Composition tests, `pnpm start`, and
  `pnpm release-smoke` read `packages/dsh-smart-assistant/lib/`; without `pnpm build` they test
  yesterday's artifact and can go green anyway.
- **A new gate without a red fixture is a claim, not a guard.** Introduce the regression in
  `tests/checks/v2-gates.test.ts`, watch it fail, then verify green.
- **Never touch `vendor/dsh/` (charter hard floor).** Confirm `git -C vendor/dsh status --porcelain` is empty, `vendor/dsh` remains on detached HEAD at its pinned tag, and Gate 5 passes (`pnpm verify:fast` now runs it every time); any workaround or fix belongs strictly in this repo's packages. Pin changes happen ONLY upon an explicit, deterministic human request and ONLY via upstream sync (`pnpm sync-dsh -- --tag <tag> --confirm-human-sync`).
- **Report only what actually ran.** A blocked or skipped check is reported as blocked with its
  reason; it never joins the green list.
- **An environment-specific claim needs three records.** "It only fails here" is not established
  until the exact command, the failing test name, and the platform difference are all written
  down; with any of the three missing, treat the failure as unexplained — not environmental.
- **Gate the commit on the gate's own verdict, not on the command having run.** Always chain checks
  with `&&` and verify exit code 0 before committing; never let `; echo ...` mask a failing gate.
- **One slice, one vertical cut.** Code, the test that would fail for this regression, and the
  contract that owns the changed fact land together. A note lands in the same diff only when
  [`notes/README.md`](../../../notes/README.md) § 何时写一条 note says this change leaves a tradeoff those three
  cannot hold.
- **An evidence set that covers one state cannot catch a state bug.** When a claim is conditional
  ("only when X"), the evidence must include the **complementary case** (not-X), not one more
  instance of X.
- **Point instrument checks at the target, not at the runner.** `webui-preflight.ts` checks the
  served instance through its authenticated cookie (boot graph, bundle registration, Remote
  namespaces); it must not be pointed at a different instance or an unrelated DSH home.

## Change-surface supplemental gates (beyond `pnpm check`)

Before the first full run, call `pnpm check:quick` (`build` → `typecheck` → `lint` → `dup` → `verify:fast` → test-lane grammar); it is the cheap syntax/ledger gate that would otherwise fail after the 945-test corpus. `pnpm check` (`typecheck` → `lint` → `dup` → lane grammar → `test` → `verify`) is the universal floor, NOT the ceiling for packaging, browser, or script surfaces:

| If your diff touches… | Mandatory extra verification before commit/push |
|---|---|
| `packages/dsh-smart-assistant/package.json`, `bootstrap.mjs`, `patches/**`, `README.md` | `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke` |
| `packages/dsh-smart-assistant/src/client/`, `probes/cdp/` | `pnpm cdp:journeys` (plus `pnpm e2e:ui` when inspecting visuals) |
| `checks/`, `tools/`, `tsconfig*.json` | `pnpm typecheck && pnpm probe:gates` |
| High-risk runtime/security/state surfaces (`core/{ifc,knowledge,verify}`, `core/roster/{matters,dispatches,rotation,pack,capabilities,routines}.ts`, `host/routes/`, `host/*-coordinator.ts`, `host/host-fs-gateway.ts`, `client/contract/api.ts`, or P0/P1 fixes) | Run [commit-adversarial-review](../commit-adversarial-review/SKILL.md) (fresh-context 4-shot falsification) before committing |
| Any multi-file / remediation goal (`>= 3` files) | Confirm an active `_backlog/` card tracks every slice before closing (`pnpm verify`) |

Optional local safety net: `pnpm install-hooks -- --install` wires `.git/hooks/pre-push` to run `pnpm typecheck && pnpm verify:fast` and flag any high-blast-radius change surfaces above automatically (`CABINET_HOOK_STRICT=1` enforces them cleanly).

## Finish line

`pnpm check` (`typecheck` → `lint` → `dup` → lane grammar → `test` → `verify`) is the floor for every slice. Add the extra live
rows from [docs/testing.md](../../../docs/testing.md) and the table above that actually catch *this*
regression, and stop there.
