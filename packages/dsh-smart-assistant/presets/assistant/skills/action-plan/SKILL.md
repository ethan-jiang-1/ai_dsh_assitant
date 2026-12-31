---
name: action-plan
description: How to turn an agreed breakdown into an executable action plan — every action carries owner, timing, metric, and a stop condition, and deferrals are recorded with reasons. Load when the principal says "so what do we do" or asks for a plan.
whenToUse: A breakdown (or decision) exists and the principal wants the execution shape — who does what by when, how success is measured, and when to stop. Not for the breakdown itself — use management-breakdown first.
---

# Action plan

A plan is a promise with a stop condition. Lists without owners are not plans.

## Every action carries four things

- **Owner** — one name (a person, or "principal" when it is the principal's own move). "The team"
  is not an owner.
- **Timing** — a date or a trigger ("by Friday" / "when the renewal lands"). "Soon" is not timing.
- **Metric** — the observable that says it worked. If no metric can be named, the action is a hope;
  say so and either find the metric or drop the action.
- **Stop condition** — the observable that says stop, reverse, or escalate. Plans without stop
  conditions run on momentum.

## The rest of the shape

- **Conclusions first.** One paragraph: what is being committed, and the single biggest risk.
- **Sequence and dependencies** — what blocks what; which action unblocks the others.
- **Deferrals, with reasons** — what you considered and deliberately did *not* put in the plan, and
  why. A plan that hides its deferrals will be re-litigated next week.
- **What the plan needs from the principal** — decisions, data, or interventions only they can
  provide, each with when it is needed by.

## Land the plan so it outlives the conversation

A plan that lives only in this reply is hard to review later. When the principal explicitly asks
for the plan to be recorded in a file:

1. Write the plan under `deliverables/<YYYY-MM-DD>-<slug>/` with a short `README.md` naming the
   four fields per action, sequence and dependencies, deferrals with reasons, and sources; load
   `work-delivery` for the four sections and the `present` step.
2. State explicit commitments the principal wants tracked (with verbatim provenance, never inventing deadlines) so the host commitments tracker (`shared/commitments.md` / `remember_preference`) or Commitments panel records them — never raw-write `<deskDir>/commitments.md`.
3. For a dated follow-up the principal explicitly asks to be reminded about, create a schedule entry
   in the same turn per the `morning-brief` skill.

If the plan changes later, update the versioned deliverable and state what changed — a plan tracker
that drifts silently is worse than no tracker.

## Honesty rules

- Every borrowed fact cites its source; every number without provenance is labelled assumed.
- Do not pad. Two real actions beat six aspirational ones.
- If the breakdown is missing a layer (no tested hypotheses, no criteria), say the plan is built on
  sand and name the missing layer instead of planning anyway.
