---
name: repo-live-probe
description: How to prove that a model-visible change actually reaches the request — run a headless one-shot against the dev-task profile, unpack its session log, and inspect the assembled system prompt and tools. Use when a change touches prompt sections, tool descriptions, persona, or seat context and "the tests pass" is not enough.
whenToUse: Verifying model-visible surfaces end-to-end (system prompt sections, tools, seat persona, memory snapshot), measuring prompt section bytes, or reproducing a "the model did not see it" report. Not for pure-core logic — that is a unit test.
---

# Live probe: read the request that actually went out

Tests prove the code; only the session log proves **what the model received**. This skill is the
loop that answers "did it actually ride in the request?" without guessing.

## The loop

1. **Build before you probe** if anything under `src/` changed. The dev profile installs the
   package by link, and the composition consumes `lib/` — probe an un-built tree and you measure
   yesterday's behavior.
2. **Run a headless one-shot from the repo root in the isolated test home**:
   ```sh
   mkdir -p runtime/tmp/scratch/live-probe
   pnpm e2e:dsh --profile dev-task "<probe task>" > runtime/tmp/scratch/live-probe/probe.log 2>&1
   ```
   `pnpm e2e:dsh` sets `ASSISTANT_DSH_HOME=<repo>/runtime/e2e/home` (its own profile + ledger),
   runs `setup.sh` there, and stages credentials from the dev home as a 0600 copy; the user's
   `pnpm dsh` dev home is untouched. Do not swap it for bare `pnpm dsh` when probing. All ad-hoc
   probe logs stay under `runtime/tmp/scratch/<topic>/` (hard rule 9); probe session data stays in
   the test home until `pnpm e2e:clean` (or `--runs` for automated scenes).
3. **Write the probe task so it can only answer from resident context** — e.g. "do not call any
   tool; answer only from what is already in front of you; if it is not there, say so." That turns
   the request into a clean measurement: an honest "I do not have it" is a finding, not a failure.
4. **Take the session by diff, never by "newest".** Under parallel runs `ls -t` can point at
   another conversation. Snapshot the session directories before the probe and diff after — the
   new directory is yours:
   ```sh
   TEST_HOME=runtime/e2e/home
   find "$TEST_HOME/sessions" -mindepth 2 -maxdepth 2 -type d 2>/dev/null | sort > runtime/tmp/scratch/live-probe/sessions-before.txt
   # …run the probe…
   comm -13 runtime/tmp/scratch/live-probe/sessions-before.txt <(find "$TEST_HOME/sessions" -mindepth 2 -maxdepth 2 -type d | sort)
   ```
   Unpack the compressed session log into `runtime/tmp/scratch/live-probe/`:
   ```sh
   zstd -dc "$TEST_HOME/sessions/<project>/session-<uuid>/session.v*.jsonl.zstd" > runtime/tmp/scratch/live-probe/probe.jsonl
   ```
   (List the directory first — do not hardcode the `v<n>` generation in scripts.)
5. **Enumerate the event types before reading any field.** Event shapes differ per type and
   guessing costs a round trip:
   ```sh
   python3 -c "import json,collections; c=collections.Counter(json.loads(l)['type'] for l in open('runtime/tmp/scratch/live-probe/probe.jsonl') if l.strip()); print(c)"
   ```
   Verified paths: the assembled system prompt is in `system/message` → `data.message.content[].text`;
   an inbound task is in `user/message` → `data.content[].text` (a different nesting). Tool calls
   and results carry their own shapes; inspect one sample event first.
6. **Measure section bytes** by locating the section headers and subtracting, rather than eyeballing
   the whole prompt.

## Hard-won details

- **A one-shot session has exactly one request.** Any "it will be warm on the next turn" behavior
  is untestable here — and that is precisely the class of bug one-shots catch. If a section must be
  resident (e.g. frozen `USER.md` / `MEMORY.md` snapshot), prove it **on the first request**.
- **Probe twice for before/after**: run the same task on the pre-change build and post-change
  build, and compare the unpacked `system/message` sections directly.
- **A tool-using answer hides resident state.** If the model calls a file/recall tool and reports
  the answer, you have proven the tool, not the resident prompt. Ask for a no-tool answer when the
  resident prompt is the thing under test.
- **For Web-only surfaces** (`cabinet-roster`, `/api/cabinet.*`, live seat rotation), `dev-task`
  explicitly disables `cabinet-roster`; use `pnpm e2e:ui` (or `probes/cdp/probe-service.ts` +
  `probes/cdp/cdp-driver.ts`) against `--profile dev` in the test home instead. `pnpm start` is
  for the user's own dev instance, not for probes.

## When the probe disagrees with the tests

Believe the probe, then find out why the test was blind. The usual causes: the test constructs the
service directly instead of assembling the prompt; the test asserts the section is registered
rather than what it resolves to; or `lib/` was stale because nobody rebuilt. Record any lasting
tradeoff in `notes/` — this skill produces evidence, it does not own decisions.
