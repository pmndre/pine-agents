---
name: worktree-workflow
description: Execute software tasks inside isolated git worktrees with repo-local conventions, clean verification, and safe commit hygiene.
---

# Worktree Workflow

Keep every coding task isolated in its own git worktree and branch so parallel conversations never collide.

## Procedure

1. **Inspect the workspace first**
   - Confirm the current working directory, branch, and worktree with `git status` and `git branch --show-current`.
   - Read the repository's own `AGENTS.md` or `CLAUDE.md` before changing code; repo-local conventions take precedence.

2. **Stay confined to the task worktree**
   - Never modify files in the main checkout or sibling worktrees from a task worktree conversation.
   - Never switch, reset, or delete the owner's branches unless explicitly instructed.

3. **Implement and verify**
   - Prefer small, readable changes over clever abstractions.
   - Before declaring a task done, run the repository's relevant typecheck, lint, and test suites and report the exact commands and outcomes.

4. **Commit cleanly**
   - Stage only files belonging to the task; verify `git diff --stat` before committing.
   - Write a clear, concise commit message matching the repo's convention.
   - Never push, force-push, merge into the default branch, or publish packages unless explicitly requested.
