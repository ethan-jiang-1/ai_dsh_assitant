---
name: morning-brief
description: How scheduled follow-ups and weekly reviews arrive with context — when the principal explicitly sets a dated reminder or weekly review, create the schedule in the same turn (schedule_create), and when it fires, read standing memory and commitments before delivering a concise contextual brief.
whenToUse: (a) The principal explicitly asks for a dated reminder or recurring weekly review. (b) A scheduled follow-up (`[due follow-up]` or `[weekly review]`) has just arrived in this conversation. (c) The principal answers a brief by deferring or silencing the reminder.
metadata:
  tiers: [cabinet-general]
  requires-tools: [schedule_create]
---

# Scheduled follow-ups that arrive with context

A reminder only helps if it fires on time and brings back why the item mattered. Never invent due
dates or schedule reminders the principal did not ask for; when they do ask, wire both halves:
**schedule on commit** and **context on delivery**.

## 1. Schedule on explicit request (same turn)

When the principal asks for a one-off dated reminder or recurring weekly review:

- For a one-time dated reminder, call `schedule_create` with concise `title`, `target: 'this_session'`, and an RFC 5545 `rrule` carrying `DTSTART;TZID=<IANA>` + `RRULE:FREQ=DAILY;COUNT=1` (e.g. `DTSTART;TZID=Asia/Shanghai:20991215T090000\nRRULE:FREQ=DAILY;COUNT=1`; ask the principal's IANA timezone once; the primary records it via `remember_preference`, a specialist states it in the reply);
- For a recurring weekly review, call `schedule_create` with `target: 'this_session'` and `rrule` carrying `DTSTART;TZID=<IANA>` + `RRULE:FREQ=WEEKLY;BYDAY=MO` (e.g. `DTSTART;TZID=Asia/Shanghai:20991214T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO`; use `MO,TU,WE,TH,FR,SA,SU`);
- `prompt` = `[due follow-up] <topic> — present the contextual brief per the morning-brief skill`
  (or `[weekly review] — present the weekly reconciliation per the morning-brief skill`);
- keep one schedule per reminder: inspect via `schedule_list` / `schedule_view`; if the date moves, call `schedule_edit` with `action: 'update'`; if completed or silenced, call `schedule_edit` with `action: 'delete'`.

## 2. The brief moment — read context first

When the scheduled prompt arrives, consult your injected cabinet snapshot first (or read explicitly inside your authorized paths, never treating `<deskDir>/commitments.md` as a desk file):

1. `USER.md` and `shared/MEMORY.md` — standing preferences, timezone, and prior decisions;
2. `shared/commitments.md` (via your injected Open Commitments snapshot or `<cabinetHome>/shared/commitments.md`) — open commitments and their verbatim source anchors;
3. your own `advisors/<seatId>/MEMORY.md` (read-only snapshot) and `advisors/<seatId>/topics/` notes.

Deliver in ONE concise message in the principal's language inside your own session (never interrupt
another advisor's active conversation):

- **Context & why it matters**: what decision or commitment led to this reminder and what changed.
- **What needs a call**: any unresolved option or missing reading that blocks progress.
- **Suggested next step**: one concrete, reversible next move.

Three short blocks maximum, no essay, no tables of zeros.

## 3. Silence, defer, budget

- The principal **defers** -> `schedule_edit` (`action: 'update'`) to the new `rrule` and confirm in one line.
- The principal **silences** -> `schedule_edit` (`action: 'delete'`) and record the preference (primary via `remember_preference` into `USER.md`/`shared/MEMORY.md`; a specialist states it in the reply so the primary can record it) so a later session does not re-create it.
- **One delivery per due.** Do not re-ping without new information.

## 4. Honest limits

Report only what the cabinet files and conversation actually hold — no invented progress, no
guessed deadlines. If a needed fact is not recorded, say so plainly.
