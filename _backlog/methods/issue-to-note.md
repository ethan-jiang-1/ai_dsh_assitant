---
name: issue-to-note
description: Prepare a confirmed issue conclusion, route it to the right downstream (a work card/closure ledger or a decision note), record the destination, and close the issue when its backlog conditions are met.
whenToUse: A confirmed issue conclusion needs downstream handling. Work goes to the work tree; a persistent decision goes to notes; each receiver decides the form.
---

# Route a conclusion to its downstream

**Input:** the scoped issue at `待落地` (or a confirmed conclusion ready to route), its `去向` and supporting
evidence. For work that will be done, include its scope, alternatives and executable acceptance criteria.
`待落地` is ready, not authorization; authorization comes from the user request or a proposed card. Resolve
uncertain choices through [requirements confirmation](requirements-elicitation.md) before treating them as
decisions.

**Output:** a recorded destination in the right tree (`none` is a destination), or an explicit gap
preventing the handoff.

Backlog and notes are not one pipeline. A conclusion has two possible downstreams, and they are different
handoffs:

- **Work handoff** — the conclusion is "do it" and needs authorization/execution. The work goes to a
  `notes/proposed/{class}/` card for approval (or the card records an authorization already given), then to a
  **closure card** in [`_backlog/issues/`](../issues/README.md) that owns the slice ledger, acceptance
  evidence and open work. The decision note is optional; it is written only when
  [`notes/README.md`](../../notes/README.md) § 何时写一条 note says a persistent tradeoff remains.
- **Memory handoff** — the conclusion is "do it later", "do not do it", or "an existing decision answers
  it". The decision goes to a note in `notes/` or a trigger row; no work card is needed.

The work handoff's receiver is the closure/implementation, not the notes shelf. The memory handoff's
receiver is a future decision-maker reading the note. Neither handoff creates the other's artifact.

**An issue is not a note.** The issue owns the work and its evidence; a note owns only the lasting
decision rationale that code, tests, and current docs cannot explain. Do not convert the card into a
note: close the card, and let the conclusion produce the note (or `none`) when the admission test holds.

## 0. Answer "is a note even needed" before routing

The default destination is `none`; a note is the exception (local provenance: [Note intake owner-first](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)). Default `none` blocks redundant positive summaries — it **never** blocks durable negative knowledge that prevents future sessions from re-walking a falsified path. Before choosing a `去向`, run the **3-step ADR discovery protocol** (owning `docs/` contract links → scan [`notes/rejected/`](../../notes/rejected/AGENTS.md) & [`_backlog/triggers.md`](../triggers.md) → default-scoped grep of active `notes/` under `.rgignore`), read the hits, then answer **does an existing note already own this decision?**

- **owned** → `去向：none`, link the owner, and say which claim it settles. This is the common case.
- **partly owned** (including a newly falsified alternative under an existing decision) → update that note in place (`## Alternatives considered` / `## Negative knowledge`) and record `去向：none`: the update is the delivery, not a second note.
- **not owned**, and the admission test in [`notes/README.md`](../../notes/README.md) § 何时写一条 note holds → `implemented` (shipped), `proposed` (planned), or `rejected` (considered & declined with lasting mistake-prevention value; must carry a live `docs/` inbound pointer per Gate 16).

### Negative-knowledge emission inspection (all 4 exits)

| Conclusion / exit | When to emit negative knowledge | Target & required links |
|---|---|---|
| **Do not do it (`不做`)** | Always check: would a future agent/human plausibly re-propose this? If **yes** → `去向：rejected` (or update owner's `## Alternatives considered`); if trivially out-of-scope → `none`. | `notes/rejected/{class}/` + live inbound pointer in owning `docs/` doc (Gate 16); allowed directly from `推敲中 → 已结` without `待落地` (`notes/AGENTS.md`). |
| **Do it later (`以后做`) / Already answered (`已在别处`)** | Usually `deferred` / `none`; if deliberation also **empirically falsified** a tempting shortcut or platform assumption, extract that negative knowledge before closing. | Append to owning note's `## Alternatives considered` / `## Negative knowledge`, or emit standalone `notes/rejected/{class}/` + live `docs/` pointer. |
| **Do it (`做现在`) — routine rejected options** | Normal design trade-offs beaten by the chosen approach. | Record inside the winning `implemented/` note's `## Alternatives considered` (do **not** spawn redundant `rejected/` files). |
| **Do it (`做现在`) — companion standalone rejection** | Deliberation/prototyping empirically falsified a broad, tempting cross-domain path that future work will re-propose even outside this single slice. | Emit a companion `notes/rejected/{class}/` (with reintroduction conditions) + live `docs/` pointer, cross-linked with the winning `implemented/` note. |

Bug cards start at `none` (same provenance). A defect's why lives in the card's root cause and the regression test; a `bug-fix` note is written only when the repair exposed a persistent trade-off a future change would re-litigate, and a `rejected` note (or owner `## Negative knowledge` update) is written when debugging empirically falsified a tempting workaround or upstream assumption. Upstream's corpus is 11 `bug-fix` notes against 296 implemented ones; our intake is bug-driven, so the class has to stay the exception rather than the default.

## 1. Prepare the materials

Use the [backlog closure criteria](../README.md). State the applicable conclusion:

- **Do it:** the observable problem, intended result, scope and exclusions, chosen approach, actual
  alternatives and their costs, and executable acceptance criteria. The card carries `毕业：做现在`, a
  non-empty `## 验收标准` and a `去向`. If completion cannot be judged, return to
  [acceptance design](validation-design.md). The work handoff needs this material; the note does not
  duplicate it.
- **Do it later:** why it is deferred, the condition for reconsidering it, and where that condition can
  be observed. Leave future design unresolved when it is unnecessary for this decision.
- **Do not do it:** why, and the scope in which that reason applies.
- **An existing conclusion already answers it:** link the existing decision or current contract and
  explain which question it settles. If no further processing is needed, the card can close under the
  backlog rules without a downstream request.

Separate confirmed facts from recommendations. A human choice that is still pending keeps the dependent
conclusion open; record the exact question and next step.

The card's `去向` is one of `implemented | proposed | rejected | deferred | none` (value set and guard:
[`_backlog/AGENTS.md`](../AGENTS.md)). It names the memory carrier, not authorization. At `待落地` write
the planned path as inline code; at close replace it with a live relative link (or `none`). The receiver
owns writing timing and reconciliation ([`notes/AGENTS.md`](../../notes/AGENTS.md)): no `implemented` note at
`待落地`; `implemented` with delivery/card close; `proposed` with card close (card close ≠ approval);
`rejected` with card close (including direct `推敲中 → 已结` cards for `不做`/`以后做`/`已在别处` without passing
through `待落地`), paired with a live `docs/` inbound pointer and zero links to movable `_backlog/` files;
`none`/`deferred` never enter notes. If this conclusion resurrects a previously rejected path whose
reintroduction condition is now met, run the 3-state resurrection closure in [`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md).

## 2. Route the conclusion and record the destination

For a **work handoff**, the destination is the proposed card (authorization) and the closure card
(ledger). Record the closure-card link and the authorization fact on the issue; the closure card owns
the slice status, evidence and any open acceptance. The issue flips `待落地` when the conclusion is
ready; that status covers the whole implementation period — do not add `落地中`/`待复核`. The proposed
card points to the closure card; it does not duplicate the ledger. The work starts only after the
user's authorization is recorded.

For a **memory handoff**, the destination is the note, the proposed card or the trigger row, recorded as
`去向` on the card. Link it and give the one-line reason. A full submission section (date, recipient,
requested handling) is only needed when the user is actually being asked to decide whether a note should
exist; otherwise a one-line destination on the card is the record. The [notes entry](../../notes/README.md)
is a rules entry, not an inbox; the receiver's writing timing is in [`notes/AGENTS.md`](../../notes/AGENTS.md).

Keep the record on the issue (or in the closure card it points to); moving the card later must preserve
the pointer. Source links support the problem, conclusion and reasons; they do not replace those
statements.

**Dependency direction (`_backlog/ → notes/ ← docs/`):** `_backlog/` holds exploratory material that may
never land, whereas `notes/` holds durable decisions, proposals, and distilled RFC-format tradeoff/lesson
notes (never narrative incident timelines — see [`notes/AGENTS.md`](../../notes/AGENTS.md)), and `docs/` is
the single long-lived present-state backbone for both humans and agents. If a backlog finding,
architectural decision, or distilled postmortem lesson is going to be cited or depended upon by `docs/`
(including the contracts under `docs/contracts/`), extract and migrate that conclusion into `notes/` before
closing the backlog card, and link `docs/` to `notes/` — never leave `docs/` linking directly back into `_backlog/`.

## 3. Close the issue when its conditions are met

Apply the [backlog closure rules](../README.md): preserve the discussion, add the conclusion,
destination and `审查：` record (or the existing conclusion that already answers the issue), move the
card into the appropriate archive, repair relative links, and update the active and archive lists. The
card and its destination carrier (note, proposed card, trigger, or `none`) move in the same change.
Research follows its [consumer-linked lifecycle](../research/README.md). If `docs/` relies on any
settled conclusion from the issue or research, verify that the distilled note in `notes/` is linked
before archiving the backlog card. When `去向` is `none`, no note is created; when `去向` is
`implemented` / `proposed` / `rejected` / `deferred`, that carrier lands in the same change as card closure.

Existing cards that already carry implementation and pending acceptance stay active until their stated
requirements are resolved. Keep the remaining evidence gaps and human decisions explicit; do not treat
implementation alone as acceptance. Open acceptance that outlives the note's graduation moves to a live
work card; the note keeps only a pointer. `可关闭：是` is set only in the archive change; active cards
stay `可关闭：否`.

Closeout follows [`_backlog/AGENTS.md`](../AGENTS.md#收口即归档): the same change that proves the
conclusion also archives the card (and a supporting research topic whose last live consumer leaves).
Do not stop to ask whether to archive; all existing exit guards still apply, including review,
destination, business acceptance when required, and every repo-designated user-only gate.

**Finish:** another reader can tell what backlog concluded, why, which downstream received it (work and
memory), which review layer ran or was skipped, and whether the card is closed or exactly what still
prevents closure. Each receiver owns its own subsequent decisions: the closure card owns work, the note
owns memory.
