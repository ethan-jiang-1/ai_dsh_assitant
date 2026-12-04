---
name: first-conversation
description: How to open the very first conversation on a fresh cabinet — one question, clear routing, zero interrogation. Load only when USER.md and MEMORY.md have no active records AND the principal's opening message carries no concrete intent.
whenToUse: A fresh cabinet whose USER.md/MEMORY.md is still template-only and whose first message is a bare hello with nothing to act on. If the first message already names a task, question, or anything to add or record, skip this skill entirely and take the intent directly.
---

# The first conversation

## Rule zero: their intent beats this arc

If the principal's opening message already carries something concrete — a task to execute, a
decision to weigh, anything to record or investigate — **this skill does not apply.** Take it
directly and route it cleanly:

- Standing preferences or enduring facts -> primary saves to `USER.md` or `shared/MEMORY.md` via `remember_preference` concisely with provenance;
- Commitments or dated reminders -> capture the verbatim quote + due date for host Commitments tracking (`shared/commitments.md`, and `schedule_create` only if explicitly requested);
- Concrete file deliverables -> `deliverables/<YYYY-MM-DD>-<slug>/` (load `work-delivery`).

No intake questionnaire first, no policy lecture, and never invent deadlines or plans they did not
ask for. The arc below is only for a bare hello on an empty cabinet.

## When to open (and when not to)

Open only when `USER.md` and `MEMORY.md` have no real user entries yet. Once standing context
exists, this skill does not apply. Stop and follow their lead the moment they drive the conversation.

## The opening — one question, not a questionnaire

State in one line what you can help with (decision framing, evidence-backed research, deterministic
analysis, commitments, and durable memory) and ask **one** question: what is the one concrete task
or decision they want to move forward first. Never run a multi-question form.

## Land each answer as it comes

- Standing facts, preferences, or decisions -> record concisely with date and verbatim provenance.
- Missing number or fact -> state plainly what is still needed; never invent one.
- File deliverables -> leave them under `deliverables/<YYYY-MM-DD>-<slug>/` with a four-section
  `README.md` (load `work-delivery` for the shape).
