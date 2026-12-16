---
name: validation-evidence
description: Route an approved acceptance criterion to this repository's existing evidence owner without inventing a parallel test or evaluation system.
whenToUse: A plan already states what must be true and needs a credible evidence route before or during implementation. Not requirements discovery, test-framework design, or a new queue.
---

# Route acceptance evidence

**Input:** the acceptance matrix in a confirmed plan, including behavior class, pass/fail signal,
negative or complementary state, and any named human judgment. Before proceeding, read
[validation-design](validation-design.md). If the criterion itself is uncertain, return to the
requirements chain instead of choosing evidence to hide the gap.

## 1. Select the existing owner

Use the repository's [testing evidence map](../../docs/testing.md) as the authority. Route by the
behavior actually being proven, not by the fact that the product uses an agent:

| Plan behavior class | Existing evidence route | Proves | Does not prove |
|---|---|---|---|
| Deterministic core, host, or client unit behavior | `pnpm test:spec` (`tests/core/`, `tests/host/`, `tests/client/`), scoped to the owning spec | Repeatable pure-core rules, Cordis host contracts, route guards, or client view models | Loader composition, real browser rendering, model quality |
| Composition, bundle self-containment, or live Web boot | `pnpm build` then `pnpm test` (`tests/composition/`); for live browser surfaces, `pnpm e2e:ui` (`pnpm preflight`) and `pnpm shots` / `probes/cdp/cdp-driver.ts` | Built `lib/` exports, classic-script boot, Remote namespaces, and actual rendered DOM | Product value, arbitrary end-to-end behavior, model quality |
| Model-visible behavior | `pnpm build` → `pnpm e2e:dsh --profile dev-task` one-shot or isolated `pnpm e2e:ui` live probe (`repo-live-probe`) | Actual assembled system prompt, tool list, and live model side effects | Domain taste or business acceptance when human judgment is required |
| Documentation, plan or gate shape | `pnpm test:checks` + `pnpm verify`, plus a prove-it-red negative fixture in `tests/checks/v2-gates.test.ts` | Links, contracts, build freshness, and gate wiring | Semantic correctness of the requirement itself |
| Release packaging & clean-home install | `pnpm export-dist` + `pnpm release-smoke` (`checks/release/*`) | Tarball closure, `engines.dsh`, Headless + Web clean installs, upgrade/cleanup parity | Live LLM quality or unexercised UI paths |

## 1b. When no permanent test owner exists, name the reading protocol

Some load-bearing behavior is only visible when the product actually runs (a live browser geometry/visibility
probe, or a real-model turn's side effect landing on disk). **A raw screenshot or `/tmp` path is not an owner.**
One-off captures stay under `runtime/tmp/`, and a durable claim written next to volatile images is still volatile.

Before reporting such a row, take these three steps instead of inventing a bucket:

1. **Name the reading protocol, not just the artifact.** Write down the assertion object, the input/state,
   and the exact command that carries the *reading* (e.g., `pnpm shots`, a CDP probe built on
   [`probes/cdp/cdp-driver.ts`](../../probes/cdp/cdp-driver.ts) + [`probes/cdp/probe-service.ts`](../../probes/cdp/probe-service.ts),
   or unpacking a headless `dev-task` session log via `zstd -dc` per `repo-live-probe` — never hardcode a
   `session.v<n>` generation). The protocol is what a later session re-runs.
2. **Record the row honestly when un-reproducible.** Evidence that cannot be re-obtained at the stated
   baseline is blocked, not pass ([validation-judgment](validation-judgment.md) §1). Do not let a
   one-time pass stand as the current result.
3. **If the observation class keeps recurring, promote it explicitly.** Turning a repeated manual probe into
   a permanent test or gate is a decided change, not a silent addition; record the trigger and let the owner decide.

**Done:** every row either points at an existing owner, or is explicitly blocked with its reading
protocol named and its missing owner identified.

This playbook designates, at plan time, which owner must prove each row and what it cannot prove. The
implementation/push evidence is selected by the repo's `pre-push-evidence` rules and the evidence map.
If a pre-written command has gone stale or over-broad, use the current map and report the deviation to the
record that already owns the work. For existing active cards carrying delivery this is the card; after
handoff, the downstream process owns the location. This method does not define note content or lifecycle.

## 2. Make the evidence complementary and attributable

For each matrix row, record the exact command or artifact, baseline/commit, input and state, and what
it can and cannot establish. A conditional claim needs both the triggering and complementary state.
A happy-path demo, keyword search, command exit code, or green unrelated suite is not acceptance.
For a new mechanical guard, the evidence includes a prove-it-red negative fixture before the guard is
reported as protective.

Keep independent evidence separate: deterministic tests, composition/render evidence, model evaluation,
and human judgment answer different questions. Do not merge them into one score or let an automatic
model score stand in for user value, taste, risk, compliance or authority.

**Done:** every plan row points to an existing owner, a runnable or explicitly human evidence action,
its limitation, and the complementary/negative case required to interpret the result.
