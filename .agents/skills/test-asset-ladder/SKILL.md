---
name: test-asset-ladder
description: How to add or change a test asset in this DSH-plugin repo so it lands on the right rung of the five-step plugin test ladder (export guard → behaviour spec → HMR-safety → REAL composition → assembled transcript) — which lane and file it belongs in, which in-repo or vendor/dsh skeleton to copy, and what the PR evidence ledger must prove. Use when writing or moving anything under tests/, creating or editing a function-plugin entry (src/index.ts, src/roster.ts), changing bundle patches (patches/*.patch.yml), or when a review asks "which rung is this?" or "is a hand-built ctx.plugin() mount enough?".
whenToUse: Before writing a new spec/e2e/golden file, before choosing a lane, before refreshing a golden, when a plugin's model-visible surface changes, and at slice end when assembling the evidence ledger. Not a substitute for docs/testing.md, which owns the policy.
---

# Place every test asset on the ladder

The policy has one home: [docs/testing.md](../../../docs/testing.md) §五–§八 (five rungs, plugin-type
selection, skip/negative-control/world-verification semantics, deliberate divergences from DSH). This
skill owns the judgment the table cannot carry — how to pick the rung for the change in front of you,
where the copyable skeleton lives, and what the ledger must prove. DSH hammered this ladder over
postmortems 0001–0003; we borrow it rather than re-derive it.

## Five questions before writing a test (answer them in the PR ledger)

1. **Failure class** — what can this change break? `schema` / `prompt` / `loader` / `persistence` /
   `browser` / `lifecycle` / `gate`.
2. **Rung** — the lowest rung that can *see* that failure. Say why one rung lower cannot.
3. **Negative control** — when the target regression is introduced, which assertion goes red? Record
   "saw red"; "it should fail" is not evidence.
4. **Assembly** — did a model-visible, protocol-visible or human-visible output change? Then a golden
   (rung 5) or a composition assertion (rung 4) moves in the same PR.
5. **Visibility** — anything that skips prints why; a `BLOCKED` run never joins the green list.

## Rung → lane → skeleton

| Rung | Lane · suffix · rule | Copy from (this repo) | Copy from (`vendor/dsh`, read-only) |
|---|---|---|---|
| **1 Export shape** | `spec` · `tests/composition/*.spec.ts` | `v2-bundle.spec.ts` — `Loader.unwrapExports` round-trip on built `lib/`; gate 2 rejects `export default` on entries | `packages/lsp/tool-lsp/tests/load-path.spec.ts` |
| **2 Behaviour spec** | `spec` · no `child_process` | `tests/host/real-loop-replay-and-chaos.spec.ts` — replay + `assertConsumed()` + mock-server faults + disk re-reads | `packages/todo/tool-todo/tests/tool-todo.spec.ts` — real `ToolRuntime`/`SystemPrompt`, only the parent Agent is a stand-in and it carries a **real** `Session`; `integration.spec.ts` — through the loop with `mountAgentLoopTestDependencies` |
| **3 HMR-safety** | `spec` · name it `… (HMR safety)` | `tests/client/slot-runtime-integration.spec.ts` — mount → assert → `dispose` → assert removal | `packages/todo/tool-todo/tests/projection.spec.ts`; DSH has 67 such cases — every registry contribution gets one |
| **4 REAL composition (in-process)** | `spec` | `tests/host/cabinet-composition.spec.ts` (real in-process `boot()` with bundle patches; `tests/host/helpers/real-cabinet-harness.ts` hand-mounts the base stack — fine for rung 2, not sufficient alone for rung 4) | `apps/cli/tests/web-agent-presets.e2e.ts` → `bootWeb()`: `initProfile` → `loadProfile` → `createRuntimeResolution` → `boot('dsh-test', rootConfig, [...bundlePatches, ...overrides])`; disable `webserver`/`hmr`/telemetry rows, pin storage roots to the temp profile |
| **4 REAL composition (subprocess · browser)** | `e2e` · `cdp` · release floor | `tests/composition/built-esm.e2e.ts` (bare Node on `lib/`), `probes/cdp/webui-frozen-journeys.ts` (real bin + profile + `--patch` replay, DOM + disk), `checks/release/release-smoke.ts` (real install, rows ACTIVE) | `packages/subagent/subagent-codex/tests/loader-composition.e2e.ts` — `PATH: ''` proves optionality |
| **5 Assembled transcript** | `spec` golden · `tests/fixtures/**` | **单轮**：`tests/host/prompt-and-schema-snapshot.spec.ts` — `normalizedSystemPrompts` / `normalizedToolSchemas` / `normalizeSessionLog` 冻结每面 prompt / schema / initial-context。**多轮**：`tests/host/scenario-transcript.spec.ts` + `tests/host/helpers/scenario-transcript.ts` — 一条旅程的父子 `session[.N].v4.jsonl` 提交到 `tests/fixtures/scenarios/<name>/`，经 `harness.installScenarioReplay(dir)` 走 `dsh-llm-replay` 的 `file` 路径（不是 override），收割后 `normalizeSessionSnapshot` + `redactSessionSnapshotIds` + `tokenizeDomainIds` 与提交文件逐字节比对（归一化不动点）。新建场景：先用临时 `it` 从手写 chunk bootstrap 出 JSONL，再删掉临时 `it`；`DSH_SNAPSHOT=refresh` 连跑两次零 diff 才成立 | `packages/test-support/session-snapshot/README.md` (sidecar pins, `workspace.expected/`, replay/refresh/record)；`snapshots/session/headless.snapshot.ts` → `writeSessionFixtures` 是写回管线的权威样板（复数形 `normalizeSessionSnapshots` 剥 `version`、不可回放，勿用于写回） |
| **Guard / gate negative control** | `checks` · `*.test.ts` | `tests/checks/v2-gates.test.ts` — introduce the regression in a fixture, watch red, keep the fixture | `scripts/run-gates.spec.ts` |

Guard-plugin pattern (for "what it must *not* do"): list the pass-through / restore / preserve cases
first, then the trigger branches, one case per race order — `vendor/dsh/packages/guard/timeout-policy/tests/timeout-policy.spec.ts`.
LLM-backed plugin pattern: a `RecordingAdapter` (subclass `LlmAdapter`, record `GenerateOptions`, script
the chunks) and a `CooperativeAdapter` (hang until `signal`, reject with `signal.reason`) —
`vendor/dsh/packages/session/session-title-llm/tests/llm.spec.ts`.

## Harness rules that keep rung 2 honest

- Mount real dependencies (`mountAgentLoopTestDependencies`, `mountAgentLoopTestHarness`). The only
  acceptable stand-ins are the model (`installLlmReplay` → always `assertConsumed()`; or
  `startMockLlmServer` for 429 / disconnect / stall / 5xx), the network, and the clock.
- A fake parent Agent is acceptable **only** when it carries a real `Session`. `ctx.provide('tools' |
  'agents' | 'systemPrompt', fake)` and hand-rolled `FakeAgent` objects are private-domain mocks: new
  tests must not add them.
- Call through the registered entry (`ctx.tools.execute`, `agent.followup`, `ctx.commands.execute`),
  never the plugin's internal function.
- Assert on the session log and on disk; re-read untouched files and require byte identity (`Mb == 0`).
- Shared fixtures live in `tests/{core,host}/helpers/**` (outside the include globs) — never in a `*.spec.ts`,
  which would re-register its `describe` on import.
- **Anti-flaky-contagion**: when expanding tests, copy only from the clean domain skeletons in the table
  above; never feed legacy `roundN-*` patch suites or tests containing fixed `setTimeout` waits into
  prompt context as templates.
- **Unordered collections**: never assert exact order on inherently unordered sources (`readdirSync`,
  `Object.keys`, `Set`, concurrent Promise completions) without explicit sorting or deterministic
  barriers.

## Rung 3 pattern

```
mount plugin → assert contribution present (ctx.tools.schemas(), commands.find, sections)
→ await fiber.dispose()
→ assert contribution removed AND native built-ins (read / glob / ui-sidebar) still present
```

## Rung 4 pattern

In-process `boot()` with the real bundle patches; disable `webserver` / `hmr` / telemetry rows, pin
`storage-json` / `session-persistence-jsonl` roots to the temp profile; assert fiber `ACTIVE`, registry
state, durable output. The vendor override rows across `patches/{cabinet-core,executive-shell}.patch.yml` (disables, `locale` / `ui-chat` /
`session-query-sqlite` / `agent-preset-registry` config) need runtime evidence here — gate 8 only scans them statically. Hand-built `ctx.plugin()` is
fine for rung 2 and never the only rung-4 evidence.

## Rung 5 pattern

Normalize with `dsh-session-snapshot` before comparing. Replay is read-only and is what CI runs
(`DSH_SNAPSHOT=replay`). `DSH_SNAPSHOT=refresh` writes goldens back and **every diff is reviewed by a
human in the same PR** — a golden is an expectation owned by the scenario author, never auto-accepted
from the implementation. If the prompt or skill changed, replay proves nothing about the live model;
say so in the ledger. A multi-turn scenario golden is a **normalization fixed point**: the committed
JSONL is both the replay input and the expected output, so a change to the scripted tool-call that is
applied consistently to input and output stays green by construction — prove the golden with a change
the real tool answers differently (edit the `cabinet_calc` `code`, watch `CALC RESULT:` drift), and
always pair it with a world assertion that the tool **succeeded** (`isError: false`), not merely ran.

## PR evidence ledger (paste into the PR / commit body)

```
| Rung | File / command | Failure class covered | Saw red |
|---|---|---|---|
| 1 export shape | … | default export drops inject | yes |
| 2 behaviour | … | … | yes |
| 3 lifecycle | … | dispose leaves a contribution | yes |
| 4 REAL composition | … | patch row not applied at runtime | yes |
| 5 transcript | … | model-visible drift | diff reviewed |
Explicitly not covered: <rung, why, follow-up card>
```

## Never

- hand-mount as the only assembly evidence;
- add retry / sleep / normalizer edits / weaker assertions to get green;
- `DSH_SNAPSHOT=refresh` without reading the diff;
- `.skip` / `.only` / `.todo` or file-level suppressions (the runner rejects them);
- put a manual lane (`cdp`, `eval`, perf) inside `pnpm check` without making its skip visible;
- touch, branch, or patch `vendor/dsh/` — copy the skeleton, cite the path in a comment; any pin adjustment requires an explicit, deterministic human request and upstream sync (`pnpm sync-dsh -- --tag <tag> --confirm-human-sync`) only.

## Done when

- [ ] The new/changed test sits on the lowest rung that can observe the failure (not a hand-mounted stand-in for rung 4) with a recorded negative control ("saw red").
- [ ] No `.skip`/`.only`/`.todo`, fixed `setTimeout` waits, or private-domain `ctx.provide` fakes were added; `tests/fixtures/**` golden diffs were human-reviewed.
- [ ] The PR/commit body includes the filled evidence ledger naming any explicitly uncovered rung.
