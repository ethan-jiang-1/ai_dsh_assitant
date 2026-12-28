---
name: agent-note-judgment
description: The calibrated judgment for Agent Notes — whether a change deserves one at all, which lifecycle and class it belongs to, when an existing note owns the decision instead of a new one, and whether an implemented note is kept, deleted, or frozen. Use when writing or reviewing a note, when notes/implemented/ has grown, when a campaign or remediation ends, or when a decision seems to belong "somewhere" and you need to say where.
whenToUse: Deciding write-vs-skip, placing a note, auditing supersession, or judging keep/delete/archive. Not for restating the format — that is notes/README.md and the gate.
---

# Judge an Agent Note

Reduce the decision corpus to what still guides future work, without erasing history that still does. Judge every note semantically; word count and age are discovery aids, never criteria.

## Read the contracts first

[`notes/README.md`](../../../notes/README.md) owns the retention criteria, the path encoding, the classes, and the file format. [`notes/AGENTS.md`](../../../notes/AGENTS.md) owns intake and the supersession sweep. Lifecycle charters live in [`notes/proposed/AGENTS.md`](../../../notes/proposed/AGENTS.md), [`notes/implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md), [`notes/rejected/AGENTS.md`](../../../notes/rejected/AGENTS.md), and [`notes/archived/AGENTS.md`](../../../notes/archived/AGENTS.md). Use current code, config, docs, newer notes, and inbound links to establish whether a rationale still owns or constrains anything.

The mechanical floor is gate 16 in `pnpm verify` ([`checks/gates/notes.ts`](../../../checks/gates/notes.ts)). It checks tree structure, format (including inline plan-tense markers in `implemented/`), body reference resolution, class-aware live owner inbound links, the ADR discovery substrate (`.rgignore`, lifecycle charters, and entrypoint pointers), non-Markdown `notes/` pointers, and archive sealing — never whether a note deserved to exist — that is this skill.

## 1. Does it deserve a note at all?

One test, quoted from the standard: **"only for lasting decision rationale that code, tests, and
existing documentation do not explain."** It asks what the repository can already explain, not what
the document will look like — so formatting, length, and file count are not evidence either way.

If the test passes, the note must still carry what the format demands: a `## Problem` that stands
without the solution, and an `## Alternatives considered` section naming a real alternative and why
it lost. Upstream's reason is worth keeping word for word: *"A decision recorded without what it beat
invites re-litigation — the failure Agent Notes exist to prevent."* Writing no alternative usually
means there was no trade-off, and therefore no note.

Do not strengthen the test locally. The four failure modes this skill keeps invoking — re-walking a
rejected road, inventing a motive from the code, carrying a constraint nobody can explain, needing
git history for the why — are what the test protects against, not a second gate. A local criterion
is allowed only with provenance (whose decision, which note); one that cannot name an owner is slop.

## 2. Where does it go?

Lifecycle by state: shipped → `implemented/`; planned but unbuilt → `proposed/`; considered and declined → `rejected/`. `archived/` is not a fourth state.

Class by **what changed**, not by how it was implemented:

| Class | Test |
|---|---|
| `feature` | A user- or model-facing capability was added, even if the implementation also moved structure. |
| `architecture` | Observable behavior is unchanged; the decision is about how the shipped source is organized or what its runtime vocabulary is. |
| `simplification` | Behavior or surface area was removed, with no capability added. |
| `bug-fix` | A defect or a gap a postmortem surfaced was closed, even if the fix was large. |
| `process` | The change is tooling, policy, docs system, vendoring, build or release — not runtime behavior. |
| `testing` | Test infrastructure, goldens, replay, evaluation. |

Tie-break order: did observable behavior change? If **no**, choose between `architecture` (organization or runtime vocabulary of shipped source) and `process` (tooling, policy, docs, build, release). If **yes**, removing behavior/surface area with no new capability is `simplification`, fixing a defect/gap is `bug-fix`, and adding a user- or model-facing capability is `feature` (test infrastructure, goldens, replay, and evals belong to `testing`).

## 3. Check supersession & rejected resurrection when adding

Every new note triggers a scoped audit (via the 3-step ADR discovery protocol: owning `docs/` links → `notes/rejected/` + `_backlog/triggers.md` → active `notes/` under `.rgignore`) of active notes covering the same decision, mechanism, or rejected alternative. Classify each hit while writing the new note — do not defer a known match to a later corpus audit.

- full supersession of an implemented note → archive or delete it in the same change, per §4, and repair every live owner inbound link (Gate 13 & Gate 16);
- partial supersession → keep both active and cross-link them; update the facts that remain current;
- an obsolete proposal → reject it with an honest reason on the `Status:` line and attach a live `docs/` inbound pointer;
- **`rejected/` 3-state resurrection / retirement closure** (see [`notes/rejected/AGENTS.md`](../../../notes/rejected/AGENTS.md)):
  - **full resurrection** (reintroduction condition met and full path adopted) → the new `implemented/` note absorbs the original motivation, shifted premise, and new risks; **delete** the obsolete `rejected/` note in the same change and update the live `docs/` contract link from the deleted rejection to the new `implemented/` note (Gate 13 catches any dangling link);
  - **partial resurrection** (only one sub-track adopted) → keep `rejected/` narrowed to the still-banned track, cross-link both notes bidirectionally, and update the owning `docs/` contract boundary;
  - **obsolete retirement** (the rejected note no longer prevents any plausible mistake) → delete it and remove its pointer from the owning `docs/` doc in the same change.

## 4. Classify implemented notes

- **Delete** when the note only describes a small UI adjustment or a purely mechanical change (a rename, a relocation, an import rewiring with unchanged behavior), or when the shipped decision was superseded and nothing in it still guides a future change. Repair or remove inbound links in the same change. Delete the `_backlog` closure card's link to it too, or redirect it.
- **Keep active** when its rationale, alternatives, negative guarantees, durable or wire semantics, ownership boundary, security rule, or unmet reintroduction condition is likely to guide a future change. **Core negative knowledge and unmet reintroduction conditions stay active regardless of age.** Classify the decision, not the mechanics: a mechanical rename can still record a lasting naming or compatibility rule. Length does not matter. Ensure every active note keeps its live owner inbound link (Gate 16).
- **Archive** a substantive historical decision that is complete and unlikely to guide future work, but whose record still has historical value. Never archive a `proposed/` note.

Calibrated against this corpus:

- **Keep** [`2026-11-28-v2-cabinet-epoch-cutover.md`](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) — foundational ownership and layering; gates 1–4, 7 and 12 only make sense against it.
- **Keep** [`2026-11-29-matter-threads-and-native-subagents.md`](../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) — durable topology and wire semantics, plus the reintroduction conditions for `fork` and DOM hiding.
- **Keep** [`2026-11-29-native-runtime-observability-and-diagnostics.md`](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) — the multi-frame zstd and v4 event contracts are negative knowledge that a future reader would otherwise rediscover by breaking them.
- **Keep** [`2026-11-27-v1-pivot.md`](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md) — "add an external memory/orchestration service" and "draw our own sidebar" remain tempting; the note is the only thing that makes them expensive to re-propose.
- **Archive** [`archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md`](../../../notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md) — its decisions were the transport for decisions that now live in V3.5/V4/V5; the tradeoff is not lost.
- **Borderline, kept** [`2026-11-30-committed-scenario-transcripts.md`](../../../notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md) — it reads like a fixture recipe, but it records three rules a future re-recorder would re-litigate (one scenario vs two, token ownership, no test hooks in production). Mechanical-looking ≠ mechanical.
- **Delete, no current sample** — the bar is a note whose whole content is a rename/relocation, or a pixel-and-copy change. "Local UI changes are exempt" means such a note should not exist; if one does, delete it rather than accumulate it.

Do not archive toward a quota. Inspect every note in scope, classify analogous groups under one principle, and record genuinely borderline calls in the handoff.

## 5. Archive one note

1. `git mv notes/implemented/{class}/<name>.md notes/archived/{class}/<name>.md` — never `archived/implemented/`.
2. No body edits. Insert only `Archived: YYYY-MM-DD` immediately below `Status: implemented`.
3. Run `pnpm verify-notes-archive --write`: it first proves every existing seal still matches, then appends the new hash. Run `pnpm verify-notes-archive` afterwards; gate 16 runs the same read-only check.
4. Repair inbound links from active prose: redirect to the current authority, or delete. Note Gate 16's boundary: `docs/` and `_backlog/` may retarget to `notes/archived/{class}/` only when intentionally citing a historical snapshot, whereas active `notes/implemented/` notes are forbidden from pointing into `notes/archived/{class}/` and must redirect to a live authority or remove the link. Never verify or repair links *out of* an archived note.
5. After sealing, never edit, move, translate, reformat, or delete it. Archived notes are frozen history, not authority.

## 6. Run it: one note, or the whole active corpus

Two shapes of the same judgement. Pick by the trigger, not by taste:

| Shape | Trigger | Scope |
|---|---|---|
| **Supersession sweep** | you are writing or updating a note | every active note covering the same decision, mechanism, or rejected alternative (§3) |
| **Corpus audit** | a stage closes: the last card of a campaign archives, or a new campaign starts | every active note, `proposed/` and `rejected/` included |

Both run the four fates — delete, keep active, archive, reject (and delete a rejected note that no longer blocks anyone). Do not audit toward a quota, and do not turn a finding into a new file: **the report is not an artifact.** It goes where the stage's evidence already lives — the closing card's ledger, or the commit message when no card closes. A separate audit report would be a second ledger, and a second ledger drifts.

Run `pnpm verify` (gate 16 covers shape and whether an implemented note's own cross-references still resolve) and, when the archive changed, `pnpm verify-notes-archive`. Report: notes kept active, notes deleted, notes archived, rejected notes kept or deleted, and every genuinely borderline case with the outcome. **A clean audit is a result** — say so instead of inventing work. Never claim an archived note's outbound links are valid: they are intentionally unchecked.

## Done when

- [ ] Admission (`code`, `tests`, and `docs` do not already carry the rationale), lifecycle/class, and supersession/`rejected/` 3-state closure were checked before writing or retiring any note.
- [ ] Active `implemented/` and `rejected/` notes have live owner inbound links (Gate 16), and no `docs/` or `implemented/` note links into forbidden layers.
- [ ] `pnpm verify` exits `0` (plus `pnpm verify-notes-archive` if `notes/archived/` changed); no separate audit-report artifact was created.
