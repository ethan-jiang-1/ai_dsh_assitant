---
name: issue-to-note
description: Route a confirmed issue conclusion to the right downstream (work closure card or decision note), inspect negative-knowledge emission across all four exits, and keep dependency direction one-way (_backlog/ -> notes/ <- docs/).
whenToUse: A confirmed issue conclusion needs a 去向 value before 待落地 or closeout. Not a replacement for global grilling/to-spec/tdd or the state guards in _backlog/AGENTS.md.
---

# Route a conclusion to its downstream

**Input:** a scoped issue at `待落地` or ready to close, plus confirmed scope, alternatives, and executable acceptance criteria (resolve open questions with global `grilling` and criteria with `tdd` first).
**Output:** a recorded `去向` (`implemented | proposed | rejected | deferred | none`) and its matching carrier in the same change.

Backlog and notes are two different downstreams, not one pipeline: **work** stays in a closure card under [`_backlog/issues/`](../issues/README.md) (slice ledger & evidence); **memory** goes to `notes/` or `_backlog/triggers.md` only when lasting decision rationale remains. **An issue is not a note** — never rewrite a card into a note.

## 0. Owner-first check before routing

Default `去向` is `none` (local provenance: [Note intake owner-first](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)). Default `none` blocks redundant positive summaries — it **never** blocks durable negative knowledge that prevents future sessions from re-walking a falsified path.

Before picking `去向`, run the **3-step ADR discovery protocol** (owning `docs/` links → [`notes/rejected/`](../../notes/rejected/AGENTS.md) & [`_backlog/triggers.md`](../triggers.md) → default-scoped grep of active `notes/` under `.rgignore`), then answer: **does an existing note already own this decision?**

- **owned** → `去向：none`, link the owner, and note which claim it settles.
- **partly owned** (including a newly falsified alternative under an existing decision) → update that note in place (`## Alternatives considered` / `## Negative knowledge`) and set `去向：none`.
- **not owned** and [`notes/README.md`](../../notes/README.md) § 何时写一条 note holds → `implemented`, `proposed`, or `rejected` (live `docs/` inbound pointer required by Gate 16).

### Negative-knowledge emission inspection (all 4 exits)

| Exit | When to emit negative knowledge | Target & required links |
|---|---|---|
| **不做** | Plausible to be re-proposed? Yes → `rejected` (or update owner); trivially out-of-scope → `none`. | `notes/rejected/{class}/` + live `docs/` pointer (allowed directly from `推敲中 → 已结`). |
| **以后做 / 已在别处** | Usually `deferred` / `none`; if deliberation empirically falsified a tempting shortcut or platform assumption, capture it. | Owner note's `## Alternatives considered` / `## Negative knowledge`, or standalone `notes/rejected/{class}/` + live `docs/` pointer. |
| **做现在 (routine alternatives)** | Normal design trade-offs beaten by the chosen approach. | Inside the winning `implemented/` note's `## Alternatives considered` (do not spawn redundant `rejected/` files). |
| **做现在 (companion rejection)** | Prototyping empirically falsified a broad, tempting cross-domain path future work would retry elsewhere. | Companion `notes/rejected/{class}/` (with reintroduction conditions) + live `docs/` pointer, cross-linked to the winning note. |

Bug cards default to `none` (same provenance): the root cause and regression test hold the why unless a lasting trade-off or falsified workaround remains.

## 1. Timing, dependency direction & closeout

- Write timing and reconciliation belong to [`notes/AGENTS.md`](../../notes/AGENTS.md): at `待落地` use inline code for planned note paths (never write an `implemented` note before delivery); at close replace with a live relative link and land the carrier in the same change.
- If a previously rejected path meets its reintroduction condition, run the 3-state resurrection closure in [`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md).
- **One-way dependency (`_backlog/ → notes/ ← docs/`):** any conclusion, tradeoff, or distilled postmortem cited by `docs/` (including `docs/contracts/`) must be extracted into `notes/` before closing the card; never link `docs/` back to `_backlog/` (Gate 14).
- Closeout guards and archive moves follow [`_backlog/AGENTS.md`](../AGENTS.md#收口即归档) and [`_backlog/README.md`](../README.md#关闭条件) in the same change as delivery.
