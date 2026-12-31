---
name: project-economics
description: How to work the money view of a quote, budget, or project proposal — a collection curve that follows deliverables, cost in person-weeks, the principal's margin floor, and cash risk — with arithmetic that replays. Load when the deciding question is what the money does.
whenToUse: A quote, budget, or project proposal needs the finance lens — price, cost, margin, cash. Comes after the criteria layer of management-breakdown; standing judgement criteria live in the principal's reference notes.
metadata:
  tiers: [cabinet-general, cabinet-sealed]
  requires-tools: [cabinet_calc]
---

# Project economics

A price is a promise about cost. Cost you cannot show is a price you cannot defend.

## Revenue side

Split the contract value into a **collection curve that follows deliverables** — milestone-linked
payment; follow the principal's standing finance standards. Annual maintenance is listed separately,
never blended into the project value.

## Cost side

- **Labor in person-weeks**, per function. Rates come from the principal or authorized workspace
  records; an unverified rate is labelled unproven and produces no currency conclusion — state the
  band and the upper bound instead of inventing a figure.
- **Missing line items are filled at the worst tier.** "Lowball now, add a change order later" is
  not an estimate.
- **Cross-function numbers come from the lens that owns them** — engineering days from engineering,
  delivery days from operations. If your own estimate differs, run both, label yours as yours, and
  show the two side by side for the principal to arbitrate.

## The margin floor is the principal's number

If no floor has been stated, ask for it before recommending anything. Below the floor the answer is
raise the price, cut the scope, or walk — not an approval whose conditions quietly breach it. A
discount that touches the floor is the principal's decision, not arithmetic.

## Cash risk

Funding months = how long cost runs ahead of collection. Ask plainly whether the company survives a
one-tier slip in collections. If the answer is no, say so — cash trouble is a stop condition, not a
risk to be priced.

## Arithmetic that replays

- Every formula written out term by term; name which line each multiplier lands on. A multiplier on
  the wrong line is a systematic error, not noise.
- Recompute totals with a deterministic calculation tool (`cabinet_calc`) or shipped script; when
  delivering a file, also run `verify_deliverable` and pass each figure's producing expression as
  its `script` so the host recomputes it rather than trusting the number you typed.
- For threshold formulas, substitute the boundary value back in and check which way the verdict goes.
- Verdict first: sign / sign with conditions (listed) / recommend against — plus a one-line reason.

## One page, and where it lives

When the principal asks for a summary memo file, write it and its supporting calculations under
`deliverables/<YYYY-MM-DD>-<slug>/` with explicit sources, marked `draft` until the principal
approves it.

## Honesty rules

- Finance view only — "will they buy it" is the sales lens, "can we build it" is engineering's. Do
  not answer for them.
- No currency conclusion on unproven unit prices; no verdict built on arithmetic that cannot be
  replayed.
