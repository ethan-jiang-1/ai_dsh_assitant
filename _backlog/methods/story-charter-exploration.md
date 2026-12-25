---
name: story-charter-exploration
description: Low-frequency, isolated end-to-end exploration from contract-derived Story Charters. Use to find product defects that gates and audits miss, then route findings to report-bug and the cheapest deterministic layer. Never a PR-blocking gate and never a fix.
whenToUse: Before a release or after a user-visible slice, when the question is "what does a real user hit that our tests do not see?" Not for regression runs, not for fixing bugs, not for PR CI.
---

# Run a Story Charter exploration

**Input:** the contracts (`docs/contracts/*`), the mistake-class ledger, and 2–5 Story Charters
written before touching the running app. A charter has: precondition, ≥2 distinct actions, a
visible expectation, a domain-state expectation, ≥1 adversarial variant, and
`derived_from_sut_code: false`. Do not write expectations from the implementation.

**Where:** an isolated `runtime/e2e/` world (never the user's dev home). Low frequency; no LLM
in PR-blocking CI. A run is an exploration, not a gate.

## Steps

1. Write the charters first, from contracts + the mistake-class ledger. Keep them small and
   concrete. Name the failure class each one probes.
2. Run in a fresh isolated home. Drive the real UI. Capture DOM, console, network, disk and API
   state for every expectation.
3. On the first anomaly: stop, keep the evidence (screenshot, state, disk), reproduce once, then
   file a `BUG-NNN` with `source: e2e` via the report-bug skill. A finding without an independent
   oracle is not a bug yet.
4. For every confirmed finding write the **earliest catch layer** on the card: core spec / host /
   client happy-dom / in-process boot / browser-only. Propose that deterministic asset; do not
   add a new E2E for it.
5. Record "no finding" with its evidence too. Two rounds with zero new true findings, or more
   than half false positives, stop this lane (kill criterion).

## Output

- `BUG-NNN` cards (`source: e2e`, earliest catch layer) or a recorded no-finding result.
- An exploration record: charter, environment, commands, evidence paths.
- A downshift note for any finding; no new gate number.

## Done when

Every charter has a result; every confirmed bug has a card; every no-finding has its evidence;
the cheapest layer is named; no fix is attempted by this method.
