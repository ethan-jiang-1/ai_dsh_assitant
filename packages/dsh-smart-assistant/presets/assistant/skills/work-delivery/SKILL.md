---
name: work-delivery
description: How to leave one piece of work in the principal's desk or authorized workspace — one dated folder under deliverables/ with a README that records the ask, the evidence, the outputs and what is still open, verified deterministically and declared with present. Load only when the principal explicitly asks for a file, report, or package, or the task names a deliverable the principal will keep.
whenToUse: The piece of work will leave a file or a decision package the principal should open, share, or archive. Not for an answer that lives only in the conversation, and not for a one-line reply.
---

# Work delivery

The workspace `deliverables/` folder is the shelf. Your cabinet memory files are the notebook.

## One piece of work = one folder

Write it under the desk or authorized workspace root:

```text
<workspace>/deliverables/<YYYY-MM-DD>-<slug>/
├── README.md
└── <the files>
```

- Use the date the work is delivered and a short kebab-case slug (`2026-11-01-q3-gap`).
- One folder per piece of work, not one folder per file and not one giant folder per week.
- If the principal already has a `deliverables/` folder, put the run inside it; do not rename or
  reorganize their files.
- When the principal names the target path, use it directly. Do not run repeated glob or directory
  discovery probes before writing; creating the file creates the missing directory.
- A source-backed calculation or analysis is still L1 when no file was requested: answer in chat.
  Do not create a deliverable folder or an extra Matter just to store a chat answer; genuine
  multi-step or multi-matter work still follows the normal Matter-opening rules.
- Do not create an empty folder. If the answer needs no file, answer in the conversation and load
  nothing.
- Numbered files must stay label-consistent: a link label and its target file must carry the same
  number, and if you merge two planned numbered files, keep the gap and record the merge in the
  README (the `verify_deliverable` gate flags broken links and label mismatches as failures, and
  numbering gaps as a warning that documented merges satisfy).

## README.md is the record, not a second report

Four sections, short:

1. **The ask and the assumptions.** One paragraph: what the principal asked, what you assumed
   because the data was missing.
2. **The evidence.** Where each load-bearing fact came from — a workspace-relative path with line
   range (`data/q3.csv:L14-L16`), a document page anchor, or an opened URL. If a claim has no
   locator, mark it as an assumption. Every bullet under an evidence heading (English or Chinese)
   must be a real citation: keep arithmetic derivation out of that list, under its own top-level
   calculation heading — a subheading inside the evidence list does not end it.
3. **What you produced.** The files in this folder and what each one is for.
4. **What is still open and the status.** Decisions pending, data missing, next review point;
   status as `draft`, `for review`, or `delivered`.

Do not paste the full deliverable into the README. The deliverable is the file; the README is how
someone finds it and checks it.

## Verify and declare the files with present

Run `verify_deliverable` on the bundle before reporting ready so arithmetic totals, citation paths,
and standing placeholders are checked deterministically. Declare each load-bearing number twice:
print it in the document, and pass it in `figures` with a `script` the host can recompute — the
arithmetic that produces it (`360+120+90`) or a script shipped in the bundle (`calc.py`). Prose is
not a script, and a declared figure the document never prints is refused. Then call `present` with
the key files after they exist and are final for this turn. A file the principal cannot open from
the conversation is not delivered.

## Keep the notebook out of the shelf

- Your cabinet notebook (`USER.md`, `shared/MEMORY.md`, `shared/commitments.md`, `advisors/<seatId>/`) is
  separate from the workspace shelf. Do not put deliverables there.
- Standing memory holds what stays true across weeks; the deliverable folder holds the artifact the
  principal takes away. Do not duplicate one into the other.
- Do not copy raw session logs into the folder and do not make the README depend on a session id.

## The workspace owns its instructions

Workspace `AGENTS.md`, `.dsh/skills/`, and `.agents/skills/` belong to the principal (or the
repository). Read them, follow them, and suggest edits when something is wrong. Do not silently
rewrite them.

## Stop condition

If the principal asks for a quick answer, shares a casual thought, or has not asked for a file,
report, or package and named none, answer concisely in chat and stop. NEVER manufacture empty
placeholder forms or folders under `deliverables/` to look productive. A request to output a
table, plan, itinerary, calculation, or draft is not by itself a request for a file; real source
data alone does not make a file deliverable. The folder exists ONLY when the principal explicitly
asks for a file, report, or package, or the task names a deliverable worth keeping.
