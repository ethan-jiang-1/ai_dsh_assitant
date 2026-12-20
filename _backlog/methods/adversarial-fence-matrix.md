---
name: adversarial-fence-matrix
description: Find security and trust-boundary defects before they ship by enumerating the axes a fence can vary on, then converting every hit into a permanent matrix row instead of a one-off regression assertion.
whenToUse: A capability touches a fence (path, trust, tier, capability switch) or you are about to claim a security slice is finished. Also use when a defect recurs after its first fix.
---

# Enumerate the axes, then freeze the rows

**Input:** a capability that crosses a boundary — a tool that reads or writes host paths, an ingest
path that decides trust, a config field that widens access, a client surface that renders server
state. A fix with no matrix row is not finished.

This method exists because 105 archived defect cards (10 × P0, 85 × P1) were found by human red-team
audits and one-off probes while every CI gate stayed green for six weeks. The probes found the bugs;
nothing kept the *knowledge of where to look*. The matrix is what keeps it.

## The five axes

Every fence defect is a point in this product. Write the row, not the sentence.

| Axis | Typical values |
|---|---|
| Capability tier | `cabinet-general` · `cabinet-external` · `cabinet-sealed` |
| Capability switch | `fsMode: read-write` · `fsMode: read-only` · `disableNativeTools` · `calc` · `sessionRecall` |
| Entry point | model tool · authenticated HTTP route · CLI (`cabinet:import-seat`, `cabinet:validate`) · client button |
| Content provenance | clean session · `untrustedInput` · `confidentialRead` · author seat on the external tier · file already on disk vs not yet |
| Surface spelling | the key/verb/route name a caller chose for the same semantic value |

The last axis is the one people forget, and it is where most leaks hide: a fence keyed on
`path` while the server names it `target_file` is not a weaker fence, it is **no** fence
(BUG-663). The same shape appeared as verbs (`commit`/`push` outside the blacklist, BUG-655) and as
configuration sets (a client copy of a server list, BUG-649/659).

## Procedure

1. **Write the row first.** One line per (capability, value pair), stated as a judgement: what must
   be refused, and with which reason. Derive it from the contract, not from the implementation.
2. **Probe adversarially.** Feed the *same* target through every spelling and every entry point.
   Compare verdicts, not intentions. A cheap pure-core probe over `checkHardGuardSync` reaches
   most of the fence surface without booting anything.
3. **Triage each difference.** Differences are either bugs (file a card with the command and the
   observed output) or accepted trade-offs (write the reason next to the row). Never leave an
   unexplained difference.
4. **Freeze.** The row becomes an assertion in the tier-appropriate lane: `tests/core/*.spec.ts` for
   pure rules, `tests/host/*.spec.ts` for composition, `tests/checks/*.test.ts` for a gate's own
   negative control. Assert the *invariant* ("the same value under any key gets the same verdict"),
   not the example.
5. **See it red.** Revert the fix locally or remove one baseline entry and watch the row fail. A
   matrix that has never been red is decoration; `PATH_PROP_RE ≡ SINGLE_PATH_KEYS` was such a
   tautology and it hid BUG-663 for its whole life.
6. **Delete the untriaged.** A probe that produced no row either found nothing (delete it) or was
   not sharp enough (sharpen it next round). Probes are scratch; rows are the asset.

## Where the rows live

- Pure fence rules → `tests/core/` (fast, no harness).
- Composition / entry-point parity → `tests/host/` with the real harness.
- Derivable completeness (every live tool parameter, every registered tool) → a **meta-test** that
  discovers the surface at runtime and fails on anything not covered. Keep any baseline exemption
  small, reasoned, and cross-checked against the live surface so it cannot rot.
- A meta-test's judgement must never be derived from the table under test. If both shrink together,
  it can never go red.

## When a fix is "done"

`## 修好定义` names: the row(s) added, the spelling(s) covered, the entry points covered, the
explicitly accepted residual (with its reason), and the negative control that was watched go red.
A fix that only replays the reported bug is a patch; a fix that adds the row closes the class.

Also cover the three axes added by the 2026-12-20 Round-1 retro: **value domain** (`undefined`,
`null`, `[]`, `""`, unknown enum, wrong type, parse failure), **representation** (aliases, wrapping,
case, width, encoding), and **state/time** (failed / cancelled / undone / retried / restarted
status and side effects: budget, staging, lock, file). Search for contrary existing tests/contracts
with `rg` and write the disposition before `修复就绪`.
