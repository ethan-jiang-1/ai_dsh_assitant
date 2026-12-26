---
name: bug-to-fix
description: Diagnose and fix one defect or a root-cause cluster in this DSH plugin repo from 排查中 to 已修 — name the violated contract, triage the lowest real plugin boundary, explain the causal mechanism and check omission, write a red-first regression locked by reverse-patch falsification, sweep sibling surfaces, and close honestly.
whenToUse: A bug card exists in _backlog/bugs/ (排查中, 修复就绪, or 修复落地) or a batch of bugs shares a root cause. Not for in-scope fixes resolved immediately in the same change without a card, not for undecided product behavior (open an issue instead), and not a substitute for bugs/README.md state guards.
---

# Fix a DSH plugin defect: contract, boundary, mechanism, falsifier

**Input:** an active bug card (`_backlog/bugs/BUG-<编号>-<slug>.md`) with observed symptoms, severity and current state.
**Output:** the minimal fix at the owning layer, a red-first permanent regression verified by falsification, sibling surface check, updated card evidence (`## 复现`, `## 根因`, `## 修好定义`, `## 修复关联`, `审查：`, `去向：`), and the card archived in `_archive/fixed_bugs/` as `已修`.

This method executes inside the state machine and authorization rules owned by [bugs/README](../bugs/README.md) and [_backlog/AGENTS](../AGENTS.md). Evidence commands and lanes come from [docs/testing](../../docs/testing.md) and [docs/reference/commands](../../docs/reference/commands.md); DSH plugin discipline lives in [docs/policy](../../docs/policy.md). Do not duplicate those tables here.

## 0. Why a DSH plugin bug is boundary-first

A defect in this repo can pass at one boundary and fail at the next: domain unit tests read TypeScript source, runtime composition loads built `lib/` through Cordis and `patches/*.patch.yml`, installed product smoke runs packed tarballs in an isolated `DSH_HOME`, browser views mount React slots via `./client`, and model behavior depends on the assembled request and skills.

Fixing or testing at a lower boundary than the failure is a **false green**. Follow the repo's five-step plugin evidence ladder ([docs/testing](../../docs/testing.md)) and never conflate: source compiles ≠ built `lib/` fresh ≠ loader composes ≠ tarball installs ≠ model/browser behaves.

## 1. Name the violated contract and triage

1. **Contract or undecided behavior.** Quote the existing contract, invariant, gate or test expectation that the behavior violates. If the expected behavior itself is undecided or contested, **stop**: open or route to an [issue](../issues/README.md); do not invent product decisions inside a bug fix.
2. **Surface and lowest real boundary.** Pick the first owning surface from the table below and the lowest real boundary that can observe the failure.
3. **DSH invariant at stake.** Check which applies: fail-loud error handling (no silent `catch` collapse), dual-end `lib/` freshness (门禁 7), registrations bound to Cordis `ctx.effect` / disposal lifecycle, physical isolation of `<cabinetHome>/` vs `<deskDir>/` and 3-tier presets ([security contract](../../docs/contracts/security.md)), the 5 DSH cross-version guardrails (门禁 2), English-only model-facing prose, or read-only `vendor/dsh`.
4. **Authorization channel.** Per [bugs/README](../bugs/README.md): P1/P2 repair fixes self-authorize when flipped to `修复就绪`; P0 or fixes touching root `AGENTS.md`, entry chains, gate/acceptance contracts, `docs/` contracts, public package behavior or recorded notes flip to `等人拍板` first.

| Symptom surface | Owning surface | Lowest real boundary | Typical false green |
|---|---|---|---|
| Pure core (safety, verify, roster, brain, IFC) | `packages/dsh-smart-assistant/src/core/` | `pnpm test:spec` (`tests/core/*.spec.ts`) | Mocking the parser or testing an unused helper |
| Host services, hooks, `/api/cabinet.*` routes | `packages/dsh-smart-assistant/src/host/` | `pnpm test:spec` (`tests/host/*.spec.ts`) | Calling pure core logic without Cordis / disk / auth cookie |
| Model prompts, curated skills, three-tier presets | `packages/dsh-smart-assistant/presets/` + `patches/*.patch.yml` | `pnpm build` → `pnpm verify` + `repo-live-probe` (`pnpm e2e:dsh --profile dev-task`, test home only) | Unit-testing prompt strings without checking assembled prompt/tools; probing the user's dev home |
| Browser slots, Cabinet panel, SourceLinkedReader | `packages/dsh-smart-assistant/src/client/` | `pnpm test:spec` (`tests/client/*.spec.ts`) + `pnpm e2e:ui` (`pnpm preflight`) + `pnpm shots` | Testing React shim alone for DOM/layout/boot bugs; writing test data into `runtime/harness-home` |
| Patch rows, package exports, self-contained `lib/` | `patches/*.patch.yml`, `package.json`, `tsdown*.config.ts` | `pnpm build` → `pnpm test` (`tests/composition/*.spec.ts`) + `pnpm verify` | Reading YAML or calling `apply(ctx)` manually instead of built `lib/` |
| Shipped tarball, `bootstrap.mjs`, clean installs | `bootstrap.mjs`, `tools/release/`, `package.json` | `pnpm test:checks` + `pnpm release-smoke` / `checks/release/install-parity.ts` | `pnpm start` dev overlay green claimed as installed-tarball green |
| Repo gates, generators, dev launchers | `checks/`, `tools/` | `pnpm test:checks` (with negative fixture) + `pnpm verify` | Hand-running a happy path without prove-it-red negative fixture |
| Upstream DSH platform mechanism | `vendor/dsh/` (strictly read-only; pinned detached tag) | Read pinned source + seam probe; record upstream gap | Patching/branching `vendor/dsh/`, trusting `~/.dsh`, or bumping pins without explicit human sync directive |

## 2. Batch mode: cluster by shared mechanism before fixing

Trigger: two or more active bug cards share a suspected mechanism, contract family, or work slice.

1. **Cluster table first.** Before editing code, list candidate cards in one table (on the primary card or batch work record): Card | Symptom | Surface/boundary | Shared invariant/mechanism | Severity | Disposition.
2. **Group by mechanism, not file or wave.** Test the grouping by checking whether one single rule/owner fix makes every member's reproduction pass. Split out any card with a different contract or requiring `等人拍板`.
3. **One owner fix, per-card regressions.** Fix the shared owner once, but add a distinct regression case naming each card's symptom so every card carries its own red/green proof.
4. **Non-bugs & duplicates.** Close with `去向：none` and clear reason/pointer; no speculative code edits.
5. **Close the group as one change.** Once the shared fix and every member's regression are green, flip all fixed cards to `已修` and `git mv` the whole group to `_archive/fixed_bugs/` in the same change, updating both indexes. Any sibling that no longer belongs to the cluster gets its own disposition; never leave a fixed sibling active.

## 3. Reproduce at the lowest real boundary (`排查中`)

Build the smallest deterministic reproduction at the chosen boundary and run it:

- Record in `## 复现`: exact command/input/fixture, environment isolation (`DSH_HOME` under `runtime/tmp/`, never `~/.dsh`), expected vs observed output. **A described reproduction not actually executed is only a hypothesis.**
- For intermittent bugs, capture timing/concurrency conditions and control clocks, locks or ordering inside a deterministic test instead of adding `sleep` or retries.
- Do not rely on one-off artifacts under `runtime/` as the durable reproduction; translate the scenario into a runnable command or permanent test fixture.
- If not reproducible at any shipped boundary, stay in `排查中` (or request reporter environment via `等人拍板`); never guess and patch blindly.

## 4. Localize, explain causal mechanism & check omission (`排查中` → `修复就绪`)

1. **Falsifiable hypotheses.** Form 3–5 hypotheses with explicit refutation tests, varying one factor at a time. Keep withdrawn hypotheses on the card as evidence.
2. **Causal mechanism (not line numbers or restated symptoms).** Record in `## 根因`:
   - **Trigger:** input, state or environment condition that initiates the failure;
   - **Mechanism:** which invariant was violated in which owning module/contract, and how that produces the symptom;
   - **Boundary:** neighboring paths/states that must remain unaffected;
   - **Falsifier:** what change reintroduces the failure (verified later when testing the regression).
3. **Check omission (`本该红的检查`, required for P0/P1; explicit decision for P2).** Answer which existing test lane or `pnpm verify` gate should have caught this and why it missed: missing test surface, unexecuted path, weak assertion, seam bypassed by mocks, positive-only check, or skipped check.
4. **Class graduation & surface-family sweep.** State `同机制第 <N> 次` and answer: *which duplicated fact copy or per-caller obligation does this fix delete and consolidate into a single owner?* When the defect involves boundary containment, path resolution, error collapse or CLI guards, scan all sibling entrypoints/commands in the same family before coding.
5. **Write `## 修好定义` before flipping to `修复就绪`.** Name the permanent regression test/gate (`<file> :: <case>`), the complementary/unaffected boundary that stays green, and the negative/recovery condition. For riding dependencies, explicitly name the owning card or gate.

## 5. Red, fix, green, and falsify (`修复就绪` → `修复落地`)

1. **Red first.** Add the failing regression test (or prove-it-red negative fixture for a gate) at the chosen boundary **before** fixing production code. Run it and confirm it fails for the violated contract (not setup errors).
2. **Minimal fix at the owner.**
   - Fix the generator, schema or single owner — never hand-edit generated files (`tsconfig.tsx.json`, `lib/`, `_dist/`).
   - Keep unrelated refactors out of the diff so the fix and its falsifier stay clean.
   - Never relax assertions, skip tests, add `sleep`/retries, or patch `vendor/dsh`.
3. **Green + falsifier check.** Re-run the boundary test (`exit 0`) plus `pnpm build` if `lib/` is consumed. Verify the regression catches the bug by confirming the pre-fix state (or temporarily reverting the fix hunk alone) turns the new test red.
4. **Record evidence in `## 修复关联`.** Log only commands actually executed after the final edit, changed paths, permanent regression path, and sibling sites swept.

## 6. Honest review and close (`修复落地` → `已修` / `待修`)

1. **Checks & review.** Run the mechanical floor (`pnpm check` = `typecheck` → `test` → `verify`) plus the boundary-required commands from [docs/testing](../../docs/testing.md) (e.g., `pnpm preflight`, `pnpm shots`, `repo-live-probe`, or `pnpm release-smoke`). Perform risk-based semantic self-review and obtain user acceptance where required (P0, public behavior, product taste). Record `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由` honestly.
2. **Route disposition (`去向：`).** Per [issue-to-note](issue-to-note.md), [notes/AGENTS](../../notes/AGENTS.md), and local provenance [Note intake owner-first](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md):
   - Local or mechanical repair with no lasting rule → `none`. This is the default: the card's root cause and the regression test already carry the why.
   - The fix establishes a rule whose rationale code, tests, and current docs cannot carry — a class-level boundary, a new single owner, a persistent design rule → `implemented` note in the same change (linked from its live owner doc per Gate 16). A shared-root-cause fix that the tests alone explain is still `none`.
   - Investigation empirically falsifies a tempting workaround, architectural shortcut, or upstream assumption that future sessions would retry → update the owning note's `## Alternatives considered` / `## Negative knowledge`, or emit a `notes/rejected/{class}/` note with a live `docs/` inbound pointer (see [notes/rejected/AGENTS](../../notes/rejected/AGENTS.md) & [issue-to-note](issue-to-note.md)).
   - Deliberate follow-up/re-evaluation threshold → `deferred` pointer in `_backlog/triggers.md`.
3. **Archive.** Update `status: 已修` (or `待修` if unfixed/non-defect with explicit first-line reason), `git mv` to `_backlog/_archive/fixed_bugs/` (or `suspended_bugs/`), update both indexes, and keep code/tests/guard/note in the same change. A bug cluster closes as a group (see §2 step 5): every fixed member archives in this change. Never reopen a closed `已修` card (a recurrence opens a new card referencing the old one).

## Stop conditions

Stop and escalate instead of improvising when:

- The defect cannot be reproduced at any shipped boundary and no seam exists to test it.
- Expected contract behavior is ambiguous or contested (route to an issue).
- The fix requires modifying `vendor/dsh` or adjusting its pinned upstream tag (`等人拍板` — `vendor/dsh` is strictly read-only and may ONLY be adjusted upon an explicit, deterministic human request via `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`), changing core DSH agent-loop invariants, or touching an unreleased protected surface.
- Only a lower-boundary unit test exists while the failure lives in composition, tarball install, browser rendering or model request assembly.

## Anti-patterns

- Guessing a fix before reproducing on the real boundary.
- Writing a file path + line number or restating the symptom as `## 根因`.
- Writing the regression test after the fix so it was never observed red, or testing implementation details instead of contract behavior.
- Patching one caller while sibling entrypoints keep the same bug, or editing generated outputs instead of generators.
- Treating P2 as an excuse to skip `## 修好定义` or boundary verification.
- Using `sleep`, `retry`, or weakened assertions to turn a flaky test green.
