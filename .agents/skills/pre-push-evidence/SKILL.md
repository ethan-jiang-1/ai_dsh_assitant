---
name: pre-push-evidence
description: How to pick the minimal credible evidence for a change surface before committing or handing over — which gate actually fails for which kind of edit, and which combinations are known to give false green. Use at the end of a slice, or when unsure whether typecheck/test/verify is enough.
whenToUse: Choosing what to run before a commit or handover; deciding whether a change needs a build, a live probe, or a release smoke. Not a substitute for semantic review.
---

# Pick evidence by change surface

The testing constitution and change-surface routing table live in [docs/testing.md](../../../docs/testing.md) (single source of truth). This skill holds the anti-false-green checks before commit/push.

## Anti-false-green rules

- **Build before trusting `lib/`-consuming checks.** Composition tests, `pnpm start`, `pnpm probe:live`, and `pnpm release-smoke` read `packages/dsh-smart-assistant/lib/`; run `pnpm build` first.
- **Browser rendering is not proven by happy-dom alone.** UI/route/slot edits require `pnpm cdp:journeys` + `pnpm walk:dirty` (in `runtime/e2e/`, never touching the user's `pnpm start` dev home; see [`probes/cdp/README.md`](../../../probes/cdp/README.md)).
- **Sweep sibling surfaces & keep branches exhaustive.** `git grep` sibling parsers/routes/views, handle every `ReadResult` variant explicitly, verify failed writes leave disk unchanged (`Mb == 0`), and include the complementary negative case (`not-X`).
- **A new gate without a red fixture is a claim, not a guard.** Prove red→green in `tests/checks/` (or `pnpm probe:gates`).
- **Never touch `vendor/dsh/`.** Confirm `git -C vendor/dsh status --porcelain` is empty and Gate 5 passes.
- **Report only what actually ran.** Chain checks with `&&` (exit 0 required); report blocked/skipped items honestly with reasons.

## Supplemental gates beyond `pnpm check`

Run `pnpm check:quick` first for fast feedback (`build` → `typecheck` → `lint` → `dup` → `verify:fast` → lane grammar), then `pnpm check` plus the matching surface row:

| If your diff touches… | Mandatory extra verification before commit/push |
|---|---|
| `packages/dsh-smart-assistant/package.json`, `bootstrap.mjs`, `patches/**`, `README.md` | `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke` |
| `packages/dsh-smart-assistant/src/client/`, `probes/cdp/` | `pnpm cdp:journeys` (plus `pnpm walk:dirty` / `pnpm e2e:ui` for visual checks) |
| `checks/`, `tools/`, `tsconfig*.json` | `pnpm typecheck && pnpm probe:gates` |
| Any high-risk surface listed in [commit-adversarial-review](../commit-adversarial-review/SKILL.md) or any P0/P1 fix | Run fresh-context 4-shot adversarial review and record `Adversarial-Review:` trailer |
| Multi-file work (`>= 3` code files) | Track in an active `_backlog/` card (Hard Rule 6) and settle/archive in the same change (Hard Rule 14) |

Optional local safety net: `pnpm install-hooks -- --install` (`CABINET_HOOK_STRICT=1` enforces strict mode).

## Done when

- [ ] `pnpm build` ran before any `lib/`-consuming check, and `pnpm check` plus every matching surface row exited `0`.
- [ ] `git -C vendor/dsh status --porcelain` is empty and Gate 5 passes.
- [ ] The handover lists only commands actually executed, with any skipped/blocked check stated honestly and high-risk commits carrying `Adversarial-Review:`.
