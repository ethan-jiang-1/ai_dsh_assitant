---
name: semantic-drift-audit
description: How to find prose that has gone stale — claims in AGENTS.md, README.md, docs/, and _backlog/ READMEs that no longer match the code and files they point at, which mechanical gates cannot see. Use at a stage close, or after a campaign that touched the entry chain, the docs tier, or a tool's verb set.
whenToUse: After several slices that changed behaviour, commands, rows or verbs; when a doc sentence is suspected of outliving its subject; when a fresh session would be misled by the entry chain. Not a substitute for the mechanical gates — run those first, and never report a suspicion you did not verify.
disable-model-invocation: true
---

# Semantic drift audit: read the entry chain with fresh eyes

The gates check structure, links, names and command aliases. They cannot see a sentence that is
grammatically perfect and factually dead: a verb list that is two verbs short, an identity row that
says "none" about a plane that shipped, a queue line that contradicts another line written the same
day. Successive rounds of this audit keep producing such drifts — the round ledger lives in git
history (`git log --oneline --grep="audit round"`), not in this file, because counts in prose
expire silently. Every drift found so far was invisible to `pnpm verify`.

## The loop

1. **Delegate to a fresh context, read-only.** The value is in *not* knowing what the change was.
   Give the auditor the entry chain and nothing else; if you brief it with your own summary, you get
   your own blind spots back. Run it as a sub-agent with "read-only, no test suite, time-box ~20
   minutes".
2. **Walk the chain the way a new session does**: `AGENTS.md` → the docs each one links
   (`docs/architecture.md`, `docs/contracts/product.md`, `docs/contracts/presets.md`,
   `docs/contracts/security.md`, `docs/contracts/data-model.md`, `docs/guides/dev-loop.md`,
   `docs/policy.md`) → `_backlog/README.md` → `README.md`. Stop where a claim becomes checkable.
3. **Verify every claim against the thing it describes** — the file, the code, the generated catalog,
   or a read-only command. A finding is a pair: *claim* (`file:line`) and *contradicting fact*
   (`file:line` or command output). Suspicions go in a separate list, never in the findings.
4. **Hunt the classes that keep recurring** (all six from the last round were one of these):
   - a **verb or row list** that went short when the tool/composition grew;
   - an **identity or capability row** that still says "none / day 0 / future" about something shipped;
   - a **hardcoded count** in prose (alias counts, package counts) that nobody recomputes;
   - **two lines that disagree**, especially ones written the same day, or a decision recorded as
     pending after it was made;
   - a **dangling pointer** to a sketch, section or card that does not contain it;
   - a **governance claim** ("no agent approves its own work") that the tool seam quietly contradicts;
   - a **doc's list of what something renders/does** that omits an entry the code has;
   - a **pointer hiding in a non-markdown file** (YAML/patch comment) that the link gates never
     scan — found 2026-09-28: `cordis.patch.yml` still cited a `notes/proposed/` path after the
     note graduated to `implemented/`.
5. **Fix in one slice, claim→fact quoted.** Each fix cites what it contradicted; docs-only fixes need
   `pnpm verify` (and `pnpm test` if you touched a package file).
6. **Mechanize the class you can.** When a drift class turns out to be checkable, add a gate for it in
   `checks/gates/` and wire it into `checks/verify/run.ts`, paired with a prove-it-red negative
   fixture in `tests/checks/v2-gates.test.ts`.

## Stage close 60-second pre-archive checklist

Before marking any multi-slice card `可关闭：是` or moving it into `_backlog/_archive/settled_issues/`:

1. **Archive, note seal & ADR boundaries**: if you touched `notes/archived/`, run `pnpm verify-notes-archive`; if you added, updated, or retired a note in `notes/{proposed,implemented,rejected}/`, run the `agent-note-judgment` check (single-owner decision rationale, live owner inbound link per Gate 16, zero `_backlog/` links inside `docs/` or `notes/`, zero broken entrypoint links per Gate 13), and verify touched `docs/` contracts still align with their linked `notes/rejected/` guardrails and reintroduction conditions (run the 3-state resurrection closure if a condition was met).
2. **Prose vs code drift spot-check**: verify that any path, command, count, or budget mentioned in `AGENTS.md`, `docs/`, `_backlog/`, or `packages/dsh-smart-assistant/README.md` matches the touched files on disk (`rg` the changed symbol or count).
3. **Artifact freshness**: if `package.json`, `src/`, `packages/dsh-smart-assistant/bootstrap.mjs`, or `presets/` changed, rebuild (`pnpm build`) and run `pnpm check` + any matching supplemental surface gates (`pnpm cdp:journeys`, `pnpm pack-parity`, `pnpm release-smoke`, or `pnpm export-dist` when `_dist/` is stale).
4. **Upstream read-only & scratch cleanliness**: confirm `git -C vendor/dsh status --porcelain` is empty, `vendor/dsh` stays detached at the pinned tag recorded in `vendor/UPSTREAM.md` (never changed without an explicit, deterministic human request via `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`), and no stray files sit directly under `runtime/tmp/`.
5. **Backlog archive metabolism (when closing a batch)**: run `pnpm backlog:gc` (dry-run); if `_backlog/_archive/` exceeds the bounded hot window after commit, follow up with `pnpm backlog:gc -- --apply` (`notes/` stays untouched).

## Hard-won details

- **The entry chain is the corpus.** Fix `docs/`, `AGENTS.md`, `_backlog/` READMEs, `README.md` here.
  Notes are not "history": an implemented note states what is, gate 16 reds its dead paths, and a
  stale claim it makes about the present is a defect too — but it belongs to the
  `agent-note-judgment` corpus audit at a stage close, not to this read-only entry-chain pass.
  Report what you see; do not rewrite notes here.
- **Same-day self-contradiction is the cheapest signal.** A queue line saying "IM still pending" two
  lines under "IM decided, entry dropped" needed no code reading at all.
- **Numbers in prose expire silently.** Prefer "the count lives in the generated file" over a copied
  number; if you must keep a number, expect the next audit to correct it.
- **Do not let the auditor rewrite.** It reports; the owner of the doc decides, because a fix needs the
  reason the doc said what it said.
- **A clean audit is a result.** Round one found zero drifts; that is worth recording, not hiding.

## Done when

- [ ] A fresh-context, read-only pass walked the entry chain and paired every finding with `claim (file:line)` → `contradicting fact (file:line or command output)`.
- [ ] Unverified suspicions are separated from confirmed findings (never reported as drifts).
- [ ] No note or doc was rewritten by the read-only auditor; approved doc fixes ran `pnpm verify` (and `pnpm test` if package files changed).
