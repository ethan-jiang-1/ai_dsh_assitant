---
name: workspace-discovery
description: How to find files reliably with glob and grep in this workspace — the `path` + slash-pattern trap that silently returns empty, why a bare `*` is a whole-tree scan, and the two-empty-results rule that keeps you from concluding files are absent when they are not.
whenToUse: Any turn where you need to discover, list, or confirm files or directories on disk — before your first `glob` call, and again whenever a probe came back empty.
---

# Workspace discovery

The `glob` tool hands its pattern to ripgrep. Two mechanical behaviors decide whether
your probe can possibly succeed:

1. **A pattern containing `/` anchors at the start of the printed path.** When you pass
   `path` (especially an absolute path), the printed paths anchor at that root, so
   `pattern: "apps/*/package.json"` together with `path: "/abs/repo"` matches nothing
   even when the files exist. **Never combine `path` with a pattern that contains `/`.**
   Root the pattern at the session cwd instead and omit `path`:
   - `glob { pattern: "repo/apps/*/package.json" }` ✅
   - `glob { pattern: "apps/*/package.json", path: "/abs/repo" }` ❌ silent empty
2. **A pattern with no `/` matches the basename at every depth.** `pattern: "*"` is a
   whole-tree scan — it walks `node_modules` and can blow the raw-output cap — not
   "list this directory". To list one directory level, keep the slash and stay
   cwd-relative: `glob { pattern: "somedir/*" }`.

## The two-empty-results rule

An empty `glob` result does not distinguish "no such files" from "this pattern could
never match under this combination". After **two consecutive empty results**:

- change the method: re-root the pattern at the session cwd without `path`, use `grep`
  on content instead of names, or `read` a file you know exists;
- or state the limitation to the principal exactly ("I could not locate X from here"),
  and never assert "the source does not exist" from empty probes alone.

## Prefer the cheapest proof

If you know or can guess a concrete path, `read` it first. Discovery is for when you
genuinely do not know where something lives.
