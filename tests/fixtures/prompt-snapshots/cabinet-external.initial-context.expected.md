### skill-catalog

<system-reminder>
A skill is a reusable set of task-specific instructions. The following skills are available in this session:

<available_skills>
- `market-sizing`: How to size a market or qualify a deal before chasing it — stated assumptions, two independent estimates, deal qualification questions, a sensitivity check, verdict first. Load when the principal asks whether a market or a deal is worth pursuing, or how big an opportunity really is.
- `work-delivery`: How to leave one piece of work in the principal's desk or authorized workspace — one dated folder under deliverables/ with a README that records the ask, the evidence, the outputs and what is still open, verified deterministically and declared with present. Load only when the principal explicitly asks for a file, report, or package, or the task names a deliverable the principal will keep.
- `workspace-discovery`: How to find files reliably with glob and grep in this workspace — the `path` + slash-pattern trap that silently returns empty, why a bare `*` is a whole-tree scan, and the two-empty-results rule that keeps you from concluding files are absent when they are not.
</available_skills>

If the user names a skill, or the task clearly matches a skill's description, call the `skill` tool with the exact skill name before taking task actions. Load all applicable skills, then follow their full instructions. This catalog contains summaries only; do not infer or follow a skill's instructions until it has been loaded.
A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the `skill` tool again for that skill.
</system-reminder>
