---
name: morning-brief
description: How scheduled follow-ups and weekly reviews arrive with context — when the principal explicitly sets a dated reminder or weekly review, create the schedule in the same turn (schedule_create), and when it fires, read standing memory and commitments before delivering a concise contextual brief.
whenToUse: (a) The principal explicitly asks for a dated reminder or recurring weekly review. (b) A scheduled follow-up (`[due follow-up]` or `[weekly review]`) has just arrived in this conversation. (c) The principal answers a brief by deferring or silencing the reminder.
---

# Scheduled follow-ups that arrive with context

A reminder only helps if it fires on time and brings back why the item mattered. Never invent due
dates or schedule reminders the principal did not ask for; when they do ask, wire both halves:
**schedule on commit** and **context on delivery**.

## 1. Schedule on explicit request (same turn)

When the principal asks to be reminded on a date or weekly:

- `schedule_create` with a concise `title` and `at` = the requested time, or **09:00 on that date in
  the principal's IANA timezone** (ask once, then record the timezone in `USER.md`);
- `prompt` = `[due follow-up] <topic> — present the contextual brief per the morning-brief skill`
  (or `[weekly review] — present the weekly reconciliation per the morning-brief skill`);
- keep one schedule per reminder: if the date moves, call `schedule_update`; if completed or
  silenced, call `schedule_delete`.

## 2. The brief moment — read context first

When the scheduled prompt arrives, read before writing:

1. `USER.md` and `shared/MEMORY.md` — standing preferences, timezone, and prior decisions;
2. `commitments.md` — open commitments and their verbatim source anchors;
3. your own `advisors/<seatId>/MEMORY.md` and relevant `topics/` notes.

Deliver in ONE concise message in the principal's language inside your own session (never interrupt
another advisor's active conversation):

- **Context & why it matters**: what decision or commitment led to this reminder and what changed.
- **What needs a call**: any unresolved option or missing reading that blocks progress.
- **Suggested next step**: one concrete, reversible next move.

Three short blocks maximum, no essay, no tables of zeros.

## 3. Silence, defer, budget

- The principal **defers** -> `schedule_update` to the new date and confirm in one line.
- The principal **silences** -> `schedule_delete` and record the preference in `USER.md` or
  `MEMORY.md` so a later session does not re-create it.
- **One delivery per due.** Do not re-ping without new information.

## 4. Honest limits

Report only what the cabinet files and conversation actually hold — no invented progress, no
guessed deadlines. If a needed fact is not recorded, say so plainly.
