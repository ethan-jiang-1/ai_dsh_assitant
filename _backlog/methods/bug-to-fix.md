---
name: bug-to-fix
description: Repo-specific DSH plugin boundary triage, batch clustering, and exit checklist for active bug cards in _backlog/bugs/. Pairs with global diagnosing-bugs and tdd skills.
whenToUse: An active bug card exists in _backlog/bugs/ (排查中, 修复就绪, or 修复落地), or a batch shares a root cause. Not for inline fixes without a card or undecided product behavior (open an issue).
---

# Fix a DSH plugin defect (repo-specific overlay)

Use the global `diagnosing-bugs` and `tdd` skills for the general investigation and red→green loop. This file adds only the DSH-plugin boundaries, clustering rule, and exit contract required inside this repo. State transitions and authorization belong to [bugs/README](../bugs/README.md) and [_backlog/AGENTS](../AGENTS.md); evidence commands belong to [docs/testing](../../docs/testing.md) and [docs/reference/commands](../../docs/reference/commands.md).

## 0. Boundary-first triage (avoid lower-layer false greens)

Never conflate: source compiles ≠ built `lib/` fresh ≠ loader composes ≠ tarball installs ≠ browser/model behaves. If expected behavior is undecided, stop and route to an [issue](../issues/README.md).

| Symptom surface | Owning surface | Lowest real boundary | Common false green |
|---|---|---|---|
| Pure core (safety, verify, roster, brain, IFC) | `packages/dsh-smart-assistant/src/core/` | `pnpm test:spec` (`tests/core/*.spec.ts`) | Mocking the parser or testing an unused helper |
| Host services, hooks, `/api/cabinet.*` routes | `packages/dsh-smart-assistant/src/host/` | `pnpm test:spec` (`tests/host/*.spec.ts`) | Calling pure core without Cordis / disk / auth cookie |
| Prompts, curated skills, 3-tier presets | `packages/dsh-smart-assistant/presets/` + `patches/*.patch.yml` | `pnpm build` → `pnpm verify` + `repo-live-probe` (`pnpm e2e:dsh`) | Unit-testing prompt strings instead of assembled request/tools |
| Browser slots, Cabinet panel, Reader | `packages/dsh-smart-assistant/src/client/` | `pnpm test:spec` (`tests/client/*.spec.ts`) + `pnpm e2e:ui` / `pnpm cdp:journeys` | happy-dom alone for layout/DOM/boot; writing to `runtime/harness-home` |
| Patch rows, exports, self-contained `lib/` | `patches/*.patch.yml`, `package.json`, `tsdown*.config.ts` | `pnpm build` → `tests/composition/*.spec.ts` + `pnpm verify` | Reading YAML or manual `apply(ctx)` instead of built `lib/` |
| Shipped tarball, `bootstrap.mjs`, clean install | `bootstrap.mjs`, `tools/release/`, `package.json` | `pnpm test:checks` + `pnpm release-smoke` | `pnpm start` dev overlay green claimed as tarball green |
| Repo gates, generators, dev launchers | `checks/`, `tools/` | `pnpm test:checks` (with red fixture) + `pnpm verify` | Positive-only check without a prove-it-red fixture |
| Upstream DSH mechanism | `vendor/dsh/` (strictly read-only) | Read pinned source + seam probe; record gap | Patching/branching `vendor/dsh/` or touching `~/.dsh` |

## 1. DSH invariants & authorization gate

- Check which invariant is at stake: fail-loud errors (no silent `catch` collapse), dual-end `lib/` freshness (Gate 7), Cordis `ctx.effect` disposal, `<cabinetHome>/` vs `<deskDir>/` and 3-tier isolation ([security contract](../../docs/contracts/security.md)), 5 DSH cross-version guardrails (Gate 2), English-only curated skills, and read-only `vendor/dsh`.
- Authorization ([bugs/README](../bugs/README.md)): P1/P2 fixes self-authorize at `修复就绪`; P0 or changes touching root `AGENTS.md`, entry chains, gate/acceptance contracts, `docs/` contracts, public package behavior, or recorded notes flip to `等人拍板`.

## 2. Batch mode: cluster by shared mechanism before fixing

When two or more active bug cards share a suspected mechanism:

1. Build one cluster table before editing code: `Card | Symptom | Surface/boundary | Shared invariant | Severity | Disposition`.
2. Group by mechanism (one owner fix clears every member's repro), not by file or audit round; split out different contracts or `等人拍板` cards.
3. Fix the shared owner once, and add a distinct regression case naming each card's symptom.
4. Non-bugs and duplicates close with `去向：none` and evidence (no speculative edits).
5. Close the entire fixed group in one change (`status: 已修`, `git mv` to `_archive/fixed_bugs/`, sync both indexes). Never leave a fixed sibling active.

## 3. Minimum fix & falsifier loop

1. Record an actually executed deterministic repro in `## 复现` (isolated `DSH_HOME` under `runtime/tmp/`, never `~/.dsh`). Keep falsified hypotheses on the card.
2. In `## 根因`, state Trigger, Mechanism, Boundary, Falsifier, `本该红的检查` (required for P0/P1), and `同机制第 <N> 次` (sibling-surface sweep).
3. Write the five-axis `## 修好定义` (值域 / 表示 / 时序 / 相反证据 / 升维; `M7`/`M9` may not waive 时序) before flipping to `修复就绪`.
4. Red first → minimal fix at the single owner (never edit generated `lib/`/`_dist/`/`tsconfig.tsx.json`) → green + reverse-patch falsifier check → log only commands actually executed in `## 修复关联`.

## 4. Close honestly & route disposition

- Run `pnpm check` plus the boundary-required commands from [docs/testing](../../docs/testing.md). Record `审查：agent / user / 跳过 — 理由` honestly.
- Route `去向：` per [issue-to-note](issue-to-note.md), [notes/AGENTS](../../notes/AGENTS.md), and [Note intake owner-first](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md): default `none` (root cause + regression test carry the why); write `implemented` / `bug-fix` only for a lasting rule code/tests/docs cannot carry; write or update `notes/rejected/` when debugging empirically falsifies a tempting workaround or upstream assumption.
- Archive in the same change (`pnpm backlog:close-bug -- BUG-NNN --date YYYY-MM-DD`). Never reopen `已修` (a recurrence opens a new card referencing the old one).

## 5. Stop conditions

Stop and escalate (`等人拍板` or an issue) when: the bug cannot be reproduced at any shipped boundary; expected contract behavior is ambiguous; fixing requires editing `vendor/dsh` (only explicit human `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` may bump the pin); or only a lower-layer unit test exists while the failure lives in composition, tarball install, browser, or assembled prompts.
