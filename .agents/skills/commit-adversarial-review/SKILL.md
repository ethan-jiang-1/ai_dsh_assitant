---
name: commit-adversarial-review
description: Tiered pre-commit fresh-context adversarial review for high-risk changes — launches an independent reviewer subagent with only the git diff, owning contracts, and call sites to run a 4-shot falsification pass (normal-path regression, sibling-surface parity, boundary/nested counterexample, and fault-enforcing test audit) before committing. Use before committing edits to core/ifc, core/knowledge, core/verify, core/roster state/policy/rotation/pack/routines, host routes or coordinators, host-fs-gateway, cross-surface client state, or any P0/P1 fix.
whenToUse: Before committing a change that touches a high-risk runtime/security/state surface or fixes a P0/P1 defect. Skip pure prose, CSS-only, or doc-only edits.
---

# Commit-Time Fresh-Context Adversarial Review

A same-context author rarely breaks their own assumptions: tests written right after reading your own
implementation frequently freeze the bug as the expected output. Put an independent reviewer next to
the diff **before commit**, not weeks later inside a bug-hunt campaign.

Policy owner: [docs/testing.md](../../../docs/testing.md) §五.

## When to run (tiered — skip low-risk edits)

Run this review before committing when the diff touches **any** of:

- `packages/dsh-smart-assistant/src/core/ifc/**`
- `packages/dsh-smart-assistant/src/core/knowledge/**`
- `packages/dsh-smart-assistant/src/core/verify/**`
- `packages/dsh-smart-assistant/src/core/roster/{matters,dispatches,rotation,pack,capabilities,routines,portability,store}.ts`
- `packages/dsh-smart-assistant/src/host/routes/**`
- `packages/dsh-smart-assistant/src/host/tools/**`
- `packages/dsh-smart-assistant/src/host/*-coordinator.ts`
- `packages/dsh-smart-assistant/src/host/{service,host-extension-registry,session-prompt-state,roster-bridge,ifc-hooks,brain-hooks,brain-consolidation,serial-queue,memory-llm-seams,verify-tool,seat-lifecycle,seat-effort-controller,tool-policy-hooks,memory-write-facade}.ts`
- `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`
- Cross-surface client state (`packages/dsh-smart-assistant/src/client/contract/api.ts`)
- Any P0 or P1 defect fix

Skip for pure docs, copy-only, or CSS-only changes.

## Fresh-context dispatch

Spawn an independent reviewer subagent (read-only `research` type) with **only**:

1. The exact `git diff` (or commit range) under review
2. Owning contract docs (`docs/contracts/*.md`)
3. Affected source call sites and tests

Exclude the author's rationale, "why this works" summary, and claims of cleanliness. The reviewer
treats the diff as guilty until disproved.

## 4-Shot Falsification Protocol

Every shot must cite concrete `file:line` evidence or a runnable probe — vague approval does not
count as completion.

1. **Normal-path regression** — Construct or trace a previously valid happy path touched by the diff
   and try to break it (e.g. equal timestamps, valid aliases, lowercase units, optional fields).
2. **Sibling-surface parity** — `git grep` every other reader, parser, validator, route, and UI view
   consuming the same field, rule, status, or constant. Flag any sibling that still encodes its own
   divergent check or missed the change.
3. **Boundary & nested counterexample** — Probe at least one concrete adversarial case against the
   diff's invariant: nested/ancestor paths, concurrent RMW, corrupt JSON/wrong shapes, unknown enums,
   alternate encodings/whitespace, or cap/trim boundaries.
4. **Fault-enforcing test audit & migration fidelity** — Inspect every new or modified assertion
   against the **contract** (not the implementation). Flag tests that lock in misleading fallback
   behavior, test only a single PoC cell, or pass even when the target guard is disabled. For any
   refactor or migration, verify edge-case fidelity (`bugs included` check: did extracting/moving
   code drop or invert an existing guard across two halves?).

## Completion bar & anti-slogan report contract

- **PASS**: every shot lists exact files/lines inspected, grep queries run, and counterexamples
  checked, with zero open defects.
- **FAIL**: list each concrete defect with severity, `file:line`, and minimal reproduction. Fix
  in-slice with a red→green assertion in the permanent domain invariant suite, or file via
  [report-bug](../report-bug/SKILL.md) (`pnpm backlog:open-bug`) if deferred.
- **Required output sections** (replaces rubber-stamp slogans):
  - `Attention`: note any review-scope blind spot, including same-vendor reviewer limitations
    (`reviewed by <model>`) when no cross-vendor model was used.
  - `Dropped`: investigated-and-disproved risks with concrete reasons (returns veto power to the human).
  - `Unproven`: hypotheses that could not be reproduced locally — never claim unproven items passed.
  - `Decision Changed`: in the commit's `Adversarial-Review:` trailer, state which concrete defect
    was caught/changed or which specific risk was disproved — never write bare "4 shots passed".

## Done when

- [ ] A fresh read-only subagent reviewed only the diff, owning contracts, and call sites (no author narrative).
- [ ] All 4 shots cite exact `file:line`, grep queries, or runnable probes, with `Attention`, `Dropped`, and `Unproven` populated.
- [ ] Every open defect is fixed red→green (or filed via `report-bug`) and the commit carries a concrete `Adversarial-Review:` trailer stating what changed or was disproved.
