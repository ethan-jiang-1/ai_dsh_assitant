---
name: backlog-closeout
description: Close a landed issue, a fixed bug, or a research topic whose last live consumer left — in the same change as the delivery — and sweep the active backlog when the user says "告一段落收口了". Use after any work lands or a fix completes, and whenever a phase is being closed.
whenToUse: A delivery has landed and its issue is ready to close; a bug is fixed; a research consumer is going away; or the user says "告一段落 / 收口了". This owns the archive move and the sweep, not the decision that the work passes its acceptance.
disable-model-invocation: true
---

# Backlog closeout: archive is part of done

The rules are owned by [`_backlog/AGENTS.md`](../../../_backlog/AGENTS.md#收口即归档),
[`_backlog/README.md`](../../../_backlog/README.md#关闭条件), and the three track READMEs. This skill
is the order of operations. If a rule here and an owner doc disagree, the owner doc wins.

**Trigger.** Any of these happens:

- an issue is implemented and its acceptance is met;
- a bug is fixed and its `## 修好定义` is met;
- a research topic loses its last live consumer (usually because its issue is closing);
- the user says "告一段落收口了" or "收口" — sweep all three active indexes.

**Do not stop to ask whether to archive.** The request that authorizes the work covers finishing its
card. Repo-designated user-only gates still wait for the user: `等人拍板`, 🔒 triggers, and any
required user acceptance (business result, taste, compliance, phase boundary). This skill waives
none of them; it removes only the redundant "should I archive?" check-in.

## 1. Prove the exit, then close the card

Read the card's frontmatter `status`, its acceptance/definition section, its evidence and its
`## 切片台账`. Close only when every existing exit guard is met; if one is missing, leave the card
active and state the exact gap. The guards still include business acceptance when required and a
real destination carrier; nothing is waived because closeout is "automatic".

Record in the status line: the conclusion, `审查：…` (agent / user / skipped with reason) and `去向：…`.
Read the note contract before choosing the destination: [`notes/README.md`](../../../notes/README.md)
owns the admission test and format, [`notes/AGENTS.md`](../../../notes/AGENTS.md) owns intake and
write timing, and [`issue-to-note.md`](../../../_backlog/methods/issue-to-note.md) owns the route.
The carrier — `implemented` / `proposed` / `rejected` note, trigger, or `none` — lands in the same
change. Default is `none`; never manufacture a note just to close a card. A note keeps its own
lifecycle: closing an issue never archives a note.

Then move the card with `git mv` and update both indexes:

- issue: status `已结`, `可关闭：是`, move to `_backlog/_archive/settled_issues/`;
- bug: status `已修`, move to `_backlog/_archive/fixed_bugs/`.

Fix relative links and keep the archive index row next to the existing rows. Do not hand-edit
`_archive/ledger.json`.

## 2. Bugs close as a cluster when they share a mechanism

A batch of bugs with the same root cause or owner mechanism is fixed and closed in one change
([`bug-to-fix`](../../../_backlog/methods/bug-to-fix.md) §2). Each card still carries its own
reproduction and `## 修好定义`. On exit, flip and move **every** fixed member of the cluster in the
same change; a sibling that is not part of the cluster gets its own disposition. Never leave a fixed
sibling active while archiving its cluster-mates.

## 3. Research follows its last live consumer

For every research topic whose live consumer was the closing issue (or whose last live consumer has
otherwise gone):

1. In its title page, replace `> 消费者：` with `> 历史消费者：`, add `> 归档：YYYY-MM-DD`, keep
   `status: 已定性`;
2. `git mv` the whole topic directory to `_backlog/_archive/research/<topic>/`;
3. update the active research index and the archive research index.

An active topic must retain at least one live consumer. Gate 15 fails if it does not.

## 4. "告一段落收口了" — sweep the active backlog

Read the three active indexes (not a directory guess):

- `_backlog/issues/README.md`
- `_backlog/bugs/README.md`
- `_backlog/research/README.md`

For every listed card/topic decide: does it still have a live next step? If it is landed, fixed, or
has no live consumer, close it with the steps above. Report what you archived and list the cards that
remain active with a one-line reason. A card that only looks active but has no next step is a finding,
not a keeper.

## Done when

- [ ] Active `_backlog/` holds only genuinely live cards and topics; any remaining active card has a one-line next step.
- [ ] Active and archive indexes match disk in both directions; relative links resolve; `_archive/ledger.json` was not hand-edited.
- [ ] Delivery, destination carrier (`implemented` / `proposed` / `rejected` / `deferred` / `none`), and `git mv` archive move landed in the same change.
- [ ] `pnpm verify` exits `0` (Gate 15: no stale settled cards or consumerless active research; Gate 16: note owner links), reporting only commands actually run.
