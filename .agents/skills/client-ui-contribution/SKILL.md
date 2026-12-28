---
name: client-ui-contribution
description: How to contribute UI to the DSH web client from this package — where the mechanism lives in vendor/dsh, and the paths, build, and checks that are specific to dsh-smart-assistant. Use when adding a sidebar panel, a brand mark, a right-sidebar tab, or any browser-side surface, or when a client plugin reports a pending entry that waits on a service.
whenToUse: Adding or debugging a browser-side surface from this package (sidebar panel, brand mark, right-sidebar tab, client service), or diagnosing a client entry that never activates. Not for host-plane services or model-visible tools.
---

# Contributing UI from this package

Mechanism lives in the pinned `vendor/dsh`. Read the page that owns the question, then use the paths and checks below. Do not paste those pages back into this skill.

## Read first

| Question | Page |
|---|---|
| Slot declaration, `inject` + `register`, lifecycle | [slots.md](../../../vendor/dsh/docs/subsystems/slots.md) |
| Boot graph, layers, Remote | [web-client.md](../../../vendor/dsh/docs/subsystems/web-client.md) |
| How a `dsh.client` declaration becomes a bundle | [dsh-client-modules README](../../../vendor/dsh/packages/client/modules/README.md) |
| Service `inject` vs module `external` vs `dsh.client.inject` (package ids) | [packages/client/AGENTS.md](../../../vendor/dsh/packages/client/AGENTS.md) — "The module graph sits below cordis DI" |
| Right-sidebar type + body, and what reload restores | [sidebar-right.md](../../../vendor/dsh/docs/subsystems/sidebar-right.md) and [ui-sidebar-right README](../../../vendor/dsh/packages/client/ui-sidebar-right/README.md) state section (navigation parameters are not layout state) |
| Adding a Remote method inside the harness repo | [adding-a-remote-api.md](../../../vendor/dsh/docs/cookbook/adding-a-remote-api.md) |

Worked registrations to copy from, not to restate: `vendor/dsh/packages/client/ui-schedule/src/client/index.ts` and `vendor/dsh/packages/client/ui-sidebar/src/client/index.ts`.

## This package

- Source is structured in three layers at `packages/dsh-smart-assistant/src/client/`: Layer 0 `contract/` (`*.module.css`, `theme-surface.css`, `ids.ts`, `contracts.ts`, `runtime.ts`, `i18n.ts`, `api.ts`, `theme.ts`, `navigation.ts`, `hooks.ts`, `markdown-safe.tsx`, `primitives.tsx`, `cards.tsx`), Layer 1 domain directories (`board/`, `reader/`, `panels/`, `conversation/`), and Layer 2 pure ESM `src/client/index.ts`. The served artifact is `lib/client/index.js` (CJS factory wrapped in `window.__ModuleLoader__.load`). Build ownership is [`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md); the client line of the running path is [`docs/architecture.md`](../../../docs/architecture.md).
- `src/client/index.ts` is pure ESM exporting only named `inject` and `apply` (`__ModuleLoader__.load` wrapping happens at build time in `tsdown.config.ts`). Client source imports directly from the 11-module `CLIENT_PLATFORM_MODULES` allowlist (plus `import type` from `cabinet-core/types` and relative `./` imports); `src/client/contract/runtime.ts` centralizes React JSX/host runtime helpers.
- Type a slot registration from the slot's declared props ([slots.md](../../../vendor/dsh/docs/subsystems/slots.md)). A hand-narrowed `{ name: string }` fails because entries also carry `id`, `order`, `label`, `key`.
- A new Remote namespace is a harness-repo typert change (the cookbook above). This package calls namespaces already in the pinned `@deepseek-ai/dsh-api-remotes/client.js` manifest (`skills`, `session`, `workspaceFiles`, `workspace`, `goals`, …), and serves Cabinet management endpoints through authenticated `/api/cabinet.*` routes registered on `ctx.connection.fetch.register` inside `cabinet-roster`. Panel data that is not one of those namespaces is stored under `<cabinetHome>/` or read through `workspaceFiles`.

## UI Subtraction & Slot Shadowing Parity (3-Question Check)

Whenever a client slot shadows, replaces, or trims a native DSH surface (for example `sidebar.workspaces` at `priority: -10`), verify all three parity seams before coding is considered done:

1. **Keyboard shortcut ownership**: Does DSH's native shortcut registry (`ui-workspace` `Alt+Meta+N` / `Alt+Meta+K` / `Alt+Meta+A`, etc.) still fire behind the shadowed slot? Intercept or preserve every affected shortcut explicitly so no orphan blank session or dead search trigger leaks through.
2. **Data & dotted Cordis service coverage**: List every native projection (`userQuestions`, `inbox`, `status`) and dotted Cordis service (`remote.userQuestions`, `modelDirectories`) the surface reads. Never assume `ctx.inject(['remote'])` grants `remote.userQuestions` — register each dotted namespace explicitly in `src/client/index.ts` and verify via `tests/host/cabinet-composition.spec.ts` and real Chrome `pnpm cdp:journeys`.
3. **Bidirectional state sync & surface ownership**: Actions reachable from both native DSH chrome and Cabinet surfaces (archive/unarchive, session switch, blank `hideChrome: true` sessions) must converge to one state. Keep `document.documentElement.dataset.dshaSurface` owned by the single root `ctx.effect` in `src/client/conversation/sidebar-slots.tsx` (enforced by Gate 2) so blank sessions and Hero unmounts never drop surface styling.

## Readable CSS, Budgets & `!important` High-Interest Debt

- Keep all client CSS formatted and line-diffable in CSS Modules (`src/client/contract/{shared,primitives,markdown}.module.css`, `src/client/panels/panels.module.css`, `src/client/reader/reader.module.css`, `src/client/board/board.module.css`, `src/client/conversation/conversation.module.css`) and `src/client/contract/theme-surface.css` (`?inline`, injected in `contract/theme.ts`). Never add `theme-styles.ts` or `*.styles.ts` files (banned by Gate 7b).
- Gate 7b client purity & style hygiene (`checks/gates/build-freshness.ts`): non-relative imports strictly confined to `CLIENT_PLATFORM_MODULES` (and `import type` from `cabinet-core/types`), zero `node:*` imports, CSS line length `<= 320` chars, CSS `[class*=]` host-internal attribute selectors `= 0`, CSS `!important = 0`, pure ESM entry `src/client/index.ts`, and AST-verified `lib/client/index.js` `__ModuleLoader__.load` + `require` allowlist.
- Gate 2 forbids bare `.toISOString()` display formatting inside `src/client/` (use explicit localized formatting or date-slice helpers) and forbids spreading fake `ctx.provide('sessions'|'remote'|'modelDirectories', ...)` mocks outside `tests/client/slot-runtime-integration.spec.ts`.

## 6-Blade UI Feature-Exit Checklist (Before Calling Any UI Change Done)

1. **Right-column / panel physics (`walk:dirty` 5 viewports)**: Does `pnpm walk:dirty` pass zero overflow, zero occlusion, zero icon-button squish, and valid `elementFromPoint` hit targets across `1440×900`, `1280×800`, `1024×768`, `1024×560`, and 200%-zoom equivalent `720×450` (including tabs inside My Team, Memory Hub, Routines, and Right Reader)?
2. **Locale purity (`en` & `zh`)**: Under `en-US`, do zero CJK characters leak into rendered slots (`tests/client/slot-runtime-integration.spec.ts` Contract 1 & `geometry-invariants.ts` `nonCjkLocalePurity`)?
3. **Double-click & draft concurrency**: Are all create/save/confirm buttons guarded by a synchronous `busyRef` single-flight lock, and do panel switches/closings guard dirty text (`tests/client/ux-invariants-contracts.spec.ts`)?
4. **Shortcuts & Brand safety**: Do `Alt+Meta+A/N/K` and clicking Brand keep primary Lobby/Home safe without spawning orphan sessions (`cdp:journeys` J8, J10)?
5. **Cross-panel reader handoff & reload**: Does opening a deliverable from My Team / Matter / Memory Hub mount the live `RightbarSeat` even under throttled `rAF` or session switching, and survive a real `Page.reload()` (`cdp:journeys` J9)?
6. **Clean unmocked seam**: Did new optional services register in `src/client/index.ts` (including dotted services like `remote.userQuestions`) and pass `cabinet-composition.spec.ts`?

## Checks

1. `pnpm build` — the dev profile links the package and the composition consumes `lib/`.
2. Start the isolated test UI (never point visual verification at the user's `pnpm start` dev instance):
   `pnpm e2e:ui` — same prepare/setup/build/preflight pipeline against `<repo>/runtime/e2e/home` with its own ledger; it prints `URL: …`. Clear the test world with `pnpm e2e:clean`; headless probes use `pnpm e2e:dsh`.
3. `node probes/cdp/webui-preflight.ts '<url with token>'` — green before a human opens it. It checks auth, that every combo parses, that our bundle registers, that the boot graph is satisfiable, and that every `remote.<ns>` we inject exists in the Remote manifest.
4. Run `pnpm check:ui` (build + `tests/client` specs + `verify:fast` + `cdp:journeys` J1–J12 + 5-viewport `walk:dirty`) for layout, shortcut, or cross-slot changes before handing over.
5. Hand over the URL only after that.

`pnpm verify` is the static half (the client bundle stays classic-script-safe, including no bare runtime imports). Preflight is the live half. One green does not cover the other.

## Done when

- [ ] All 3 parity seams (shortcuts, dotted Cordis services, bidirectional state/`data-dsha-surface`) and the 6-Blade UI exit checklist pass.
- [ ] `pnpm build` and `pnpm check:ui` (including `tests/client`, `verify:fast`, `cdp:journeys`, and 5-viewport `walk:dirty`) exit `0` against `runtime/e2e/home` (never the user's `pnpm start` dev home).
- [ ] Zero `!important`, zero `[class*=]` selectors, CSS lines `<= 320` chars, and preflight passed before handing over any URL.
